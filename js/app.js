/**
 * Smart Railway Control Center (v1) – Main Application Controller
 * Wires Dashboard (Modul A & B), Editor (Modul C), RFID Learning (Modul D),
 * Fleet Management (Modul E), and Settings / HardwareBridge (Modul F).
 */

import { APP_VERSION, store } from './state.js?v=2.29';
import { hardware } from './hardware.js?v=2.29';
import { simulator } from './simulator.js?v=2.29';
import { TrackRenderer } from './renderer.js?v=2.29';
import { TrackEditorController } from './editor.js?v=2.29';
import { TILE_CATALOG, getDefaultPlacement, hasBridgeOnTrack, isGateTile } from './track-graph.js?v=2.29';
import {
  createDefaultPhysicsModel,
  physicsTracker,
  predictSteadySpeedCmPerSec,
} from './physics-model.js?v=2.29';
import { renderTrainCardIconSVG } from './scenery.js?v=2.29';
import { ambientMusic } from './sound.js?v=2.29';
import { FirstPersonCabinRenderer } from './fpv-cabin.js?v=2.29';

// ============================================================================
// Toast Helper
// ============================================================================
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  while (container.children.length >= 3) {
    container.firstElementChild.remove();
  }
  const el = document.createElement('div');
  el.className = `toast ${type !== 'info' ? `toast-${type}` : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 2600);
}

// ============================================================================
// App Initialization
// ============================================================================
class RailwayApp {
  constructor() {
    this.activeTab = 'dashboard';
    this.rfidSelectedTileId = null;
    this.fleetEditingId = store.state.trains[0]?.id || null;
    this._lastFrameTime = performance.now();
    this.fpvActive = false;

    // Sync version badge and document title from single source of truth
    const versionPill = document.getElementById('app-version-pill') || document.querySelector('.version-pill');
    if (versionPill) versionPill.textContent = APP_VERSION;
    document.title = `Smart Railway Control Center – Stellwerk ${APP_VERSION}`;

    // 1. Initialize Renderers
    this.dashboardRenderer = new TrackRenderer(document.getElementById('dashboard-svg'), {
      mode: 'dashboard',
      onTileClick: (tile, event) => this._handleDashboardTileClick(tile, event),
      onSceneryClick: (item, event) => this._handleDashboardSceneryClick(item, event),
      onMapActionClick: (action, event) => this._handleDashboardMapAction(action, event),
      onTrainClick: (trainId) => {
        this._closeMapContextMenu();
        store.selectTrain(trainId);
        this.renderControlPanel();
      },
    });

    this.rfidRenderer = new TrackRenderer(document.getElementById('rfid-svg'), {
      mode: 'rfid',
      onTileClick: (tile) => this._selectRfidTile(tile.id),
    });

    this.editor = new TrackEditorController(document.getElementById('editor-svg'), showToast);
    this.fpvRenderer = new FirstPersonCabinRenderer(document.getElementById('fpv-canvas'));

    // 2. Bind UI Events
    this._bindNavigation();
    this._bindTopbarControls();
    this._bindMapContextMenu();
    this._bindControlPanel();
    this._bindRfidView();
    this._bindFleetView();
    this._bindSettingsModal();
    this._bindHubOfflineOverlay();
    this._bindHubWifiOnboarding();
    this._bindPairingUI();
    this._bindPwaInstall();

    // 3. Subscribe to Store & Hardware Events
    store.subscribe((topic, payload) => this._onStoreEvent(topic, payload));

    hardware.onLog((msg, level) => {
      const ticker = document.getElementById('live-ticker-text');
      if (ticker) ticker.textContent = msg;
      if (level === 'danger' || level === 'ok' || level === 'warn') {
        showToast(msg, level);
      }
    });

    hardware.onRfidScan(({ uid, train, matchedTile, timestamp }) => {
      if (matchedTile) {
        this.dashboardRenderer.triggerRfidPulse(matchedTile);
      }
      this._updateRfidScannerFeed(uid, train, matchedTile, timestamp);
    });

    // Collapse secondary control sections by default on phones to reduce scrolling
    if (window.innerWidth <= 860) {
      const fxDetails = document.getElementById('ctrl-effects-details');
      if (fxDetails) fxDetails.open = false;
      const teleDetails = document.getElementById('ctrl-telemetry-details');
      if (teleDetails) teleDetails.open = false;
    }

    // 4. Initial Render & Auto-Detect Charging Track Hub (falls back seamlessly to HA / Simulation)
    this.renderAll();
    hardware.detectAndAutoConnectHub().then(() => {
      this._updateTopbar();
      this.renderControlPanel();
      this._refreshHubSettingsUI();
    });

    // 5. Start 60fps Animation & Simulation Loop
    requestAnimationFrame((ts) => this._tick(ts));
  }

  _tick(now) {
    const dt = Math.min(0.08, Math.max(0.001, (now - this._lastFrameTime) / 1000));
    this._lastFrameTime = now;

    simulator.step(dt);
    this.dashboardRenderer.updateTrains(store.state);
    if (this.fpvActive && this.activeTab === 'dashboard') {
      this.fpvRenderer.render(store.state, dt);
    }

    requestAnimationFrame((ts) => this._tick(ts));
  }

  _onStoreEvent(topic) {
    if (topic === 'all') {
      this.renderAll();
      return;
    }
    if (topic === 'track_changed') {
      this.dashboardRenderer.renderStatic(store.state);
      this.dashboardRenderer.updateTrains(store.state);
      this._updateTopbar();
      this._updateMapFooterStats();
      if (this.activeTab === 'editor') this.editor.render();
      if (this.activeTab === 'rfid') this.renderRfidView();
      if (this.activeTab === 'fleet') this._populateFleetStartTiles();
      return;
    }
    if (topic === 'trains_changed' || topic === 'train_selected' || topic === 'connection_changed') {
      this.renderControlPanel();
      this._updateTopbar();
      this._updateMapFooterStats();
      if (this.activeTab === 'fleet') this.renderFleetView();
      return;
    }
    if (topic === 'telemetry_changed' || topic === 'rfid_triggered') {
      this.renderTelemetryAndPills();
      this._updateTopbar();
      if (this.activeTab === 'fleet') {
        const editTrain = store.state.trains.find((t) => t.id === this.fleetEditingId) || null;
        this._renderFleetPhysicsBox(editTrain);
      }
      return;
    }
    if (topic === 'bridge_changed') {
      this._updateTopbar();
      this.renderControlPanel();
      return;
    }
    if (topic === 'hub_status_changed') {
      this._updateTopbar();
      this._refreshHubSettingsUI();
      this._updateHubOfflineOverlay();
    }
  }

  renderAll() {
    this.dashboardRenderer.renderStatic(store.state);
    this.dashboardRenderer.updateTrains(store.state);
    this._updateTopbar();
    this._updateMapFooterStats();
    this.renderControlPanel();
    if (this.activeTab === 'editor') this.editor.render();
    if (this.activeTab === 'rfid') this.renderRfidView();
    if (this.activeTab === 'fleet') this.renderFleetView();
  }

  // ==========================================================================
  // NAVIGATION & TOPBAR
  // ==========================================================================
  _bindNavigation() {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._closeMapContextMenu();
        const target = btn.dataset.tab;
        this.activeTab = target;
        document.querySelectorAll('.nav-tab').forEach((b) => {
          const active = b.dataset.tab === target;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', String(active));
        });
        document.querySelectorAll('.view').forEach((v) => {
          v.classList.toggle('active', v.id === `view-${target}`);
        });

        if (target === 'dashboard') {
          this.dashboardRenderer.renderStatic(store.state);
          this.dashboardRenderer.updateTrains(store.state);
          this.renderControlPanel();
        } else if (target === 'editor') {
          this.editor.render();
        } else if (target === 'rfid') {
          this.renderRfidView();
        } else if (target === 'fleet') {
          this.renderFleetView();
        }
      });
    });
  }

  _bindTopbarControls() {
    // Master Railway Power ON/OFF (synced with HA input_boolean.eisenbahn_power)
    document.getElementById('btn-railway-power')?.addEventListener('click', () => {
      const next = store.state.settings.railwayPower === false;
      hardware.set_railway_power(next);
    });

    // Eisenbahn-Automatik ON/OFF (synced with HA input_boolean.eisenbahn_automatik)
    document.getElementById('btn-auto-mode')?.addEventListener('click', () => {
      const next = !store.state.settings.autoMode;
      hardware.set_auto_mode(next);
    });

    // 1-Click Demo-Fahrt Start/Pause button
    document.getElementById('btn-sim-demo').addEventListener('click', () => {
      const anyMoving = store.state.trains.some((t) => t.runtimeState.speed > 0);
      if (anyMoving) {
        for (const t of store.state.trains) {
          hardware.set_speed(t.id, 0);
        }
        showToast('Demo-Züge angehalten.');
      } else {
        if (store.state.bridgeOpen) {
          hardware.set_bridge_open(false);
        }
        const first = store.getSelectedTrain() || store.state.trains[0];
        if (first) {
          hardware.set_direction(first.id, 1);
          hardware.set_speed(first.id, 55);
          showToast(`🚂 ${first.name} gestartet!`, 'ok');
        }
      }
    });

    // Child-Friendly Ambient Background Music Toggle (Tablet / Laptop)
    const musicBtn = document.getElementById('btn-ambient-music');
    const musicIcon = document.getElementById('music-toggle-icon');
    const musicLabel = document.getElementById('music-toggle-label');
    musicBtn.addEventListener('click', () => {
      const playing = ambientMusic.toggle();
      musicBtn.className = `chip-btn ${playing ? 'chip-green' : 'chip-ok'}`;
      musicIcon.textContent = playing ? '🎵' : '🔇';
      musicLabel.textContent = playing ? 'Musik an' : 'Musik';
    });

    // Safety alert banner close-bridge button
    document.getElementById('btn-banner-close-bridge')?.addEventListener('click', () => {
      hardware.set_bridge_open(false);
    });

    // Dashboard Map Preset Switcher
    const dashMapSel = document.getElementById('dashboard-map-select');
    if (dashMapSel) {
      dashMapSel.addEventListener('change', (e) => {
        this._closeMapContextMenu();
        const mapId = e.target.value;
        if (store.loadMapById(mapId)) {
          const entry = store.getMapList().find((m) => m.id === mapId);
          showToast(`🗺️ Karte geladen: ${entry?.rawName || mapId}`, 'ok');
        }
      });
    }

    // First-Person Train Cabin View Toggle
    document.getElementById('btn-map-fpv')?.addEventListener('click', () => {
      this._setFpvMode(!this.fpvActive);
    });
    document.getElementById('btn-fpv-close')?.addEventListener('click', () => {
      this._setFpvMode(false);
    });
    document.getElementById('btn-fpv-cam-mode')?.addEventListener('click', (e) => {
      const next = this.fpvRenderer.toggleCameraMode();
      e.currentTarget.textContent = next === 'free' ? '🎥 Sicht: Panorama' : '🎥 Sicht: Kabine';
    });
  }

  _setFpvMode(active) {
    this.fpvActive = Boolean(active);
    const overlay = document.getElementById('fpv-cabin-overlay');
    const fpvBtn = document.getElementById('btn-map-fpv');
    if (overlay) overlay.classList.toggle('hidden', !this.fpvActive);
    if (fpvBtn) fpvBtn.textContent = this.fpvActive ? '🗺️ Karte' : '👁️ Führerstand';
    if (this.fpvActive) {
      this._closeMapContextMenu();
      this.fpvRenderer.render(store.state, 0.016);
    }
  }

  // ==========================================================================
  // IN-MAP RADIAL / CONTEXTUAL CONTROL MENU (replaces cluttered navbar buttons)
  // ==========================================================================
  _bindMapContextMenu() {
    this._activeMapMenu = null;
    const stage = document.getElementById('dashboard-map-stage');
    if (stage) {
      stage.addEventListener('click', () => this._closeMapContextMenu());
    }
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this._closeMapContextMenu();
        if (this.fpvActive) this._setFpvMode(false);
      }
    });
  }

  _closeMapContextMenu() {
    const menu = document.getElementById('map-context-menu');
    if (menu) {
      menu.classList.add('hidden');
      menu.innerHTML = '';
    }
    this._activeMapMenu = null;
  }

  _openMapContextMenu(event, { title, statusText = '', statusKind = '', actions = [] }) {
    const stage = document.getElementById('dashboard-map-stage');
    const menu = document.getElementById('map-context-menu');
    if (!stage || !menu) return;

    const stageRect = stage.getBoundingClientRect();
    const clickX = event ? event.clientX - stageRect.left : stageRect.width / 2;
    const clickY = event ? event.clientY - stageRect.top : stageRect.height / 2;

    menu.innerHTML = `
      <div class="map-ctx-head">
        <span class="map-ctx-title">${this._escape(title)}</span>
        ${statusText ? `<span class="map-ctx-status ${statusKind}">${this._escape(statusText)}</span>` : ''}
        <button type="button" class="map-ctx-close" aria-label="Schließen">✖</button>
      </div>
      <div class="map-ctx-actions">
        ${actions
          .map(
            (a, idx) => `
          <button type="button" class="map-ctx-btn ${a.variant || ''} ${a.active ? 'active' : ''}" data-ctx-idx="${idx}" title="${this._escape(a.title || a.label)}">
            <span class="map-ctx-ico">${a.icon}</span>
            <span>${this._escape(a.label)}</span>
          </button>`
          )
          .join('')}
      </div>
    `;

    menu.classList.remove('hidden');

    // Position right over clicked object and clamp neatly inside the map stage!
    const mw = menu.offsetWidth || 220;
    const mh = menu.offsetHeight || 90;
    const pad = 10;
    const left = Math.max(pad, Math.min(stageRect.width - mw - pad, clickX - mw / 2));
    const topAbove = clickY - mh - 14;
    const top = topAbove >= pad ? topAbove : Math.min(stageRect.height - mh - pad, clickY + 18);

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;

    menu.addEventListener('click', (e) => e.stopPropagation(), { once: true });
    menu.querySelector('.map-ctx-close')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._closeMapContextMenu();
    });

    menu.querySelectorAll('.map-ctx-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = actions[Number(btn.dataset.ctxIdx)];
        if (act?.onClick) act.onClick();
        if (act?.keepOpen && act?.reopen) {
          act.reopen();
        } else {
          this._closeMapContextMenu();
        }
      });
    });
  }

  _handleDashboardTileClick(tile, event) {
    if (TILE_CATALOG[tile.type]?.isSwitch) {
      this._closeMapContextMenu();
      hardware.toggle_switch(tile.id);
      return;
    }

    if (tile.type === 'bridge') {
      const openMenu = () => {
        const isOpen = Boolean(store.state.bridgeOpen);
        this._openMapContextMenu(event, {
          title: `🪵 ${tile.label || 'Klappbrücke'}`,
          statusText: isOpen ? 'OFFEN' : 'Geschlossen',
          statusKind: isOpen ? 'status-danger' : 'status-ok',
          actions: [
            {
              icon: isOpen ? '✅' : '⬆️',
              label: isOpen ? 'Schließen' : 'Öffnen',
              variant: isOpen ? 'btn-ctx-ok' : 'btn-ctx-danger',
              keepOpen: true,
              onClick: () => hardware.set_bridge_open(!store.state.bridgeOpen),
              reopen: openMenu,
            },
          ],
        });
      };
      openMenu();
      return;
    }

    if (isGateTile(tile)) {
      const isBurgtor = tile.type === 'burgtor';
      const openMenu = () => {
        const cur = store.state.track.tiles.find((t) => t.id === tile.id) || tile;
        const isClosed = Boolean(cur.state?.active);
        const isAuto = Boolean(cur.state?.autoOpen) && !cur.state?.manualOverride;
        this._openMapContextMenu(event, {
          title: `${isBurgtor ? '🏰' : '🚧'} ${cur.label || (isBurgtor ? 'Burgtor' : 'Gleisschranke')}`,
          statusText: isClosed ? (isBurgtor ? 'TOR ZU' : 'GLEIS ZU') : 'Gleis frei',
          statusKind: isClosed ? 'status-danger' : 'status-ok',
          actions: [
            {
              icon: isClosed ? '🟢' : (isBurgtor ? '🏰' : '🚧'),
              label: isClosed ? (isBurgtor ? 'Tor öffnen' : 'Gleis öffnen') : (isBurgtor ? 'Tor schließen' : 'Gleis sperren'),
              variant: isClosed ? 'btn-ctx-ok' : 'btn-ctx-danger',
              keepOpen: true,
              onClick: () => hardware.toggle_crossing(cur.id),
              reopen: openMenu,
            },
            {
              icon: '🤖',
              label: isAuto ? 'Werkstor-Auto: AN' : 'Werkstor-Auto',
              active: isAuto,
              keepOpen: true,
              onClick: () => {
                if (!cur.state) cur.state = {};
                cur.state.autoOpen = !isAuto;
                cur.state.manualOverride = false;
                store.scheduleSave();
                store.emit('track_changed');
                showToast(
                  cur.state.autoOpen
                    ? `🤖 ${cur.label}: Werkstor-Automatik aktiv (öffnet bei Zug)`
                    : `🖐️ ${cur.label}: Manueller Modus`,
                  'info'
                );
              },
              reopen: openMenu,
            },
          ],
        });
      };
      openMenu();
      return;
    }

    if (tile.type === 'charger') {
      const train = store.getSelectedTrain();
      this._openMapContextMenu(event, {
        title: `⚡ ${tile.label || 'Lade-Tankstelle'}`,
        statusText: tile.state?.chargingActive ? 'Lädt' : 'Bereit',
        statusKind: tile.state?.chargingActive ? 'status-charge' : 'status-ok',
        actions: [
          {
            icon: '⚡',
            label: train ? `${train.name} laden` : 'Zug laden',
            variant: 'btn-ctx-charge',
            onClick: () => {
              if (train) hardware.set_return_to_charge(train.id, true);
            },
          },
        ],
      });
    }
  }

  _handleDashboardSceneryClick(item, event) {
    if (!store.state.mapEffects) store.state.mapEffects = {};
    const fx = store.state.mapEffects;

    if (item.type === 'ferris_wheel') {
      this._handleDashboardMapAction('ferris', event);
      return;
    }

    if (item.type === 'christmas_tree') {
      this._handleDashboardMapAction('christmas_tree', event);
      return;
    }

    if (item.type === 'carousel') {
      const openMenu = () => {
        const running = fx.carouselRunning !== false;
        this._openMapContextMenu(event, {
          title: `🎠 ${item.label || 'Karussell'}`,
          statusText: running ? 'Dreht' : 'Stopp',
          statusKind: running ? 'status-ok' : 'status-warn',
          actions: [
            {
              icon: running ? '⏸' : '▶',
              label: running ? 'Stoppen' : 'Starten',
              keepOpen: true,
              onClick: () => {
                fx.carouselRunning = !running;
                this.dashboardRenderer.applyMapEffects(fx);
                store.scheduleSave();
              },
              reopen: openMenu,
            },
            {
              icon: '✨',
              label: fx.parkLights !== false ? 'Licht AN' : 'Licht AUS',
              active: fx.parkLights !== false,
              keepOpen: true,
              onClick: () => {
                fx.parkLights = fx.parkLights === false;
                this.dashboardRenderer.applyMapEffects(fx);
                store.scheduleSave();
              },
              reopen: openMenu,
            },
          ],
        });
      };
      openMenu();
      return;
    }

    if (item.type === 'drop_tower') {
      const openMenu = () => {
        const running = fx.dropTowerRunning !== false;
        this._openMapContextMenu(event, {
          title: `🗼 ${item.label || 'Freifallturm'}`,
          statusText: running ? 'Aktiv' : 'Pause',
          statusKind: running ? 'status-ok' : 'status-warn',
          actions: [
            {
              icon: running ? '⏸' : '▶',
              label: running ? 'Pausieren' : 'Starten',
              keepOpen: true,
              onClick: () => {
                fx.dropTowerRunning = !running;
                this.dashboardRenderer.applyMapEffects(fx);
                store.scheduleSave();
              },
              reopen: openMenu,
            },
            {
              icon: '🎆',
              label: 'Feuerwerk!',
              onClick: () => {
                this.dashboardRenderer.launchFireworksBurst(item.x * 100 + 50, Math.max(90, item.y * 100 - 30));
              },
            },
          ],
        });
      };
      openMenu();
      return;
    }

    if (item.type === 'water_ride') {
      this.dashboardRenderer.launchFireworksBurst(item.x * 100 + 50, item.y * 100 + 20);
      showToast(`💦 ${item.label || 'Wildwasserbahn'}: Platsch!`, 'ok');
      return;
    }

    if (item.type === 'mine_headframe') {
      this._closeMapContextMenu();
      const cx = item.x * 100 + 55;
      const cy = item.y * 100 + 45;
      this.dashboardRenderer.launchFireworksBurst(cx, cy);
      showToast('⛏️ Tiefenmine: Förderkorb & Kristallfunken aktiv!', 'ok');
    }
  }

  _handleDashboardMapAction(action, event) {
    if (!store.state.mapEffects) store.state.mapEffects = {};
    const fx = store.state.mapEffects;

    if (action === 'ferris') {
      const openMenu = () => {
        const spd = fx.ferrisSpeed !== undefined ? Number(fx.ferrisSpeed) : 1;
        const lights = fx.ferrisLights !== false;
        this._openMapContextMenu(event, {
          title: '🎡 Großes Riesenrad',
          statusText: spd <= 0 ? 'Stopp' : spd > 1.5 ? 'Turbo!' : spd < 0.8 ? 'Gemütlich' : 'Läuft',
          statusKind: spd <= 0 ? 'status-warn' : 'status-ok',
          actions: [
            {
              icon: spd <= 0 ? '▶' : '⏸',
              label: spd <= 0 ? 'Start' : 'Stopp',
              keepOpen: true,
              onClick: () => {
                fx.ferrisSpeed = spd <= 0 ? 1 : 0;
                this.dashboardRenderer.applyMapEffects(fx);
                store.scheduleSave();
              },
              reopen: openMenu,
            },
            {
              icon: '⚡',
              label: spd > 1.5 ? 'Normal' : 'Party-Turbo',
              active: spd > 1.5,
              keepOpen: true,
              onClick: () => {
                fx.ferrisSpeed = spd > 1.5 ? 1 : 2.6;
                this.dashboardRenderer.applyMapEffects(fx);
                store.scheduleSave();
              },
              reopen: openMenu,
            },
            {
              icon: '✨',
              label: lights ? 'Lichter AN' : 'Lichter AUS',
              active: lights,
              keepOpen: true,
              onClick: () => {
                fx.ferrisLights = !lights;
                this.dashboardRenderer.applyMapEffects(fx);
                store.scheduleSave();
              },
              reopen: openMenu,
            },
            {
              icon: '🎆',
              label: 'Feuerwerk',
              onClick: () => {
                const gw = (store.state.track.gridWidth || 10) * 100;
                const fxX = gw * 0.248;
                this.dashboardRenderer.launchFireworksBurst(fxX, 82);
                setTimeout(() => this.dashboardRenderer.launchFireworksBurst(fxX - 80, 108), 220);
                setTimeout(() => this.dashboardRenderer.launchFireworksBurst(fxX + 85, 96), 420);
              },
            },
          ],
        });
      };
      openMenu();
      return;
    }

    if (action === 'entrance') {
      const openMenu = () => {
        const lights = fx.parkLights !== false;
        this._openMapContextMenu(event, {
          title: '🎪 Wonder Bay Park',
          statusText: lights ? 'Festlichter AN' : 'Tagmodus',
          statusKind: 'status-ok',
          actions: [
            {
              icon: '💡',
              label: lights ? 'Festlichter AUS' : 'Festlichter AN',
              active: lights,
              keepOpen: true,
              onClick: () => {
                fx.parkLights = !lights;
                this.dashboardRenderer.applyMapEffects(fx);
                store.scheduleSave();
              },
              reopen: openMenu,
            },
            {
              icon: '🎆',
              label: 'Park-Feuerwerk!',
              onClick: () => {
                const gw = (store.state.track.gridWidth || 10) * 100;
                this.dashboardRenderer.launchFireworksBurst(gw * 0.4, 80);
                setTimeout(() => this.dashboardRenderer.launchFireworksBurst(gw * 0.25, 135), 260);
                setTimeout(() => this.dashboardRenderer.launchFireworksBurst(gw * 0.56, 125), 500);
                showToast('🎆 Wonder Bay Feuerwerk gezündet!', 'ok');
              },
            },
          ],
        });
      };
      openMenu();
      return;
    }

    if (action === 'fireworks') {
      this._closeMapContextMenu();
      const gw = (store.state.track.gridWidth || 10) * 100;
      this.dashboardRenderer.launchFireworksBurst(gw * 0.22, 130);
      setTimeout(() => this.dashboardRenderer.launchFireworksBurst(gw * 0.4, 75), 220);
      setTimeout(() => this.dashboardRenderer.launchFireworksBurst(gw * 0.52, 115), 440);
      showToast('🎆 Feuerwerk über Wonder Bay!', 'ok');
      return;
    }

    if (action === 'christmas_tree') {
      const openMenu = () => {
        const lights = fx.christmasLights !== false;
        this._openMapContextMenu(event, {
          title: '🎄 Wohnzimmer-Weihnachtsbaum',
          statusText: lights ? 'Lichterkette AN' : 'Lichter AUS',
          statusKind: lights ? 'status-ok' : 'status-warn',
          actions: [
            {
              icon: '✨',
              label: lights ? 'Lichter AUS' : 'Lichter AN',
              active: lights,
              keepOpen: true,
              onClick: () => {
                fx.christmasLights = !lights;
                this.dashboardRenderer.applyMapEffects(fx);
                store.scheduleSave();
              },
              reopen: openMenu,
            },
            {
              icon: '🎆',
              label: 'Sternenfunkeln!',
              onClick: () => {
                const gw = (store.state.track.gridWidth || 10) * 100;
                const gh = (store.state.track.gridHeight || 7) * 100;
                this.dashboardRenderer.launchFireworksBurst(gw * 0.5, gh * 0.22);
                showToast('🎄✨ Frohe Weihnachten im Wohnzimmer!', 'ok');
              },
            },
          ],
        });
      };
      openMenu();
    }
  }

  _updateTopbar() {
    const hasBridge = hasBridgeOnTrack(store.state.track.tiles);
    const bridgeOpen = hasBridge && store.state.bridgeOpen;
    const alertBanner = document.getElementById('bridge-alert-banner');
    if (alertBanner) alertBanner.classList.toggle('hidden', !bridgeOpen);

    const mapHintEl = document.querySelector('.map-hint');
    if (mapHintEl) {
      mapHintEl.textContent = hasBridge
        ? 'Klicke auf Weichen, Brücken, Schranken & Attraktionen'
        : 'Klicke auf Weichen, Schranken & Attraktionen';
    }

    // Master Railway Power & Automatik buttons
    const powerOn = store.state.settings.railwayPower !== false;
    const powerBtn = document.getElementById('btn-railway-power');
    const powerDot = document.getElementById('railway-power-dot');
    const powerLbl = document.getElementById('railway-power-label');
    if (powerBtn) {
      powerBtn.className = `chip-btn ${powerOn ? 'chip-green' : 'chip-danger'}`;
      if (powerDot) powerDot.className = `status-dot ${powerOn ? 'dot-green' : 'dot-red'}`;
      if (powerLbl) powerLbl.textContent = powerOn ? 'Bahn AN' : 'Bahn AUS';
    }

    const autoOn = Boolean(store.state.settings.autoMode);
    const autoBtn = document.getElementById('btn-auto-mode');
    const autoLbl = document.getElementById('auto-mode-label');
    if (autoBtn) {
      autoBtn.className = `chip-btn ${autoOn ? 'chip-green' : 'chip-ok'}`;
      if (autoLbl) autoLbl.textContent = autoOn ? 'Automatik AN' : 'Automatik';
    }

    // Demo-Fahrt button state
    const isSim = store.state.settings.mode === 'simulation';
    const simBtn = document.getElementById('btn-sim-demo');
    simBtn.classList.toggle('hidden', !isSim);
    const anyMoving = store.state.trains.some((t) => t.runtimeState.speed > 0);
    document.getElementById('sim-demo-icon').textContent = anyMoving ? '⏸' : '▶';
    document.getElementById('sim-demo-label').textContent = anyMoving ? 'Pause' : 'Demo-Fahrt';

    // Mode pill
    const modeIndicatorDot = document.querySelector('#mode-indicator .status-dot');
    const modeTextEl = document.getElementById('mode-indicator-text');
    const mode = store.state.settings.mode;
    if (mode === 'hub') {
      const hs = store.hubStatus;
      if (hs.railFault) {
        modeTextEl.textContent = '⚠️ Kurzschluss!';
        if (modeIndicatorDot) modeIndicatorDot.className = 'status-dot dot-red';
      } else if (hs.connected) {
        const phaseBadge =
          hs.autoPhase === 'pre_charge'
            ? ' · Vorladen'
            : hs.autoPhase === 'active'
            ? ' · Autark'
            : hs.autoPhase === 'idle'
            ? ' · Pause'
            : '';
        modeTextEl.textContent = `⚡ Hub${phaseBadge} · ${Math.round(hs.railCurrentMa || 0)}mA`;
        if (modeIndicatorDot) modeIndicatorDot.className = 'status-dot dot-green';
      } else {
        modeTextEl.textContent = 'Hub (verbindet…)';
        if (modeIndicatorDot) modeIndicatorDot.className = 'status-dot dot-blue';
      }
    } else {
      modeTextEl.textContent = 'Simulation';
      if (modeIndicatorDot) modeIndicatorDot.className = 'status-dot dot-blue';
    }
    this._updateHubOfflineOverlay();
  }

  _updateMapFooterStats() {
    const trainCount = store.state.trains.length;
    const rfidCount = store.state.track.tiles.filter((t) => t.rfidUid).length;
    document.getElementById('stat-active-trains').textContent = `🚂 ${trainCount} ${trainCount === 1 ? 'Zug' : 'Züge'}`;
    document.getElementById('stat-rfid-count').textContent = `📡 ${rfidCount} NFC-Tags`;

    const dashMapSel = document.getElementById('dashboard-map-select');
    if (dashMapSel) {
      const maps = store.getMapList();
      const html = maps
        .map(
          (m) =>
            `<option value="${m.id}" ${m.id === store.state.activeMapId ? 'selected' : ''}>${this._escape(m.name)}</option>`
        )
        .join('');
      if (dashMapSel.innerHTML !== html) {
        dashMapSel.innerHTML = html;
      }
      dashMapSel.value = store.state.activeMapId;
    }
  }

  // ==========================================================================
  // MODUL B: ZUG-STEUERUNG (CONTROL PANEL)
  // ==========================================================================
  _bindControlPanel() {
    const speedSlider = document.getElementById('ctrl-speed-slider');
    speedSlider.addEventListener('input', () => {
      const train = store.getSelectedTrain();
      if (!train) return;
      document.getElementById('ctrl-speed-value').textContent = `${speedSlider.value} %`;
      hardware.set_speed(train.id, Number(speedSlider.value));
    });

    document.querySelectorAll('.preset-speed').forEach((btn) => {
      btn.addEventListener('click', () => {
        const train = store.getSelectedTrain();
        if (!train) return;
        hardware.set_speed(train.id, Number(btn.dataset.speed));
      });
    });

    document.querySelectorAll('.dir-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const train = store.getSelectedTrain();
        if (!train) return;
        hardware.set_direction(train.id, Number(btn.dataset.dir));
      });
    });

    document.getElementById('btn-emergency-stop').addEventListener('click', () => {
      hardware.emergency_stop();
    });

    document.getElementById('btn-train-enabled')?.addEventListener('click', () => {
      const train = store.getSelectedTrain();
      if (!train) return;
      hardware.set_train_enabled(train.id, train.enabled === false);
    });

    document.getElementById('btn-ctrl-cal-cancel').addEventListener('click', () => {
      const train = store.getSelectedTrain();
      if (!train) return;
      hardware.cancel_calibration(train.id);
    });

    document.getElementById('btn-return-charge').addEventListener('click', () => {
      const train = store.getSelectedTrain();
      if (!train) return;
      hardware.set_return_to_charge(train.id, !train.runtimeState.returnToCharge);
    });

    // Routing Mode (Manuell / Auto)
    document.querySelectorAll('#routing-mode-group .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const train = store.getSelectedTrain();
        if (!train) return;
        hardware.set_routing_mode(train.id, btn.dataset.routing);
      });
    });

    // Target Station Selector
    document.getElementById('ctrl-target-tile').addEventListener('change', (e) => {
      const train = store.getSelectedTrain();
      if (!train) return;
      hardware.set_target_tile(train.id, e.target.value);
    });

    // Steam 3-way segmented control
    document.querySelectorAll('#steam-mode-group .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const train = store.getSelectedTrain();
        if (!train) return;
        hardware.set_steam(train.id, btn.dataset.steam);
      });
    });

    // Light toggle, WS2812 effect selector & brightness slider
    document.getElementById('btn-toggle-light').addEventListener('click', () => {
      const train = store.getSelectedTrain();
      if (!train) return;
      hardware.set_light(train.id, !train.runtimeState.lightOn);
    });

    document.getElementById('ctrl-light-effect')?.addEventListener('change', (e) => {
      const train = store.getSelectedTrain();
      if (!train) return;
      hardware.set_light_effect(train.id, e.target.value);
    });

    const lightBriSlider = document.getElementById('ctrl-light-brightness');
    if (lightBriSlider) {
      lightBriSlider.addEventListener('input', () => {
        document.getElementById('light-brightness-val').textContent = `${lightBriSlider.value}%`;
      });
      lightBriSlider.addEventListener('change', () => {
        const train = store.getSelectedTrain();
        if (!train) return;
        hardware.set_light_brightness(train.id, Number(lightBriSlider.value));
      });
    }

    // Separate Cabin / Firebox Light toggle & effect selector (LED 2)
    document.getElementById('btn-toggle-cabin')?.addEventListener('click', () => {
      const train = store.getSelectedTrain();
      if (!train) return;
      hardware.set_cabin_light(train.id, !train.runtimeState.cabinLightOn);
    });

    document.getElementById('ctrl-cabin-effect')?.addEventListener('change', (e) => {
      const train = store.getSelectedTrain();
      if (!train) return;
      hardware.set_cabin_effect(train.id, e.target.value);
    });

    // Horn sound selector, horn trigger, driving sound toggle & volume slider
    document.getElementById('ctrl-horn-type')?.addEventListener('change', (e) => {
      const train = store.getSelectedTrain();
      if (!train) return;
      hardware.set_horn_sound(train.id, e.target.value);
    });

    document.getElementById('btn-horn').addEventListener('click', () => {
      const train = store.getSelectedTrain();
      if (!train) return;
      hardware.trigger_horn(train.id);
    });

    document.getElementById('btn-toggle-sound').addEventListener('click', () => {
      const train = store.getSelectedTrain();
      if (!train) return;
      hardware.set_sound(train.id, !train.runtimeState.soundOn);
    });

    const soundVolSlider = document.getElementById('ctrl-sound-volume');
    if (soundVolSlider) {
      soundVolSlider.addEventListener('input', () => {
        document.getElementById('sound-volume-val').textContent = `${soundVolSlider.value}%`;
      });
      soundVolSlider.addEventListener('change', () => {
        const train = store.getSelectedTrain();
        if (!train) return;
        hardware.set_sound_volume(train.id, Number(soundVolSlider.value));
      });
    }
  }

  renderControlPanel() {
    const train = store.getSelectedTrain();
    this.renderTelemetryAndPills();
    if (!train) return;

    const rt = train.runtimeState;
    const feat = train.features || {};

    // Header identity
    document.getElementById('ctrl-train-color').style.background = train.color;
    document.getElementById('ctrl-train-name').textContent = train.name;

    const connEl = document.getElementById('ctrl-connection-badge');
    const modeLabel = store.state.settings.mode === 'hub' ? 'Hub' : 'Simulation';
    if (rt.sleeping && store.state.settings.mode === 'hub') {
      connEl.className = 'conn-status conn-offline';
      connEl.textContent = `😴 Schläft · ${modeLabel}`;
    } else {
      connEl.className = `conn-status ${rt.online ? 'conn-online' : 'conn-offline'}`;
      connEl.textContent = rt.online ? `● Online · ${modeLabel}` : `● Offline · ${modeLabel}`;
    }

    const enableBtn = document.getElementById('btn-train-enabled');
    const enableLbl = document.getElementById('train-enabled-label');
    if (enableBtn && enableLbl) {
      const isEnabled = train.enabled !== false;
      enableBtn.className = `train-enable-btn ${isEnabled ? 'active' : 'disabled-train'}`;
      enableLbl.textContent = isEnabled ? '✓ Aktiv' : '⛔ Aus';
    }

    // Speed & Presets
    const slider = document.getElementById('ctrl-speed-slider');
    slider.value = rt.speed;
    document.getElementById('ctrl-speed-value').textContent = `${rt.speed} %`;

    document.querySelectorAll('.preset-speed').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.speed) === rt.speed);
    });

    // Direction
    const effDir = rt.speed === 0 ? 0 : rt.direction;
    document.getElementById('btn-dir-rev').classList.toggle('active', effDir === -1);
    document.getElementById('btn-dir-stop').classList.toggle('active', effDir === 0);
    document.getElementById('btn-dir-fwd').classList.toggle('active', effDir === 1);

    // Return to Charge
    const chargeBtn = document.getElementById('btn-return-charge');
    chargeBtn.classList.toggle('active', Boolean(rt.returnToCharge));
    document.getElementById('charge-mode-pill').textContent = rt.returnToCharge ? 'AKTIV' : 'AUS';

    // Routing Mode & Target Dropdown
    const routingMode = rt.routingMode === 'manual' ? 'manual' : 'auto';
    document.querySelectorAll('#routing-mode-group .seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.routing === routingMode);
    });
    const targetSel = document.getElementById('ctrl-target-tile');
    const goalTiles = store.state.track.tiles.filter(
      (t) => t.rfidUid || t.type === 'charger' || t.type === 'station' || isGateTile(t) || t.type === 'bridge' || t.type === 'construction'
    );
    const optionsHtml =
      `<option value="">🎯 Freie Fahrt</option>` +
      goalTiles
        .map(
          (t) =>
            `<option value="${t.id}" ${t.id === rt.targetTileId ? 'selected' : ''}>🎯 ${this._escape(t.label)}</option>`
        )
        .join('');
    if (targetSel.innerHTML !== optionsHtml) {
      targetSel.innerHTML = optionsHtml;
    }
    targetSel.value = rt.targetTileId || '';

    // Dynamic Hardware Features Visibility
    const hasAnyEffect = feat.steam || feat.light || feat.sound;
    document.getElementById('ctrl-effects-section').classList.toggle('hidden', !hasAnyEffect);

    document.getElementById('ctrl-feature-steam').classList.toggle('hidden', !feat.steam);
    document.querySelectorAll('#steam-mode-group .seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.steam === rt.steamMode);
    });

    const lightWrap = document.getElementById('ctrl-feature-light');
    if (lightWrap) lightWrap.classList.toggle('hidden', !feat.light);
    const lightBtn = document.getElementById('btn-toggle-light');
    lightBtn.classList.toggle('active', Boolean(rt.lightOn));
    document.getElementById('light-state-pill').textContent = rt.lightOn ? 'AN' : 'AUS';

    const lightEffSel = document.getElementById('ctrl-light-effect');
    if (lightEffSel) lightEffSel.value = rt.lightEffect || 'Warmes Fahrlicht';
    const lightBri = rt.lightBrightness ?? 85;
    const lightBriSlider = document.getElementById('ctrl-light-brightness');
    if (lightBriSlider) lightBriSlider.value = lightBri;
    const lightBriVal = document.getElementById('light-brightness-val');
    if (lightBriVal) lightBriVal.textContent = `${lightBri}%`;

    const cabinBtn = document.getElementById('btn-toggle-cabin');
    if (cabinBtn) cabinBtn.classList.toggle('active', Boolean(rt.cabinLightOn));
    const cabinPill = document.getElementById('cabin-state-pill');
    if (cabinPill) cabinPill.textContent = rt.cabinLightOn ? 'AN' : 'AUS';
    const cabinEffSel = document.getElementById('ctrl-cabin-effect');
    if (cabinEffSel) cabinEffSel.value = rt.cabinLightEffect || 'Kesselfeuer';

    document.getElementById('ctrl-feature-sound').classList.toggle('hidden', !feat.sound);
    document.getElementById('btn-toggle-sound').classList.toggle('active', Boolean(rt.soundOn));
    const hornTypeSel = document.getElementById('ctrl-horn-type');
    if (hornTypeSel) hornTypeSel.value = rt.hornSound || 'Dampfpfeife';
    const soundVol = rt.soundVolume ?? 60;
    const soundVolSlider = document.getElementById('ctrl-sound-volume');
    if (soundVolSlider) soundVolSlider.value = soundVol;
    const soundVolVal = document.getElementById('sound-volume-val');
    if (soundVolVal) soundVolVal.textContent = `${soundVol}%`;

    document.getElementById('ctrl-feature-battery').classList.toggle('hidden', !feat.battery);
  }

  renderTelemetryAndPills() {
    // Update train selector pills (hide duplicate selector when only 1 train exists; no duplicate battery %)
    const pillsEl = document.getElementById('train-selector-list');
    const selectorSection = pillsEl?.closest('.train-selector-section');
    if (selectorSection) {
      selectorSection.classList.toggle('hidden', store.state.trains.length <= 1);
    }
    pillsEl.innerHTML = store.state.trains
      .map((t) => {
        const active = t.id === store.state.selectedTrainId;
        const disabledMark = t.enabled === false ? '⛔ ' : (t.runtimeState.sleeping && store.state.settings.mode === 'hub' ? '😴 ' : '');
        return `
          <button type="button" class="train-pill-btn ${active ? 'active' : ''}" data-select-train="${t.id}">
            <span class="train-pill-dot" style="background:${t.color}"></span>
            <span>${disabledMark}${this._escape(t.name)}</span>
          </button>
        `;
      })
      .join('');

    pillsEl.querySelectorAll('.train-pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.selectTrain(btn.dataset.selectTrain);
      });
    });

    const train = store.getSelectedTrain();
    if (!train) return;
    const rt = train.runtimeState;

    // Live speed readout (throttle % + modeled cm/s + grade badge)
    const speedReadoutEl = document.getElementById('ctrl-speed-value');
    if (speedReadoutEl) {
      const liveCmS = rt.speed > 0 ? (rt.actualCmPerSec || rt.predictedCmPerSec || 0) : 0;
      const gradePct = rt.currentGradePct || 0;
      const gradeStr = rt.speed > 0 && Math.abs(gradePct) >= 2
        ? ` · ${gradePct > 0 ? '⛰️+' : '↘'}${gradePct}%`
        : '';
      speedReadoutEl.textContent = rt.speed > 0
        ? `${rt.speed} % · ${liveCmS.toFixed(1)} cm/s${gradeStr}`
        : `${rt.speed} %`;
    }

    // Active Calibration Banner in Control Panel
    const calBanner = document.getElementById('ctrl-cal-banner');
    const calState = physicsTracker.getCalibrationState(train.id);
    if (calBanner) {
      calBanner.classList.toggle('hidden', !calState);
      if (calState) {
        document.getElementById('ctrl-cal-status').textContent = calState.statusText;
        document.getElementById('ctrl-cal-bar').style.width = `${calState.progressPct}%`;
      }
    }

    // Live steam indicator
    const steamLiveEl = document.getElementById('steam-live-state');
    if (rt.steamMode === 'sync') {
      steamLiveEl.textContent = rt.steamPuffing ? '(Sync · dampft!)' : '(Sync · bereit)';
    } else if (rt.steamMode === 'interval') {
      steamLiveEl.textContent = rt.steamPuffing ? '(dampft…)' : '(Pause)';
    } else if (rt.steamMode === 'on') {
      steamLiveEl.textContent = '(aktiv)';
    } else {
      steamLiveEl.textContent = '';
    }

    // Battery telemetry (percentage shown once on summary pill, voltage/status inside)
    const batPct = Math.max(0, Math.min(100, rt.batteryPct ?? 0));
    const batV = (rt.batteryVoltage ?? 3.7).toFixed(2);
    const batPill = document.getElementById('ctrl-battery-summary-pill');
    if (batPill) {
      batPill.textContent = rt.isCharging ? `⚡ ${batPct}%` : `🔋 ${batPct}%`;
    }
    document.getElementById('ctrl-battery-text').textContent = rt.isCharging
      ? `⚡ Lädt · ${batV} V`
      : `${batV} V`;

    const fillEl = document.getElementById('ctrl-battery-fill');
    fillEl.style.width = `${batPct}%`;
    fillEl.className = 'battery-bar-fill';
    if (rt.isCharging) {
      fillEl.classList.add('charging');
    } else if (batPct <= 15) {
      fillEl.classList.add('critical');
    } else if (batPct <= 35) {
      fillEl.classList.add('low');
    }

    // Last RFID location
    const tile = store.state.track.tiles.find((t) => t.id === rt.lastRfidTileId);
    document.getElementById('ctrl-last-rfid-place').textContent = tile ? tile.label : 'Unbekannt';
    document.getElementById('ctrl-last-rfid-meta').textContent = rt.lastRfidUid
      ? `${rt.lastRfidUid} · ${rt.lastRfidTime || '--:--:--'}`
      : 'Noch kein Scan';

    // Safety & Dispatcher status (context-sensitive: only show bridge status when map has a bridge!)
    const hasBridge = hasBridgeOnTrack(store.state.track.tiles);
    const telemetryGrid = document.getElementById('ctrl-telemetry-grid');
    const safetyBox = document.getElementById('ctrl-safety-box');
    const safetyLabel = document.getElementById('ctrl-safety-label');
    const safetyEl = document.getElementById('ctrl-safety-text');
    const safetySub = document.getElementById('ctrl-safety-sub');

    const showSafetyBox = (show, label = '🛡️ Sicherheit') => {
      if (safetyBox) safetyBox.classList.toggle('hidden', !show);
      if (telemetryGrid) telemetryGrid.classList.toggle('single-col', !show);
      if (safetyLabel) safetyLabel.textContent = label;
    };

    if (rt.holdReason === 'power_off' || store.state.settings.railwayPower === false) {
      showSafetyBox(true, hasBridge ? '🛡️ Sicherheit' : '🚦 Status');
      safetyEl.textContent = '⏻ Eisenbahn AUS';
      safetyEl.className = 'text-danger';
      safetySub.textContent = 'Alle Züge gesperrt';
    } else if (rt.holdReason === 'disabled' || train.enabled === false) {
      showSafetyBox(true, hasBridge ? '🛡️ Sicherheit' : '🚦 Status');
      safetyEl.textContent = '⛔ Zug deaktiviert';
      safetyEl.className = 'text-danger';
      safetySub.textContent = 'Fährt nicht (auch bei Automatik)';
    } else if (rt.holdReason === 'rfid_wait') {
      const waitSec = rt.waitingForRfidSinceMs
        ? Math.max(0, Math.round((Date.now() - rt.waitingForRfidSinceMs) / 1000))
        : 0;
      showSafetyBox(true, hasBridge ? '🛡️ Sicherheit' : '🚦 Status');
      safetyEl.textContent = '📡 Wartet auf NFC-Scan';
      safetyEl.className = 'text-danger';
      safetySub.textContent = `${rt.waitingForRfidLabel || 'Checkpoint'} (${waitSec}s)`;
    } else if (rt.holdReason === 'switch') {
      showSafetyBox(true, hasBridge ? '🛡️ Sicherheit' : '🚦 Status');
      safetyEl.textContent = '🔀 Wartet auf Weiche';
      safetyEl.className = 'text-danger';
      safetySub.textContent = `${rt.waitingForSwitchLabel || 'Weiche'} bestätigt…`;
    } else if (rt.holdReason === 'crossing') {
      showSafetyBox(true, hasBridge ? '🛡️ Sicherheit' : '🚦 Status');
      safetyEl.textContent = '🚧 Wartet vor Schranke';
      safetyEl.className = 'text-danger';
      safetySub.textContent = `${rt.waitingForCrossingLabel || 'Schranke'} geschlossen`;
    } else if (rt.holdReason === 'train') {
      showSafetyBox(true, hasBridge ? '🛡️ Sicherheit' : '🚦 Status');
      safetyEl.textContent = '⏳ Wartet (Block belegt)';
      safetyEl.className = 'text-danger';
      safetySub.textContent = `Voraus: ${rt.blockedByTrainName || 'anderer Zug'}`;
    } else if (hasBridge && rt.waitingForBridge) {
      showSafetyBox(true, '🛡️ Sicherheit');
      safetyEl.textContent = 'Wartet vor Brücke';
      safetyEl.className = 'text-danger';
      safetySub.textContent = '📣 Gestoppt an Station davor';
    } else if (hasBridge && store.state.bridgeOpen) {
      showSafetyBox(true, '🛡️ Sicherheit');
      safetyEl.textContent = 'Brücke offen';
      safetyEl.className = 'text-danger';
      safetySub.textContent = rt.routingMode === 'auto' ? '🧠 Auto-Umleitung aktiv' : 'Stopp an Station davor';
    } else if (rt.returnToCharge) {
      showSafetyBox(true, hasBridge ? '🛡️ Sicherheit' : '🧭 Navigation');
      safetyEl.textContent = '⚡ Fahrt zur Tankstelle';
      safetyEl.className = 'text-ok';
      safetySub.textContent = rt.autoChargingTriggered ? 'Akku niedrig (Auto-Laden)' : 'Stellwerk schaltet Weichen';
    } else if (rt.targetTileId) {
      const targetTile = store.state.track.tiles.find((t) => t.id === rt.targetTileId);
      showSafetyBox(true, hasBridge ? '🛡️ Sicherheit' : '🧭 Navigation');
      safetyEl.textContent = `🎯 ${targetTile?.label || 'Ziel aktiv'}`;
      safetyEl.className = 'text-ok';
      safetySub.textContent = 'Stellwerk leitet Zug';
    } else if (hasBridge) {
      showSafetyBox(true, '🛡️ Sicherheit');
      safetyEl.textContent = 'Brücke geschlossen';
      safetyEl.className = 'text-ok';
      safetySub.textContent = store.state.settings.autoMode
        ? '🤖 Eisenbahn-Automatik aktiv'
        : rt.routingMode === 'auto'
        ? '🧠 Intelligente Leitung'
        : '🖐️ Manueller Betrieb';
    } else {
      showSafetyBox(false);
    }
  }

  // ==========================================================================
  // MODUL D: RFID / NFC ANLERN-MENÜ
  // ==========================================================================
  _bindRfidView() {
    document.getElementById('rfid-tile-select').addEventListener('change', (e) => {
      this._selectRfidTile(e.target.value);
    });

    document.getElementById('btn-rfid-sim-unknown').addEventListener('click', () => {
      const uid = simulator.simulateUnknownRfidScan();
      document.getElementById('rfid-uid-input').value = uid;
      showToast(`Zufällige NFC-UID gescannt: ${uid}`, 'warn');
    });

    document.getElementById('btn-rfid-assign').addEventListener('click', () => {
      const tileId = document.getElementById('rfid-tile-select').value;
      const uid = document.getElementById('rfid-uid-input').value.trim().toUpperCase();
      if (!tileId) {
        showToast('Bitte zuerst ein Gleisstück auswählen!', 'warn');
        return;
      }
      if (!uid) {
        showToast('Bitte zuerst einen NFC-Sticker scannen oder eine UID eingeben!', 'warn');
        return;
      }

      // Clear duplicate UID from any other tile so every UID maps cleanly to 1 tile
      for (const t of store.state.track.tiles) {
        if (t.rfidUid && t.rfidUid.toUpperCase() === uid && t.id !== tileId) {
          t.rfidUid = '';
        }
      }

      const tile = store.state.track.tiles.find((t) => t.id === tileId);
      if (!tile) return;
      tile.rfidUid = uid;
      store.saveNow();
      store.emit('track_changed');
      this.renderRfidView();
      this.rfidRenderer.triggerRfidPulse(tile);
      showToast(`✅ NFC-Tag ${uid} an „${tile.label}“ zugewiesen!`, 'ok');
    });

    // Copy NDEF Tag Code for external NFC app (e.g. NFC Tools)
    document.getElementById('btn-rfid-copy-code')?.addEventListener('click', async () => {
      const payloadEl = document.getElementById('rfid-ndef-payload');
      const code = payloadEl?.textContent || '';
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
        showToast(`📋 Tag-Code kopiert: ${code}`, 'ok');
      } catch (_) {
        showToast(`Tag-Code: ${code}`, 'info');
      }
    });

    // Direct Web-NFC Tag Writer (supported in Chrome on Android)
    document.getElementById('btn-rfid-webnfc-write')?.addEventListener('click', async () => {
      const payloadEl = document.getElementById('rfid-ndef-payload');
      const code = payloadEl?.textContent || '';
      if (!('NDEFReader' in window)) {
        showToast(
          'ℹ️ Web-NFC ist nur in Chrome auf Android verfügbar. Nutze am PC einfach Weg 1 (Lok über leeren Sticker fahren) oder kopiere den Code in die App „NFC Tools“.',
          'warn'
        );
        return;
      }
      try {
        // eslint-disable-next-line no-undef
        const ndef = new NDEFReader();
        showToast('📲 Halte jetzt den NTAG213-Sticker an die Rückseite deines Smartphones…', 'info');
        await ndef.write({ records: [{ recordType: 'text', data: code }] });
        showToast(`✅ NTAG213 erfolgreich beschrieben mit: ${code}`, 'ok');
      } catch (err) {
        showToast(`❌ Web-NFC Schreibfehler: ${err.message}`, 'danger');
      }
    });
  }

  _selectRfidTile(tileId) {
    this.rfidSelectedTileId = tileId;
    const select = document.getElementById('rfid-tile-select');
    if (select) select.value = tileId || '';
    const tile = store.state.track.tiles.find((t) => t.id === tileId);
    const badge = document.getElementById('rfid-selected-tile-badge');
    badge.textContent = tile ? `${tile.label} (${tile.x},${tile.y})` : 'Kein Gleis gewählt';

    // Update generated NDEF tag code for this tile
    const payloadEl = document.getElementById('rfid-ndef-payload');
    if (payloadEl) {
      payloadEl.textContent = tile
        ? `SRCC|${tile.id}|${tile.label}${tile.rfidUid ? `|${tile.rfidUid}` : ''}`
        : 'SRCC|keine_auswahl';
    }

    this.rfidRenderer.setSelectedTile(tileId);
    this.rfidRenderer.renderStatic(store.state);
  }

  _updateRfidScannerFeed(uid, train, matchedTile, timestamp) {
    const box = document.getElementById('scanner-feed-box');
    const lbl = document.getElementById('scanner-status-label');
    const code = document.getElementById('scanner-uid-display');
    const meta = document.getElementById('scanner-meta');
    const input = document.getElementById('rfid-uid-input');

    if (!box) return;
    box.classList.remove('waiting');
    box.classList.add('scanned');
    lbl.textContent = matchedTile
      ? `Bekannter NFC-Tag erkannt (${matchedTile.label})`
      : 'Neuer / unbekannter NFC-Tag erkannt!';
    code.textContent = uid;
    meta.textContent = `Empfangen um ${timestamp} von ${train?.name || 'Scanner'}`;

    if (this.activeTab === 'rfid' && !matchedTile) {
      input.value = uid;
    }
  }

  renderRfidView() {
    const tiles = store.state.track.tiles;
    if (!this.rfidSelectedTileId && tiles.length > 0) {
      this.rfidSelectedTileId = tiles[0].id;
    }

    // Populate dropdown
    const select = document.getElementById('rfid-tile-select');
    select.innerHTML = tiles
      .map(
        (t) =>
          `<option value="${t.id}" ${t.id === this.rfidSelectedTileId ? 'selected' : ''}>
            ${this._escape(t.label)} (${t.x},${t.y})${t.rfidUid ? ` [✓ ${t.rfidUid}]` : ''}
          </option>`
      )
      .join('');

    // Show/hide sim button based on mode
    const simBtn = document.getElementById('btn-rfid-sim-unknown');
    simBtn.classList.toggle('hidden', store.state.settings.mode !== 'simulation');

    this._selectRfidTile(this.rfidSelectedTileId);

    // Render assigned RFID table
    const tagged = tiles.filter((t) => t.rfidUid);
    document.getElementById('rfid-table-count').textContent = `${tagged.length} Tags`;
    const tbody = document.getElementById('rfid-table-body');

    if (tagged.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:18px; color:#6E8CA0;">Noch keine NFC-Tags zugewiesen.</td></tr>`;
      return;
    }

    tbody.innerHTML = tagged
      .map(
        (t) => `
        <tr>
          <td><code class="uid-code">${this._escape(t.rfidUid)}</code></td>
          <td>${this._escape(t.label)}</td>
          <td>${TILE_CATALOG[t.type]?.name || t.type}</td>
          <td>(${t.x}, ${t.y})</td>
          <td>
            <div class="table-actions">
              <button class="comic-btn btn-xs btn-secondary" data-rfid-highlight="${t.id}">📍 Zeigen</button>
              <button class="comic-btn btn-xs btn-outline" data-rfid-rename="${t.id}">✏️ Name</button>
              <button class="comic-btn btn-xs btn-danger" data-rfid-remove="${t.id}">🗑️</button>
            </div>
          </td>
        </tr>
      `
      )
      .join('');

    tbody.querySelectorAll('[data-rfid-highlight]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tile = store.state.track.tiles.find((t) => t.id === btn.dataset.rfidHighlight);
        if (!tile) return;
        this.rfidRenderer.setHighlightedTile(tile.id, 2400);
        this.rfidRenderer.renderStatic(store.state);
        this.rfidRenderer.triggerRfidPulse(tile);
      });
    });

    tbody.querySelectorAll('[data-rfid-rename]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tile = store.state.track.tiles.find((t) => t.id === btn.dataset.rfidRename);
        if (!tile) return;
        const newName = prompt('Neuer Anzeigename für dieses Gleisstück:', tile.label);
        if (newName && newName.trim()) {
          tile.label = newName.trim();
          store.saveNow();
          store.emit('track_changed');
          this.renderRfidView();
        }
      });
    });

    tbody.querySelectorAll('[data-rfid-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tile = store.state.track.tiles.find((t) => t.id === btn.dataset.rfidRemove);
        if (!tile) return;
        tile.rfidUid = '';
        store.saveNow();
        store.emit('track_changed');
        this.renderRfidView();
        showToast(`NFC-Tag von „${tile.label}“ entfernt.`, 'warn');
      });
    });
  }

  // ==========================================================================
  // MODUL E: ZUG-VERWALTUNG (FLOTTE)
  // ==========================================================================
  _bindFleetView() {
    document.getElementById('btn-new-train').addEventListener('click', () => {
      this.fleetEditingId = null;
      this._loadFleetForm(null);
      const editDetails = document.getElementById('fleet-edit-details');
      if (editDetails) {
        editDetails.open = true;
        setTimeout(() => editDetails.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
      }
    });

    document.querySelectorAll('#fleet-color-swatches .swatch').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('fleet-color').value = btn.dataset.color;
      });
    });

    document.getElementById('fleet-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('fleet-id').value;
      const name = document.getElementById('fleet-name').value.trim();
      const type = document.getElementById('fleet-type').value;
      const color = document.getElementById('fleet-color').value;
      const entityPrefix = document.getElementById('fleet-prefix').value.trim().toLowerCase().replace(/\s+/g, '_');
      const autoLearn = document.getElementById('fleet-autolearn').checked;
      const esphomeUrl = document.getElementById('fleet-esphome-url').value.trim();
      const startTileId = document.getElementById('fleet-start-tile').value;

      const features = {
        steam: document.getElementById('feat-steam').checked,
        light: document.getElementById('feat-light').checked,
        sound: document.getElementById('feat-sound').checked,
        battery: document.getElementById('feat-battery').checked,
      };

      if (!name || !entityPrefix) return;

      if (id) {
        const existing = store.state.trains.find((t) => t.id === id);
        if (existing) {
          existing.name = name;
          existing.type = type;
          existing.color = color;
          existing.entityPrefix = entityPrefix;
          existing.esphomeUrl = esphomeUrl;
          existing.features = features;
          if (!existing.physicsModel) {
            existing.physicsModel = createDefaultPhysicsModel(existing.maxCmPerSec);
          }
          existing.physicsModel.autoLearn = autoLearn;
          if (startTileId && startTileId !== existing.runtimeState.position?.tileId) {
            existing.runtimeState.position = getDefaultPlacement(store.state.track.tiles, startTileId);
          }
          showToast(`🚂 ${name} gespeichert!`, 'ok');
        }
      } else {
        const newId = `train_${Date.now().toString(36)}`;
        const placement = getDefaultPlacement(store.state.track.tiles, startTileId);
        const physicsModel = createDefaultPhysicsModel(28);
        physicsModel.autoLearn = autoLearn;
        store.state.trains.push({
          id: newId,
          name,
          type,
          color,
          entityPrefix,
          esphomeUrl,
          enabled: true,
          maxCmPerSec: physicsModel.vMaxCmPerSec,
          physicsModel,
          features,
          runtimeState: {
            online: store.state.settings.mode === 'simulation',
            speed: 0,
            actualCmPerSec: 0,
            predictedCmPerSec: 0,
            currentGradePct: 0,
            direction: 1,
            routingMode: 'auto',
            targetTileId: '',
            holdReason: null,
            blockedByTrainName: '',
            waitingForBridge: false,
            waitingForRfidTileId: '',
            waitingForRfidLabel: '',
            waitingForRfidSinceMs: 0,
            waitingForSwitchTileId: '',
            waitingForSwitchLabel: '',
            resumeSpeedAfterHold: 0,
            resumeDirAfterHold: 0,
            autoChargingTriggered: false,
            steamMode: features.steam ? 'sync' : 'off',
            steamPuffing: false,
            steamBurstUntil: 0,
            lightOn: features.light,
            lightEffect: type === 'express' ? 'Fernlicht' : 'Warmes Fahrlicht',
            lightBrightness: 85,
            cabinLightOn: false,
            cabinLightEffect: 'Kesselfeuer',
            hornFlashUntil: 0,
            soundOn: false,
            hornSound: type === 'steam' || type === 'coal_steam' ? 'Dampfpfeife' : 'Signalhorn',
            soundVolume: 60,
            returnToCharge: false,
            batteryPct: 95,
            batteryVoltage: 4.15,
            isCharging: false,
            lastRfidUid: null,
            lastRfidTileId: placement.tileId,
            lastRfidTime: null,
            position: placement,
            visualOffset: { x: 0, y: 0 },
          },
        });
        this.fleetEditingId = newId;
        store.state.selectedTrainId = newId;
        showToast(`🎉 Neuer Zug „${name}“ hinzugefügt! Fahr-Modell lernt automatisch.`, 'ok');
      }

      store.saveNow();
      store.emit('trains_changed');
      this.renderFleetView();
      const editDetails = document.getElementById('fleet-edit-details');
      if (editDetails) editDetails.open = false;
    });

    document.getElementById('btn-fleet-calibrate').addEventListener('click', () => {
      const id = document.getElementById('fleet-id').value;
      if (!id) {
        showToast('Bitte speichere den neuen Zug zuerst, bevor die Kalibrationsfahrt startet.', 'warn');
        return;
      }
      if (physicsTracker.isCalibrating(id)) {
        hardware.cancel_calibration(id);
        this.renderFleetView();
        return;
      }
      store.selectTrain(id);
      const res = hardware.start_calibration(id);
      if (res.ok) {
        // Switch to Dashboard so user can watch the calibration drive live on the map!
        const dashTab = document.querySelector('.nav-tab[data-tab="dashboard"]');
        if (dashTab) dashTab.click();
      }
    });

    document.getElementById('btn-fleet-reset-model').addEventListener('click', () => {
      const id = document.getElementById('fleet-id').value;
      if (!id) return;
      hardware.reset_physics_model(id);
      this.renderFleetView();
    });

    document.getElementById('fleet-autolearn').addEventListener('change', (e) => {
      const id = document.getElementById('fleet-id').value;
      if (!id) return;
      hardware.set_auto_learn(id, e.target.checked);
    });

    document.getElementById('btn-fleet-delete').addEventListener('click', () => {
      const id = document.getElementById('fleet-id').value;
      if (!id) return;
      if (store.state.trains.length <= 1) {
        showToast('Mindestens ein Zug muss in der Flotte bleiben!', 'warn');
        return;
      }
      const train = store.state.trains.find((t) => t.id === id);
      if (!confirm(`Zug „${train?.name}“ wirklich löschen?`)) return;

      store.state.trains = store.state.trains.filter((t) => t.id !== id);
      if (store.state.selectedTrainId === id) {
        store.state.selectedTrainId = store.state.trains[0].id;
      }
      this.fleetEditingId = store.state.trains[0].id;
      store.saveNow();
      store.emit('trains_changed');
      this.renderFleetView();
      const editDetails = document.getElementById('fleet-edit-details');
      if (editDetails) editDetails.open = false;
      showToast(`Zug „${train?.name}“ gelöscht.`, 'warn');
    });
  }

  _populateFleetStartTiles(selectedTileId = null) {
    const select = document.getElementById('fleet-start-tile');
    select.innerHTML = store.state.track.tiles
      .map(
        (t) =>
          `<option value="${t.id}" ${t.id === selectedTileId ? 'selected' : ''}>${this._escape(t.label)} (${t.x},${t.y})</option>`
      )
      .join('');
  }

  renderFleetView() {
    const grid = document.getElementById('fleet-cards-grid');
    grid.innerHTML = store.state.trains
      .map((t) => {
        const active = t.id === this.fleetEditingId;
        const tags = [
          t.features.steam ? '💨 Dampf' : null,
          t.features.light ? '💡 Licht' : null,
          t.features.sound ? '📣 Sound' : null,
          t.features.battery ? '🔋 Akku' : null,
        ]
          .filter(Boolean)
          .map((lbl) => `<span class="feat-tag">${lbl}</span>`)
          .join('');
        return `
          <div class="fleet-card ${active ? 'active' : ''}" data-fleet-id="${t.id}">
            <div class="fleet-card-top">
              <div class="fleet-avatar" style="background:${t.color}22">
                ${renderTrainCardIconSVG(t.type, t.color)}
              </div>
              <div class="fleet-card-title">
                <h4>${this._escape(t.name)}</h4>
                <small>Lok-ID: ${this._escape(t.entityPrefix)} · ${
                  physicsTracker.isCalibrating(t.id)
                    ? '🎯 Kalibriert…'
                    : t.physicsModel?.calibrated
                    ? `✅ ${t.physicsModel.vMaxCmPerSec} cm/s (${t.physicsModel.confidencePct}%)`
                    : `🧠 ${t.physicsModel?.vMaxCmPerSec ?? t.maxCmPerSec} cm/s (${t.physicsModel?.sampleCount || 0} Mess.)`
                }</small>
              </div>
            </div>
            <div class="fleet-feature-tags">${tags || '<span class="feat-tag">Basis-Lok</span>'}</div>
          </div>
        `;
      })
      .join('');

    grid.querySelectorAll('.fleet-card').forEach((card) => {
      card.addEventListener('click', () => {
        this.fleetEditingId = card.dataset.fleetId;
        this.renderFleetView();
        const editDetails = document.getElementById('fleet-edit-details');
        if (editDetails) {
          editDetails.open = true;
          setTimeout(() => editDetails.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
        }
      });
    });

    const editTrain = store.state.trains.find((t) => t.id === this.fleetEditingId) || null;
    this._loadFleetForm(editTrain);
  }

  _loadFleetForm(train) {
    const isNew = !train;
    document.getElementById('fleet-form-title').textContent = isNew
      ? '➕ Neuen Zug anlegen'
      : `🚂 ${train.name} bearbeiten`;
    document.getElementById('fleet-id').value = train?.id || '';
    document.getElementById('fleet-name').value = train?.name || '';
    document.getElementById('fleet-type').value = train?.type || 'coal_steam';
    document.getElementById('fleet-color').value = train?.color || '#D84B55';
    document.getElementById('fleet-prefix').value =
      train?.entityPrefix || `lok_${store.state.trains.length + 1}`;
    document.getElementById('fleet-esphome-url').value = train?.esphomeUrl || '';

    document.getElementById('feat-steam').checked = train ? Boolean(train.features.steam) : true;
    document.getElementById('feat-light').checked = train ? Boolean(train.features.light) : true;
    document.getElementById('feat-sound').checked = train ? Boolean(train.features.sound) : true;
    document.getElementById('feat-battery').checked = train ? Boolean(train.features.battery) : true;

    this._renderFleetPhysicsBox(train);
    this._populateFleetStartTiles(train?.runtimeState?.position?.tileId || null);
    document.getElementById('btn-fleet-delete').classList.toggle('hidden', isNew);
  }

  _renderFleetPhysicsBox(train) {
    const model = train?.physicsModel || createDefaultPhysicsModel(28);
    const calState = train ? physicsTracker.getCalibrationState(train.id) : null;

    document.getElementById('fleet-autolearn').checked = model.autoLearn !== false;

    const badge = document.getElementById('fleet-model-badge');
    if (calState) {
      badge.className = 'badge badge-yellow';
      badge.textContent = `🎯 Kalibriert (${calState.progressPct}%)`;
    } else if (model.calibrated) {
      badge.className = 'badge badge-green';
      badge.textContent = `✅ Kalibriert · ${model.confidencePct}%`;
    } else if (model.sampleCount > 0) {
      badge.className = 'badge badge-blue';
      badge.textContent = `🧠 Lernt (${model.sampleCount} Segm.)`;
    } else {
      badge.className = 'badge badge-yellow';
      badge.textContent = '✨ Bereit (Auto-Lernen)';
    }

    const progWrap = document.getElementById('fleet-cal-progress-wrap');
    progWrap.classList.toggle('hidden', !calState);
    if (calState) {
      document.getElementById('fleet-cal-status').textContent = calState.statusText;
      document.getElementById('fleet-cal-bar').style.width = `${calState.progressPct}%`;
    }

    const v50 = predictSteadySpeedCmPerSec(model, { throttlePct: 50, voltage: 3.9, grade: 0, isCurve: false });
    document.getElementById('phys-vmax').textContent = `${model.vMaxCmPerSec} / ${v50.toFixed(1)} cm/s`;
    document.getElementById('phys-deadzone').textContent = `${model.minThrottlePct} %`;
    document.getElementById('phys-curve').textContent = `-${Math.round((model.curveLoss || 0) * 100)} %`;
    document.getElementById('phys-grade').textContent = `↑${model.uphillLoss} / ↓${model.downhillGain}`;
    document.getElementById('phys-accel').textContent = `${model.accelCmPerSec2} cm/s²`;
    document.getElementById('phys-accuracy').textContent =
      model.sampleCount > 0 && model.meanErrorPct !== null
        ? `${model.sampleCount} Mess. (±${model.meanErrorPct}%)`
        : 'Noch keine Daten';

    const calBtn = document.getElementById('btn-fleet-calibrate');
    const resetBtn = document.getElementById('btn-fleet-reset-model');
    calBtn.disabled = !train;
    resetBtn.disabled = !train;
    if (calState) {
      calBtn.textContent = '⏹ Kalibrierung abbrechen';
      calBtn.className = 'comic-btn btn-sm btn-danger';
    } else {
      calBtn.textContent = '🎯 Kalibrationsfahrt starten';
      calBtn.className = 'comic-btn btn-sm btn-yellow';
    }
  }

  // ==========================================================================
  // MODUL F: SETTINGS MODAL & JSON EXPORT / IMPORT
  // ==========================================================================
  _refreshHubSettingsUI() {
    const selectedMode =
      document.querySelector('input[name="hw-mode"]:checked')?.value || store.state.settings.mode;
    const hubFields = document.getElementById('hub-settings-fields');
    if (hubFields) hubFields.classList.toggle('hidden', selectedMode !== 'hub');
    const readout = document.getElementById('hub-rail-readout');
    const resetBtn = document.getElementById('btn-hub-reset-rail');
    const wakeBtn = document.getElementById('btn-hub-wake-rail');
    const offBtn = document.getElementById('btn-hub-off-rail');
    const hs = store.hubStatus;
    if (readout) {
      if (hs.railFault) {
        readout.textContent = `\u26a0\ufe0f KURZSCHLUSS erkannt! 5V abgeschaltet (${hs.railVoltageV.toFixed(2)}V)`;
      } else if (hs.connected) {
        const railStateTxt = hs.railEnabled
          ? (hs.railCurrentMa >= 45 ? '5V AKTIV (L\u00e4dt)' : '5V BEREIT')
          : '0V Sicher (NFC-Standby)';
        readout.textContent = `\u2705 Verbunden \u00b7 ${railStateTxt} \u00b7 ${hs.railVoltageV.toFixed(2)}V \u00b7 ${Math.round(hs.railCurrentMa)}mA${hs.apMode ? ' (Setup-AP)' : ''}`;
      } else {
        readout.textContent = 'Ladeschiene: nicht verbunden';
      }
    }
    if (resetBtn) {
      resetBtn.classList.toggle('hidden', !hs.railFault);
    }
    if (wakeBtn) {
      wakeBtn.disabled = !hs.connected || Boolean(hs.railFault);
      wakeBtn.classList.toggle('hidden', Boolean(hs.railFault) || Boolean(hs.railEnabled));
    }
    if (offBtn) {
      offBtn.classList.toggle('hidden', Boolean(hs.railFault) || !hs.railEnabled);
    }
    const schedPill = document.getElementById('hub-sched-status');
    if (schedPill) {
      const tStr = hs.hubTime && hs.hubTime !== '--:--' ? hs.hubTime : '--:--';
      const summary = hs.autoSummary || (hs.connected ? 'Bereit' : 'Offline');
      schedPill.textContent = `🕒 ${tStr} · ${summary}`;
      schedPill.className = `sched-status-pill${hs.autoPhase ? ` phase-${hs.autoPhase}` : ''}`;
    }
    const apBanner = document.getElementById('hub-ap-banner');
    if (apBanner) {
      const showAp = store.state.settings.mode === 'hub' && Boolean(hs.apMode);
      apBanner.classList.toggle('hidden', !showAp);
    }
    const wifiModePill = document.getElementById('hub-wifi-mode-pill');
    if (wifiModePill) {
      wifiModePill.textContent = hs.apMode ? 'Setup-AP (192.168.4.1)' : (hs.connected ? (hs.ip || 'Heimnetz') : 'Offline');
    }
    const dispReadout = document.getElementById('hub-display-readout');
    const scrDashBtn = document.getElementById('btn-hub-scr-dash');
    const scrQrBtn = document.getElementById('btn-hub-scr-qr');
    const dispToggleBtn = document.getElementById('btn-hub-display-toggle');
    if (dispReadout) {
      if (!hs.connected) {
        dispReadout.textContent = 'Display: Offline';
      } else if (hs.displaySleeping) {
        dispReadout.textContent = 'Display: 🌙 Ruhezustand (AUS)';
      } else {
        const scrLabel = hs.displayScreen === 'qr' ? 'QR-Code' : (hs.displayScreen === 'setup' ? 'Setup' : 'Dashboard');
        dispReadout.textContent = `Display: ☀️ An (${scrLabel})`;
      }
    }
    if (scrDashBtn) {
      scrDashBtn.disabled = !hs.connected;
      scrDashBtn.className = `comic-btn btn-xs ${!hs.displaySleeping && hs.displayScreen !== 'qr' ? 'btn-secondary' : 'btn-outline'}`;
    }
    if (scrQrBtn) {
      scrQrBtn.disabled = !hs.connected;
      scrQrBtn.className = `comic-btn btn-xs ${!hs.displaySleeping && hs.displayScreen === 'qr' ? 'btn-secondary' : 'btn-outline'}`;
    }
    if (dispToggleBtn) {
      dispToggleBtn.disabled = !hs.connected;
      dispToggleBtn.textContent = hs.displaySleeping ? '☀️ Display An' : '🌙 Display Aus';
    }
    const wakeTrainsBtn = document.getElementById('btn-hub-wake-trains');
    if (wakeTrainsBtn) {
      wakeTrainsBtn.disabled = !hs.connected;
    }
    const pairBtn = document.getElementById('btn-pair-train');
    const pairBanner = document.getElementById('hub-pair-banner');
    const pairBannerTxt = document.getElementById('hub-pair-banner-text');
    const pState = hs.pairing || {};
    if (pairBtn) {
      pairBtn.disabled = store.state.settings.mode !== 'hub' || !hs.connected;
    }
    if (pairBanner) {
      pairBanner.classList.toggle('hidden', !pState.active);
      if (pState.active && pairBannerTxt) {
        pairBannerTxt.textContent = `🔗 Kopplungsmodus aktiv – neuen Zug jetzt auf das Ladegleis stellen! (${pState.remainingSec || 0}s)`;
      }
    }
  }

  _bindPairingUI() {
    document.getElementById('btn-pair-train')?.addEventListener('click', async () => {
      if (store.state.settings.mode !== 'hub' || !store.hubStatus.connected) {
        showToast('Bitte zuerst mit dem Ladegleis-Hub verbinden.', 'warn');
        return;
      }
      await hardware.startTrainPairing();
      this._refreshHubSettingsUI();
    });

    document.getElementById('btn-pair-cancel')?.addEventListener('click', async () => {
      await hardware.stopTrainPairing();
      this._refreshHubSettingsUI();
    });
  }

  _bindPwaInstall() {
    const installBtn = document.getElementById('btn-install-pwa');
    const modal = document.getElementById('pwa-install-modal');
    const closeBtn = document.getElementById('btn-close-pwa-modal');
    const nativeBtn = document.getElementById('btn-pwa-native-install');
    if (!installBtn || !modal) return;

    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    if (isStandalone) {
      installBtn.classList.add('hidden');
      return;
    }
    installBtn.classList.remove('hidden');

    let deferredPrompt = null;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      if (nativeBtn) nativeBtn.classList.remove('hidden');
    });

    nativeBtn?.addEventListener('click', async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
      nativeBtn.classList.add('hidden');
      modal.classList.add('hidden');
    });

    const ua = navigator.userAgent || '';
    const isIos = /iPad|iPhone|iPod/.test(ua);
    const isAndroid = /Android/.test(ua);
    document.getElementById('pwa-guide-ios')?.classList.toggle('hidden', isAndroid);
    document.getElementById('pwa-guide-android')?.classList.toggle('hidden', isIos);

    installBtn.addEventListener('click', () => modal.classList.remove('hidden'));
    closeBtn?.addEventListener('click', () => modal.classList.add('hidden'));
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    });
  }

  _bindHubWifiOnboarding() {
    const runWifiScan = async () => {
      const btn = document.getElementById('btn-hub-wifi-scan');
      const sel = document.getElementById('set-hub-wifi-scan-select');
      const status = document.getElementById('hub-wifi-status');
      if (btn) btn.disabled = true;
      if (status) status.textContent = 'Suche WLAN-Netzwerke in der Nähe…';
      try {
        const nets = await hardware.scanHubWifi();
        if (sel) {
          sel.innerHTML =
            '<option value="">Gefundenes WLAN wählen…</option>' +
            nets
              .map((n) => {
                const lock = n.secure ? ' (gesichert)' : ' (offen)';
                const safeSsid = this._escape(n.ssid);
                return `<option value="${safeSsid}">${safeSsid} (${n.rssi} dBm)${lock}</option>`;
              })
              .join('');
        }
        if (status) {
          status.textContent =
            nets.length > 0
              ? `${nets.length} WLAN(s) gefunden – wähle eines aus oder gib den Namen ein.`
              : 'Keine Netzwerke gefunden. Bitte WLAN-Namen manuell eingeben.';
        }
      } catch (err) {
        if (status) status.textContent = `WLAN-Scan nicht verfügbar (${err.message}). Name kann direkt eingegeben werden.`;
      } finally {
        if (btn) btn.disabled = false;
      }
    };

    document.getElementById('btn-banner-open-wifi')?.addEventListener('click', () => {
      document.getElementById('btn-settings')?.click();
      const hubRadio = document.querySelector('input[name="hw-mode"][value="hub"]');
      if (hubRadio) {
        hubRadio.checked = true;
        this._refreshHubSettingsUI();
      }
      const card = document.getElementById('hub-wifi-card');
      if (card) {
        if (card.tagName === 'DETAILS') card.open = true;
        setTimeout(() => card.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
      }
      runWifiScan();
    });

    document.getElementById('btn-hub-wifi-scan')?.addEventListener('click', runWifiScan);

    document.getElementById('set-hub-wifi-scan-select')?.addEventListener('change', (e) => {
      const ssidInput = document.getElementById('set-hub-wifi-ssid');
      if (ssidInput && e.target.value) {
        ssidInput.value = e.target.value;
        document.getElementById('set-hub-wifi-pass')?.focus();
      }
    });

    document.getElementById('btn-hub-wifi-toggle-pw')?.addEventListener('click', (e) => {
      const pw = document.getElementById('set-hub-wifi-pass');
      if (!pw) return;
      const show = pw.type === 'password';
      pw.type = show ? 'text' : 'password';
      e.currentTarget.textContent = show ? 'Verbergen' : 'Zeigen';
    });

    document.getElementById('btn-hub-wifi-save')?.addEventListener('click', async () => {
      const ssid = (document.getElementById('set-hub-wifi-ssid')?.value || '').trim();
      const pass = document.getElementById('set-hub-wifi-pass')?.value || '';
      const status = document.getElementById('hub-wifi-status');
      const saveBtn = document.getElementById('btn-hub-wifi-save');
      if (!ssid) {
        if (status) status.textContent = 'Bitte zuerst einen WLAN-Namen (SSID) eingeben.';
        return;
      }
      if (saveBtn) saveBtn.disabled = true;
      if (status) status.textContent = `Speichere „${ssid}“ und starte Hub neu…`;
      try {
        await hardware.saveHubWifi(ssid, pass);
        const msg = `WLAN gespeichert – Hub startet neu und verbindet sich mit „${ssid}“. Danach im Heimnetz erreichbar unter http://eisenbahn.local`;
        if (status) status.textContent = msg;
        showToast(msg, 'ok');
      } catch (err) {
        if (status) status.textContent = `Fehler beim Speichern: ${err.message}`;
        if (saveBtn) saveBtn.disabled = false;
      }
    });
  }

  _bindHubOfflineOverlay() {
    this._hubOfflineShowTimer = null;
    document.getElementById('btn-hub-offline-retry')?.addEventListener('click', () => {
      const statusEl = document.getElementById('hub-offline-status');
      if (statusEl) statusEl.textContent = 'Verbindung wird erneut aufgebaut…';
      hardware.reconnectHubNow();
    });
    document.getElementById('btn-hub-offline-sim')?.addEventListener('click', () => {
      store.state.settings.mode = 'simulation';
      store.saveNow();
      hardware.connect();
      this._updateTopbar();
      this.renderControlPanel();
      this._refreshHubSettingsUI();
    });
    document.getElementById('btn-hub-offline-settings')?.addEventListener('click', () => {
      document.getElementById('btn-settings')?.click();
    });
  }

  _updateHubOfflineOverlay() {
    const overlay = document.getElementById('hub-offline-overlay');
    if (!overlay) return;

    const isHubMode = store.state.settings.mode === 'hub';
    const connected = Boolean(store.hubStatus.connected);

    if (!isHubMode || connected || hardware._hubWifiRebooting) {
      if (this._hubOfflineShowTimer) {
        clearTimeout(this._hubOfflineShowTimer);
        this._hubOfflineShowTimer = null;
      }
      if (!isHubMode || connected) {
        hardware._hubWifiRebooting = false;
      }
      overlay.classList.add('hidden');
      return;
    }

    const urlEl = document.getElementById('hub-offline-url');
    const statusEl = document.getElementById('hub-offline-status');
    const targetUrl = (
      store.state.settings.hubUrl ||
      hardware.hubBaseUrl ||
      (window.location.protocol !== 'file:' ? window.location.origin : 'http://eisenbahn.local')
    ).replace(/\/+$/, '');
    if (urlEl) urlEl.textContent = targetUrl;

    const attempts = Number(store.hubStatus.reconnectAttempts || hardware._hubReconnectAttempts || 0);
    if (statusEl) {
      statusEl.textContent =
        attempts > 0
          ? `Automatischer Verbindungsversuch #${attempts} fehlgeschlagen – versuche es weiter…`
          : 'Verbindungsversuch läuft automatisch…';
    }

    if (!overlay.classList.contains('hidden')) return;

    const graceMs = hardware._hubEverConnected ? 1500 : 2500;
    if (!this._hubOfflineShowTimer) {
      this._hubOfflineShowTimer = setTimeout(() => {
        this._hubOfflineShowTimer = null;
        if (store.state.settings.mode === 'hub' && !store.hubStatus.connected) {
          overlay.classList.remove('hidden');
        }
      }, graceMs);
    }
  }

  _bindSettingsModal() {
    const modal = document.getElementById('settings-modal');
    const openModal = () => {
      const s = store.state.settings;
      document.querySelectorAll('input[name="hw-mode"]').forEach((r) => {
        r.checked = r.value === s.mode;
      });
      const hubUrlEl = document.getElementById('set-hub-url');
      if (hubUrlEl) hubUrlEl.value = s.hubUrl || '';
      document.getElementById('set-auto-charge').checked = s.autoChargeEnabled !== false;
      document.getElementById('set-low-battery-pct').value = s.lowBatteryPct ?? 20;
      document.getElementById('set-charge-resume-pct').value = s.chargeResumePct ?? 95;
      document.getElementById('set-auto-cruise-speed').value = s.autoCruiseSpeed ?? 55;
      const sc = s.schedule || {};
      const wins = Array.isArray(sc.windows) ? sc.windows : [];
      const w1 = wins[0] || { enabled: true, start: '08:00', end: '09:00', days: [1, 2, 3, 4, 5, 6, 0] };
      const w2 = wins[1] || { enabled: false, start: '16:00', end: '17:00', days: [1, 2, 3, 4, 5, 6, 0] };
      document.getElementById('set-sched-enabled').checked = Boolean(sc.enabled);
      document.getElementById('set-sched-w1-en').checked = Boolean(w1.enabled);
      document.getElementById('set-sched-w1-start').value = w1.start || '08:00';
      document.getElementById('set-sched-w1-end').value = w1.end || '09:00';
      document.getElementById('set-sched-w2-en').checked = Boolean(w2.enabled);
      document.getElementById('set-sched-w2-start').value = w2.start || '16:00';
      document.getElementById('set-sched-w2-end').value = w2.end || '17:00';
      document.getElementById('set-sched-precharge').value = sc.preChargeMinutes ?? 45;
      document.getElementById('set-sched-spacing').value = sc.minSpacingBlocks ?? 1;
      document.getElementById('set-sched-autoswitches').checked = sc.autoSwitches !== false;
      const slp = s.sleep || {};
      document.getElementById('set-hub-disp-sleep-min').value = slp.hubDisplaySleepMin ?? 5;
      document.getElementById('set-hub-sleep-poweroff').checked = slp.hubSleepOnPowerOff !== false;
      document.getElementById('set-train-sleep-enabled').checked = slp.trainSleepEnabled !== false;
      document.getElementById('set-train-idle-min').value = slp.trainIdleMinutes ?? 5;
      document.getElementById('set-train-wake-sec').value = slp.trainWakeIntervalSec ?? 30;
      document.getElementById('set-train-sleep-poweroff').checked = slp.trainSleepOnPowerOff !== false;
      const daySet = new Set(Array.isArray(w1.days) ? w1.days.map(Number) : [1, 2, 3, 4, 5, 6, 0]);
      document.querySelectorAll('#sched-days-row input[data-day]').forEach((cb) => {
        cb.checked = daySet.has(Number(cb.dataset.day));
      });
      this._refreshHubSettingsUI();
      modal.classList.remove('hidden');
    };

    document.querySelectorAll('input[name="hw-mode"]').forEach((r) => {
      r.addEventListener('change', () => this._refreshHubSettingsUI());
    });

    document.getElementById('btn-hub-reset-rail')?.addEventListener('click', async () => {
      await hardware.resetRailFault();
      this._refreshHubSettingsUI();
    });

    document.getElementById('btn-hub-wake-rail')?.addEventListener('click', async () => {
      await hardware.wakeChargingRail();
      this._refreshHubSettingsUI();
    });

    document.getElementById('btn-hub-off-rail')?.addEventListener('click', async () => {
      await hardware.disableChargingRail();
      this._refreshHubSettingsUI();
    });

    document.getElementById('btn-hub-scr-dash')?.addEventListener('click', async () => {
      await hardware.setHubDisplay({ screen: 'dashboard', sleep: false });
      this._refreshHubSettingsUI();
    });

    document.getElementById('btn-hub-scr-qr')?.addEventListener('click', async () => {
      await hardware.setHubDisplay({ screen: 'qr', sleep: false });
      this._refreshHubSettingsUI();
    });

    document.getElementById('btn-hub-display-toggle')?.addEventListener('click', async () => {
      await hardware.setHubDisplay({ sleep: !store.hubStatus.displaySleeping });
      this._refreshHubSettingsUI();
    });

    document.getElementById('btn-hub-wake-trains')?.addEventListener('click', async () => {
      await hardware.wakeHubTrains();
      this._refreshHubSettingsUI();
    });

    document.getElementById('btn-hub-ota-upload')?.addEventListener('click', async () => {
      const fileInput = document.getElementById('input-hub-ota-file');
      const target = document.getElementById('set-hub-ota-target')?.value || 'firmware';
      const pass = (document.getElementById('set-hub-ota-pass')?.value || '').trim();
      const statusEl = document.getElementById('hub-ota-status');
      const btn = document.getElementById('btn-hub-ota-upload');
      const file = fileInput?.files?.[0];
      if (!file) {
        if (statusEl) statusEl.textContent = 'Bitte zuerst eine .bin-Datei auswählen.';
        return;
      }
      if (!pass) {
        if (statusEl) statusEl.textContent = 'Bitte OTA-Passwort eingeben.';
        return;
      }
      if (btn) btn.disabled = true;
      if (statusEl) statusEl.textContent = '⬆️ Upload gestartet (0%)…';
      try {
        await hardware.uploadHubOta(file, target, pass, (pct) => {
          if (statusEl) statusEl.textContent = `⬆️ Flashe ${target === 'fs' ? 'Web-UI' : 'Firmware'}… ${pct}%`;
        });
        if (statusEl) statusEl.textContent = '✅ Erfolgreich! Hub startet neu…';
        showToast('✅ Hub OTA erfolgreich! Gerät startet neu…', 'ok');
      } catch (err) {
        if (statusEl) statusEl.textContent = `❌ Fehler: ${err.message}`;
        showToast(`OTA fehlgeschlagen: ${err.message}`, 'danger');
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    const closeModal = () => modal.classList.add('hidden');

    document.getElementById('btn-settings').addEventListener('click', openModal);
    document.getElementById('btn-close-settings').addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });

    document.getElementById('btn-save-settings').addEventListener('click', () => {
      const rawMode = document.querySelector('input[name="hw-mode"]:checked')?.value;
      const selectedMode = rawMode === 'hub' ? 'hub' : 'simulation';
      store.state.settings.mode = selectedMode;
      const hubUrlEl = document.getElementById('set-hub-url');
      if (hubUrlEl) store.state.settings.hubUrl = hubUrlEl.value.trim();
      store.state.settings.autoChargeEnabled = document.getElementById('set-auto-charge').checked;
      store.state.settings.lowBatteryPct = Math.max(
        5,
        Math.min(50, Number(document.getElementById('set-low-battery-pct').value) || 20)
      );
      store.state.settings.chargeResumePct = Math.max(
        60,
        Math.min(100, Number(document.getElementById('set-charge-resume-pct').value) || 95)
      );
      store.state.settings.autoCruiseSpeed = Math.max(
        25,
        Math.min(95, Number(document.getElementById('set-auto-cruise-speed').value) || 55)
      );

      const selectedDays = Array.from(document.querySelectorAll('#sched-days-row input[data-day]'))
        .filter((cb) => cb.checked)
        .map((cb) => Number(cb.dataset.day));
      store.state.settings.schedule = {
        enabled: document.getElementById('set-sched-enabled').checked,
        preChargeMinutes: Math.max(0, Math.min(180, Number(document.getElementById('set-sched-precharge').value) || 0)),
        minSpacingBlocks: Math.max(1, Math.min(4, Number(document.getElementById('set-sched-spacing').value) || 1)),
        autoSwitches: document.getElementById('set-sched-autoswitches').checked,
        autoChargeEnabled: store.state.settings.autoChargeEnabled,
        lowBatteryPct: store.state.settings.lowBatteryPct,
        chargeResumePct: store.state.settings.chargeResumePct,
        cruiseSpeed: store.state.settings.autoCruiseSpeed,
        windows: [
          {
            enabled: document.getElementById('set-sched-w1-en').checked,
            start: document.getElementById('set-sched-w1-start').value || '08:00',
            end: document.getElementById('set-sched-w1-end').value || '09:00',
            days: selectedDays,
          },
          {
            enabled: document.getElementById('set-sched-w2-en').checked,
            start: document.getElementById('set-sched-w2-start').value || '16:00',
            end: document.getElementById('set-sched-w2-end').value || '17:00',
            days: selectedDays,
          },
        ],
      };

      store.state.settings.sleep = {
        hubDisplaySleepMin: Math.max(0, Math.min(60, Number(document.getElementById('set-hub-disp-sleep-min').value) || 0)),
        hubSleepOnPowerOff: document.getElementById('set-hub-sleep-poweroff').checked,
        trainSleepEnabled: document.getElementById('set-train-sleep-enabled').checked,
        trainIdleMinutes: Math.max(1, Math.min(60, Number(document.getElementById('set-train-idle-min').value) || 5)),
        trainWakeIntervalSec: Math.max(10, Math.min(600, Number(document.getElementById('set-train-wake-sec').value) || 30)),
        trainSleepOnPowerOff: document.getElementById('set-train-sleep-poweroff').checked,
      };

      store.saveNow();
      if (selectedMode === 'hub') {
        hardware.sendHubSchedule(store.state.settings.schedule);
        hardware.sendHubSleepConfig(store.state.settings.sleep);
      }
      hardware.connect();
      this._updateTopbar();
      this.renderControlPanel();
      closeModal();
      showToast('⚙️ Einstellungen gespeichert!', 'ok');
    });

    // Factory Reset
    document.getElementById('btn-factory-reset').addEventListener('click', () => {
      if (!confirm('Alle Daten auf Werkseinstellungen (Demo-Anlage) zurücksetzen?')) return;
      store.factoryReset();
      hardware.connect();
      this.fleetEditingId = store.state.trains[0]?.id || null;
      this.renderAll();
      closeModal();
      showToast('♻️ Demo-Anlage wiederhergestellt!', 'ok');
    });
  }

  _escape(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__railwayApp = new RailwayApp();
});
