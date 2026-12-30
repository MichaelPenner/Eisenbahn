/**
 * Modul C: Intuitive Snap-to-Grid Track & Scenery Editor
 * - Smart Auto-Alignment to adjacent open track ports (manual override via R / Mouse Wheel)
 * - Live Shadow / Ghost Preview + glowing snap rings + directional open-port build arrows
 * - Click-and-Drag continuous painting (place mode) & Drag-to-Move (select mode)
 * - Right-click quick delete, Delete/Backspace shortcut, Undo & Redo stacks
 * - Sorted Track (5 groups) & Scenery (5 groups) palettes + live Theme selector
 */

import { store } from './state.js?v=2.29';
import {
  TILE_CATALOG,
  TILE_SIZE,
  PORT_NAMES,
  PORT_DELTA,
  oppositePort,
  getTileWorldPorts,
  getNeighborTile,
  isGateTile,
  validateTrack,
  getDefaultPlacement,
} from './track-graph.js?v=2.29';
import { SCENERY_CATALOG, renderFullSceneryPreviewSVG } from './scenery.js?v=2.29';
import { TrackRenderer, renderTrackPieceMarkup } from './renderer.js?v=2.29';

export class TrackEditorController {
  constructor(svgEl, toastFn) {
    this.svgEl = svgEl;
    this.toast = toastFn;
    this.tool = 'select'; // Safe default: 'select' prevents accidental edits when clicking parts
    this.placeKind = 'track'; // 'track' | 'scenery'
    this.selectedTrackType = 'straight';
    this.selectedSceneryType = 'green_hill';
    this.placementRotation = 0;
    this.selectedTileId = null;
    this.selectedSceneryId = null;
    this._lastPlacedTileId = null;

    this._undoStack = [];
    this._redoStack = [];

    // Live hover ghost & drag interaction state
    this._hoverCell = { x: null, y: null };
    this._manualHoverRot = null; // Reset when cursor moves to a new cell
    this._isPainting = false;
    this._paintedCells = new Set();
    this._draggingItem = null; // { kind: 'tile'|'scenery', id, startX, startY, moved }

    this.renderer = new TrackRenderer(svgEl, {
      mode: 'editor',
      onCellClick: (x, y, existingTile, existingScenery) =>
        this._handleCellClick(x, y, existingTile, existingScenery),
    });

    this._cacheDom();
    this._buildPalettes();
    this._bindEvents();
  }

  _cacheDom() {
    this.trackPaletteWrap = document.getElementById('track-palette-wrap');
    this.sceneryPaletteWrap = document.getElementById('scenery-palette-wrap');
    this.trackPaletteEl = document.getElementById('track-palette-grid');
    this.sceneryPaletteEl = document.getElementById('scenery-palette-grid');
    this.catTabs = document.querySelectorAll('#editor-category-tabs .seg-btn');
    this.toolBtns = document.querySelectorAll('.tool-btn');
    this.rotDegEl = document.getElementById('editor-rot-deg');
    this.valBarEl = document.getElementById('editor-validation-bar');
    this.valIconEl = document.getElementById('editor-validation-icon');
    this.valTextEl = document.getElementById('editor-validation-text');

    this.mapSelectEl = document.getElementById('editor-map-select');
    this.themeSelectEl = document.getElementById('editor-theme-select');
    this.btnSaveMap = document.getElementById('btn-editor-save-map');
    this.btnDeleteMap = document.getElementById('btn-editor-delete-map');
    this.btnExportMap = document.getElementById('btn-editor-export-map');
    this.inputImportMap = document.getElementById('input-editor-import-map');
    this.gridDimsEl = document.getElementById('editor-grid-dims');

    // Track Inspector
    this.inspEmpty = document.getElementById('inspector-empty');
    this.inspForm = document.getElementById('inspector-form');
    this.inspTypeBadge = document.getElementById('insp-type-badge');
    this.inspCoords = document.getElementById('insp-coords');
    this.inspLabel = document.getElementById('insp-label');
    this.inspLength = document.getElementById('insp-length');
    this.inspElevation = document.getElementById('insp-elevation');
    this.inspRfid = document.getElementById('insp-rfid');
    this.inspBranchField = document.getElementById('insp-branch-field');
    this.inspBranch = document.getElementById('insp-branch');
    this.inspCrossingField = document.getElementById('insp-crossing-field');
    this.inspCrossingAuto = document.getElementById('insp-crossing-auto');
    this.inspCrossingState = document.getElementById('insp-crossing-state');
    this.inspHwFields = document.getElementById('insp-hw-fields');
    this.inspHwUrlLabel = document.getElementById('insp-hw-url-label');
    this.inspEsphomeUrl = document.getElementById('insp-esphome-url');
    this.inspConnections = document.getElementById('insp-connections');

    // Scenery Inspector
    this.inspScForm = document.getElementById('inspector-scenery-form');
    this.inspScBadge = document.getElementById('insp-sc-badge');
    this.inspScCoords = document.getElementById('insp-sc-coords');
    this.inspScLabel = document.getElementById('insp-sc-label');
    this.inspScType = document.getElementById('insp-sc-type');
    this.inspScRotation = document.getElementById('insp-sc-rotation');
    this.inspScScale = document.getElementById('insp-sc-scale');
    this.inspScScaleVal = document.getElementById('insp-sc-scale-val');
    this.inspScOx = document.getElementById('insp-sc-ox');
    this.inspScOxVal = document.getElementById('insp-sc-ox-val');
    this.inspScOy = document.getElementById('insp-sc-oy');
    this.inspScOyVal = document.getElementById('insp-sc-oy-val');
  }

  _buildPalettes() {
    // 5 Sorted Track Subgroups
    const trackGroups = [
      { id: 'basic', title: 'Basis-Gleise' },
      { id: 'switches', title: 'Weichen (45°)' },
      { id: 'smart', title: 'Smart & Funktion' },
      { id: 'elevated', title: 'Steigungen & Brücken' },
      { id: 'themed', title: 'Themen-Gleise' },
    ];
    const renderTrackItem = ([type, def]) => {
      const previewTile = { type, rotation: 0, state: { branch: 'straight', open: false } };
      const dimTxt = def.realDimLabel || `${def.defaultLengthCm} cm`;
      return `
        <button type="button" class="palette-item ${type === this.selectedTrackType ? 'active' : ''}" data-kind="track" data-type="${type}">
          <svg viewBox="0 0 100 100">${renderTrackPieceMarkup(previewTile, { isPreview: true })}</svg>
          <span>${def.name}</span>
          <small class="palette-dim">${dimTxt}</small>
        </button>
      `;
    };
    const trackEntries = Object.entries(TILE_CATALOG);
    const trackHtml = trackGroups
      .map((g) => {
        const items = trackEntries.filter(([, def]) => (def.category || 'themed') === g.id);
        if (!items.length) return '';
        return `
          <div class="palette-subgroup-title">${g.title}</div>
          <div class="palette-grid">${items.map(renderTrackItem).join('')}</div>
        `;
      })
      .join('');
    if (this.trackPaletteWrap) {
      this.trackPaletteWrap.innerHTML = trackHtml;
    }

    // 5 Sorted Scenery Subgroups
    const scGroups = [
      { id: 'nature', title: 'Natur & Berge' },
      { id: 'pirate', title: 'Piraten-Insel' },
      { id: 'knight', title: 'Ritter & Burg' },
      { id: 'christmas', title: 'Weihnachten & Wohnzimmer' },
      { id: 'park', title: 'Park, Mine & Gebäude' },
    ];
    const scEntries = Object.entries(SCENERY_CATALOG);
    const scHtml = scGroups
      .map((g) => {
        const items = scEntries.filter(([, def]) => (def.category || 'park') === g.id);
        if (!items.length) return '';
        const itemsHtml = items
          .map(
            ([type, def]) => `
            <button type="button" class="palette-item ${type === this.selectedSceneryType ? 'active' : ''}" data-kind="scenery" data-type="${type}">
              <svg viewBox="-20 -45 140 145">${renderFullSceneryPreviewSVG(type, 0)}</svg>
              <span>${def.name}</span>
            </button>`
          )
          .join('');
        return `
          <div class="palette-subgroup-title">${g.title}</div>
          <div class="palette-grid palette-scenery">${itemsHtml}</div>
        `;
      })
      .join('');
    if (this.sceneryPaletteWrap) {
      this.sceneryPaletteWrap.innerHTML = scHtml;
    }

    // Populate Scenery Type selector in Scenery Inspector
    if (this.inspScType) {
      this.inspScType.innerHTML = scEntries
        .map(([type, def]) => `<option value="${type}">${def.name}</option>`)
        .join('');
    }

    const bindPaletteClick = (container) => {
      if (!container) return;
      container.querySelectorAll('.palette-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.placeKind = btn.dataset.kind;
          if (this.placeKind === 'track') {
            this.selectedTrackType = btn.dataset.type;
          } else {
            this.selectedSceneryType = btn.dataset.type;
          }
          this._manualHoverRot = null;
          this._setCategoryTab(this.placeKind);
          this._setTool('place');
          container.querySelectorAll('.palette-item').forEach((el) => el.classList.remove('active'));
          btn.classList.add('active');
          this._updateGhost();
        });
      });
    };
    bindPaletteClick(this.trackPaletteWrap);
    bindPaletteClick(this.sceneryPaletteWrap);
  }

  _setCategoryTab(cat) {
    this.placeKind = cat === 'scenery' ? 'scenery' : 'track';
    this.catTabs.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cat === this.placeKind);
    });
    if (this.trackPaletteWrap && this.sceneryPaletteWrap) {
      this.trackPaletteWrap.classList.toggle('hidden', this.placeKind !== 'track');
      this.sceneryPaletteWrap.classList.toggle('hidden', this.placeKind !== 'scenery');
    }
    this._updateGhost();
  }

  _clientToGridCell(clientX, clientY) {
    if (!this.svgEl) return null;
    const ctm = this.svgEl.getScreenCTM();
    if (!ctm) return null;
    const pt = this.svgEl.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const local = pt.matrixTransform(ctm.inverse());
    const gx = Math.floor(local.x / TILE_SIZE);
    const gy = Math.floor(local.y / TILE_SIZE);
    const gw = store.state.track.gridWidth || 10;
    const gh = store.state.track.gridHeight || 7;
    if (gx < 0 || gy < 0 || gx >= gw || gy >= gh) return null;
    return { x: gx, y: gy };
  }

  /**
   * Scores every valid rotation for `trackType` at `(x, y)` against adjacent open ports.
   * Returns { rotation, snappedPorts }.
   */
  _computeAutoRotation(x, y, trackType) {
    const def = TILE_CATALOG[trackType];
    if (!def) return { rotation: this.placementRotation, snappedPorts: [] };

    const tiles = store.state.track.tiles;
    const gw = store.state.track.gridWidth || 10;
    const gh = store.state.track.gridHeight || 7;
    const step = trackType === 'crossing_90' ? 90 : 45;

    let bestScore = -1e9;
    let bestRot = this.placementRotation;
    let bestSnaps = [];

    for (let rot = 0; rot < 360; rot += step) {
      const dummy = { type: trackType, rotation: rot };
      const ports = getTileWorldPorts(dummy);
      let score = 0;
      const snaps = [];

      for (const p of ports) {
        const d = PORT_DELTA[p];
        if (!d) continue;
        const nx = x + d.dx;
        const ny = y + d.dy;
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) {
          score -= 35;
          continue;
        }
        const nb = tiles.find((t) => t.x === nx && t.y === ny);
        if (!nb) continue;
        const needed = oppositePort(p);
        const nbPorts = getTileWorldPorts(nb);
        if (nbPorts.includes(needed)) {
          score += 100;
          snaps.push(p);
          if (nb.id === this._lastPlacedTileId) score += 25;
        } else {
          score -= 20;
        }
      }

      // Gentle tie-breaker toward current placement rotation
      if (rot === this.placementRotation) score += 2;

      if (score > bestScore) {
        bestScore = score;
        bestRot = rot;
        bestSnaps = snaps;
      }
    }

    return {
      rotation: bestSnaps.length > 0 ? bestRot : this.placementRotation,
      snappedPorts: bestSnaps,
    };
  }

  _getSnappedPortsFor(x, y, trackType, rot) {
    const tiles = store.state.track.tiles;
    const dummy = { type: trackType, rotation: rot };
    const snaps = [];
    for (const p of getTileWorldPorts(dummy)) {
      const d = PORT_DELTA[p];
      if (!d) continue;
      const nb = tiles.find((t) => t.x === x + d.dx && t.y === y + d.dy);
      if (nb && getTileWorldPorts(nb).includes(oppositePort(p))) {
        snaps.push(p);
      }
    }
    return snaps;
  }

  _updateGhost() {
    const tiles = store.state.track.tiles;
    if (this.tool === 'select' && this._draggingItem && this._hoverCell.x !== null) {
      const { kind, id } = this._draggingItem;
      const list = kind === 'tile' ? tiles : store.state.track.scenery || [];
      const item = list.find((i) => i.id === id);
      if (item) {
        const occupied =
          tiles.some((t) => t.x === this._hoverCell.x && t.y === this._hoverCell.y && t.id !== id) ||
          (kind === 'scenery' &&
            (store.state.track.scenery || []).some(
              (s) => s.x === this._hoverCell.x && s.y === this._hoverCell.y && s.id !== id
            ));
        this.renderer.renderEditorGhost(
          {
            kind: kind === 'tile' ? 'track' : 'scenery',
            type: item.type,
            x: this._hoverCell.x,
            y: this._hoverCell.y,
            rotation: item.rotation || 0,
            scale: item.scale || 1,
            invalid: occupied,
            snappedPorts: kind === 'tile' ? this._getSnappedPortsFor(this._hoverCell.x, this._hoverCell.y, item.type, item.rotation || 0) : [],
            showOpenArrows: false,
          },
          tiles
        );
        return;
      }
    }

    if (this.tool !== 'place') {
      this.renderer.renderEditorGhost(null, tiles);
      return;
    }

    if (this._hoverCell.x === null || this._hoverCell.y === null) {
      this.renderer.renderEditorGhost(
        {
          kind: this.placeKind,
          x: null,
          y: null,
          showOpenArrows: this.placeKind === 'track',
        },
        tiles
      );
      return;
    }

    const { x, y } = this._hoverCell;
    if (this.placeKind === 'track') {
      let rot = this._manualHoverRot;
      let snapped = [];
      if (rot === null) {
        const auto = this._computeAutoRotation(x, y, this.selectedTrackType);
        rot = auto.rotation;
        snapped = auto.snappedPorts;
      } else {
        snapped = this._getSnappedPortsFor(x, y, this.selectedTrackType, rot);
      }
      this.renderer.renderEditorGhost(
        {
          kind: 'track',
          type: this.selectedTrackType,
          x,
          y,
          rotation: rot,
          snappedPorts: snapped,
          showOpenArrows: true,
        },
        tiles
      );
    } else {
      const blockedByTrack = tiles.some((t) => t.x === x && t.y === y);
      this.renderer.renderEditorGhost(
        {
          kind: 'scenery',
          type: this.selectedSceneryType,
          x,
          y,
          rotation: this.placementRotation,
          scale: 1,
          invalid: blockedByTrack,
          showOpenArrows: false,
        },
        tiles
      );
    }
  }

  _bindEvents() {
    this.catTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        this._setCategoryTab(btn.dataset.cat);
      });
    });

    this.toolBtns.forEach((btn) => {
      btn.addEventListener('click', () => this._setTool(btn.dataset.tool));
    });

    document.getElementById('btn-editor-rotate-preview').addEventListener('click', () => {
      this.placementRotation = (this.placementRotation + 45) % 360;
      if (this._hoverCell.x !== null) this._manualHoverRot = this.placementRotation;
      this.rotDegEl.textContent = `${this.placementRotation}°`;
      this._updatePalettePreviewRotation();
      this._updateGhost();
    });

    document.getElementById('btn-editor-undo')?.addEventListener('click', () => this.undo());
    document.getElementById('btn-editor-redo')?.addEventListener('click', () => this.redo());

    document.getElementById('btn-editor-clear').addEventListener('click', () => {
      if (!confirm('Wirklich alle Gleise und Szenerie-Elemente auf der aktuellen Karte leeren?')) return;
      this._pushUndo();
      store.state.track.tiles = [];
      store.state.track.scenery = [];
      this.selectedTileId = null;
      this.selectedSceneryId = null;
      store.saveNow();
      store.emit('track_changed');
      this.render();
      this.toast('Streckenkarte geleert (Rückgängig verfügbar).', 'warn');
    });

    // Pointer-based Ghost Preview, Drag-to-Paint, Drag-to-Move, Wheel Rotate & Right-Click Delete
    if (this.svgEl) {
      this.svgEl.addEventListener('pointermove', (e) => {
        const cell = this._clientToGridCell(e.clientX, e.clientY);
        const cx = cell ? cell.x : null;
        const cy = cell ? cell.y : null;
        if (cx !== this._hoverCell.x || cy !== this._hoverCell.y) {
          this._hoverCell = { x: cx, y: cy };
          this._manualHoverRot = null;
          if (this._isPainting && this.tool === 'place' && cell) {
            const key = `${cell.x},${cell.y}`;
            if (!this._paintedCells.has(key)) {
              this._paintedCells.add(key);
              this._placeAtCell(cell.x, cell.y, false); // part of existing stroke undo snapshot
            }
          }
          if (this._draggingItem && cell) {
            this._draggingItem.moved =
              cell.x !== this._draggingItem.startX || cell.y !== this._draggingItem.startY;
          }
          this._updateGhost();
        }
      });

      this.svgEl.addEventListener('pointerleave', () => {
        this._hoverCell = { x: null, y: null };
        this._manualHoverRot = null;
        this._isPainting = false;
        this._paintedCells.clear();
        this._updateGhost();
      });

      this.svgEl.addEventListener('pointerdown', (e) => {
        if (e.button === 2) return; // right-click handled in contextmenu
        const cell = this._clientToGridCell(e.clientX, e.clientY);
        if (!cell) return;
        this._hoverCell = cell;

        if (this.tool === 'place') {
          this._pushUndo();
          this._isPainting = true;
          this._paintedCells.clear();
          this._paintedCells.add(`${cell.x},${cell.y}`);
          this._placeAtCell(cell.x, cell.y, false);
          this._updateGhost();
          e.preventDefault();
        } else if (this.tool === 'select') {
          const tile = store.state.track.tiles.find((t) => t.x === cell.x && t.y === cell.y);
          const sc = (store.state.track.scenery || []).find((s) => s.x === cell.x && s.y === cell.y);
          if (tile) {
            this._draggingItem = { kind: 'tile', id: tile.id, startX: cell.x, startY: cell.y, moved: false };
          } else if (sc) {
            this._draggingItem = { kind: 'scenery', id: sc.id, startX: cell.x, startY: cell.y, moved: false };
          }
        }
      });

      window.addEventListener('pointerup', () => {
        if (this._isPainting) {
          this._isPainting = false;
          this._paintedCells.clear();
        }
        if (this._draggingItem) {
          const drag = this._draggingItem;
          this._draggingItem = null;
          if (drag.moved && this._hoverCell.x !== null && this._hoverCell.y !== null) {
            this._moveItemToCell(drag.kind, drag.id, this._hoverCell.x, this._hoverCell.y);
          }
          this._updateGhost();
        }
      });

      this.svgEl.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const cell = this._clientToGridCell(e.clientX, e.clientY);
        if (!cell) return;
        const tile = store.state.track.tiles.find((t) => t.x === cell.x && t.y === cell.y);
        const sc = (store.state.track.scenery || []).find((s) => s.x === cell.x && s.y === cell.y);
        if (tile) {
          this._deleteTileById(tile.id);
          this.toast('🗑️ Gleis gelöscht (Rechtsklick).', 'info');
        } else if (sc) {
          this._deleteSceneryById(sc.id);
          this.toast('🗑️ Deko gelöscht (Rechtsklick).', 'info');
        }
      });

      this.svgEl.addEventListener(
        'wheel',
        (e) => {
          if (this.tool !== 'place') return;
          e.preventDefault();
          const step = e.deltaY > 0 ? 45 : -45;
          const baseRot = this._manualHoverRot !== null ? this._manualHoverRot : this.placementRotation;
          const nextRot = (((baseRot + step) % 360) + 360) % 360;
          this.placementRotation = nextRot;
          this._manualHoverRot = nextRot;
          this.rotDegEl.textContent = `${nextRot}°`;
          this._updatePalettePreviewRotation();
          this._updateGhost();
        },
        { passive: false }
      );
    }

    // Map Preset Selector, Theme Selector, Save Map & Delete Map
    if (this.mapSelectEl) {
      this.mapSelectEl.addEventListener('change', (e) => {
        const mapId = e.target.value;
        if (store.loadMapById(mapId)) {
          this.selectedTileId = null;
          this.selectedSceneryId = null;
          this.render();
          const entry = store.getMapList().find((m) => m.id === mapId);
          this.toast(`🗺️ Karte geladen: ${entry?.rawName || mapId}`, 'ok');
        }
      });
    }

    if (this.themeSelectEl) {
      this.themeSelectEl.addEventListener('change', (e) => {
        store.state.track.theme = e.target.value;
        store.scheduleSave();
        store.emit('track_changed');
        this.render();
        this.toast('🎨 Karten-Design aktualisiert!', 'ok');
      });
    }

    if (this.btnSaveMap) {
      this.btnSaveMap.addEventListener('click', () => {
        const currentEntry = store.getMapList().find((m) => m.id === store.state.activeMapId);
        const suggested = currentEntry && !currentEntry.builtin ? currentEntry.rawName : 'Meine Anlage';
        const name = prompt('Name zum Speichern dieser Streckenkarte:', suggested);
        if (!name || !name.trim()) return;
        const saved = store.saveCurrentMapAs(name.trim());
        this.render();
        this.toast(`💾 Karte „${saved.name}“ gespeichert!`, 'ok');
      });
    }

    if (this.btnDeleteMap) {
      this.btnDeleteMap.addEventListener('click', () => {
        const currentEntry = store.getMapList().find((m) => m.id === store.state.activeMapId);
        if (!currentEntry || currentEntry.builtin) return;
        if (!confirm(`Gespeicherte Karte „${currentEntry.rawName}“ wirklich löschen?`)) return;
        store.deleteSavedMap(currentEntry.id);
        this.render();
        this.toast(`🗑️ Karte „${currentEntry.rawName}“ gelöscht.`, 'warn');
      });
    }

    if (this.btnExportMap) {
      this.btnExportMap.addEventListener('click', () => {
        const { filename, json } = store.exportMapJSON();
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
        this.toast(`⬇️ Karte als „${filename}“ exportiert!`, 'ok');
      });
    }

    if (this.inputImportMap) {
      this.inputImportMap.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const saved = store.importMapJSON(String(reader.result), file.name);
            this.selectedTileId = null;
            this.selectedSceneryId = null;
            this.render();
            this.toast(`⬆️ Karte „${saved.name}“ geladen!`, 'ok');
          } catch (err) {
            this.toast(`Laden fehlgeschlagen: ${err.message}`, 'danger');
          }
        };
        reader.readAsText(file);
        e.target.value = '';
      });
    }

    // Dynamic Grid Resizing (+B / -B / +H / -H)
    const resizeBy = (dw, dh) => {
      const curW = store.state.track.gridWidth;
      const curH = store.state.track.gridHeight;
      const res = store.resizeGrid(curW + dw, curH + dh);
      this.render();
      if (res.clampedByItems && (dw < 0 || dh < 0)) {
        this.toast(`📐 Fläche ist ${res.width}×${res.height} (Bauteile am Rand verhindern weiteres Verkleinern).`, 'warn');
      } else {
        this.toast(`📐 Kartenfläche angepasst: ${res.width} × ${res.height} Felder`, 'info');
      }
    };
    document.getElementById('btn-grid-w-minus')?.addEventListener('click', () => resizeBy(-1, 0));
    document.getElementById('btn-grid-w-plus')?.addEventListener('click', () => resizeBy(1, 0));
    document.getElementById('btn-grid-h-minus')?.addEventListener('click', () => resizeBy(0, -1));
    document.getElementById('btn-grid-h-plus')?.addEventListener('click', () => resizeBy(0, 1));

    // Keyboard shortcuts in Editor
    window.addEventListener('keydown', (e) => {
      const editorActive = document.getElementById('view-editor').classList.contains('active');
      if (!editorActive) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        this.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (key === 'y' || (key === 'z' && e.shiftKey))) {
        e.preventDefault();
        this.redo();
        return;
      }
      if (e.key === 'Escape') {
        this._setTool('select');
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (this.selectedTileId) this._deleteTileById(this.selectedTileId);
        else if (this.selectedSceneryId) this._deleteSceneryById(this.selectedSceneryId);
        return;
      }
      if (key === 'r') {
        const delta = e.shiftKey ? -45 : 45;
        if (this.tool === 'select' && this.selectedTileId) {
          this._rotateTile(this.selectedTileId, delta);
        } else if (this.tool === 'select' && this.selectedSceneryId) {
          this._rotateScenery(this.selectedSceneryId);
        } else {
          const base = this._manualHoverRot !== null ? this._manualHoverRot : this.placementRotation;
          const next = (((base + delta) % 360) + 360) % 360;
          this.placementRotation = next;
          this._manualHoverRot = next;
          this.rotDegEl.textContent = `${next}°`;
          this._updatePalettePreviewRotation();
          this._updateGhost();
          this.toast(`Ausrichtung: ${next}°`);
        }
      }
    });

    // Track Inspector live edits
    const applyTrackInspector = () => {
      const tile = store.state.track.tiles.find((t) => t.id === this.selectedTileId);
      if (!tile) return;
      tile.label = this.inspLabel.value.trim() || TILE_CATALOG[tile.type]?.name || 'Gleis';
      tile.lengthCm = Math.round(Math.max(5, Math.min(200, Number(this.inspLength.value) || 20)) * 10) / 10;
      if (this.inspElevation) {
        tile.elevationCm = Math.max(-6, Math.min(20, Number(this.inspElevation.value) || 0));
      }
      tile.rfidUid = this.inspRfid.value.trim().toUpperCase();
      if (TILE_CATALOG[tile.type]?.isSwitch) {
        if (!tile.state) tile.state = {};
        tile.state.branch = this.inspBranch.value;
      }
      if (isGateTile(tile)) {
        if (!tile.state) tile.state = {};
        if (this.inspCrossingAuto) {
          tile.state.autoOpen = this.inspCrossingAuto.checked;
        }
        if (this.inspCrossingState) {
          tile.state.active = this.inspCrossingState.value === 'closed';
        }
      }
      const isSmartTrack =
        tile.type === 'bridge' ||
        isGateTile(tile) ||
        tile.type === 'charger' ||
        Boolean(TILE_CATALOG[tile.type]?.isSwitch);
      if (isSmartTrack && this.inspEsphomeUrl) {
        const espUrl = this.inspEsphomeUrl.value.trim();
        tile.esphomeUrl = espUrl;
        if (tile.type === 'bridge') {
          for (const t of store.state.track.tiles) {
            if (t.type === 'bridge' && t.y === tile.y && Math.abs(t.x - tile.x) <= 3) {
              t.esphomeUrl = espUrl;
            }
          }
        }
      }
      store.scheduleSave();
      store.emit('track_changed');
      this.render();
    };

    this.inspLabel.addEventListener('input', applyTrackInspector);
    this.inspLength.addEventListener('change', applyTrackInspector);
    this.inspElevation?.addEventListener('change', applyTrackInspector);
    this.inspRfid.addEventListener('change', applyTrackInspector);
    this.inspBranch.addEventListener('change', applyTrackInspector);
    this.inspCrossingAuto?.addEventListener('change', applyTrackInspector);
    this.inspCrossingState?.addEventListener('change', applyTrackInspector);
    this.inspEsphomeUrl?.addEventListener('change', applyTrackInspector);

    document.getElementById('btn-insp-rotate').addEventListener('click', () => {
      if (this.selectedTileId) this._rotateTile(this.selectedTileId);
    });
    document.getElementById('btn-insp-delete').addEventListener('click', () => {
      if (this.selectedTileId) this._deleteTileById(this.selectedTileId);
    });

    // Scenery Inspector live edits (genuine Stil/Variante + wide Scale 60..220%)
    const applySceneryInspector = () => {
      const sc = (store.state.track.scenery || []).find((s) => s.id === this.selectedSceneryId);
      if (!sc) return;
      sc.type = this.inspScType.value || sc.type;
      sc.label = this.inspScLabel.value.trim() || SCENERY_CATALOG[sc.type]?.name || 'Deko';
      sc.rotation = Number(this.inspScRotation.value) || 0;
      sc.scale = Math.max(0.6, Math.min(2.2, (Number(this.inspScScale.value) || 100) / 100));
      sc.offsetX = Math.max(-40, Math.min(40, Number(this.inspScOx?.value) || 0));
      sc.offsetY = Math.max(-40, Math.min(40, Number(this.inspScOy?.value) || 0));
      if (this.inspScScaleVal) this.inspScScaleVal.textContent = `${Math.round(sc.scale * 100)}%`;
      if (this.inspScOxVal) this.inspScOxVal.textContent = `${sc.offsetX}`;
      if (this.inspScOyVal) this.inspScOyVal.textContent = `${sc.offsetY}`;
      store.scheduleSave();
      store.emit('track_changed');
      this.render();
    };

    if (this.inspScLabel) {
      this.inspScLabel.addEventListener('input', applySceneryInspector);
      this.inspScType.addEventListener('change', applySceneryInspector);
      this.inspScRotation.addEventListener('change', applySceneryInspector);
      this.inspScScale.addEventListener('input', applySceneryInspector);
      this.inspScOx?.addEventListener('input', applySceneryInspector);
      this.inspScOy?.addEventListener('input', applySceneryInspector);
    }

    document.getElementById('btn-insp-sc-rotate')?.addEventListener('click', () => {
      if (this.selectedSceneryId) this._rotateScenery(this.selectedSceneryId);
    });
    document.getElementById('btn-insp-sc-delete')?.addEventListener('click', () => {
      if (this.selectedSceneryId) this._deleteSceneryById(this.selectedSceneryId);
    });
  }

  _pushUndo() {
    this._undoStack.push(JSON.stringify(store.state.track));
    if (this._undoStack.length > 35) this._undoStack.shift();
    this._redoStack = [];
  }

  undo() {
    if (this._undoStack.length === 0) {
      this.toast('Nichts zum Rückgängig machen vorhanden.', 'info');
      return;
    }
    try {
      this._redoStack.push(JSON.stringify(store.state.track));
      store.state.track = JSON.parse(this._undoStack.pop());
      this.selectedTileId = null;
      this.selectedSceneryId = null;
      this._ensureTrainsOnValidTiles();
      store.saveNow();
      store.emit('track_changed');
      this.render();
      this.toast('↩️ Rückgängig gemacht.', 'ok');
    } catch {
      this.toast('Rückgängig fehlgeschlagen.', 'warn');
    }
  }

  redo() {
    if (this._redoStack.length === 0) {
      this.toast('Nichts zum Wiederholen vorhanden.', 'info');
      return;
    }
    try {
      this._undoStack.push(JSON.stringify(store.state.track));
      store.state.track = JSON.parse(this._redoStack.pop());
      this.selectedTileId = null;
      this.selectedSceneryId = null;
      this._ensureTrainsOnValidTiles();
      store.saveNow();
      store.emit('track_changed');
      this.render();
      this.toast('↪️ Wiederhergestellt.', 'ok');
    } catch {
      this.toast('Wiederholen fehlgeschlagen.', 'warn');
    }
  }

  _setTool(tool) {
    this.tool = tool;
    this._manualHoverRot = null;
    this.toolBtns.forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
    this._updateGhost();
  }

  _moveItemToCell(kind, id, x, y) {
    const tiles = store.state.track.tiles;
    const scenery = store.state.track.scenery || [];
    const occupied =
      tiles.some((t) => t.x === x && t.y === y && t.id !== id) ||
      (kind === 'scenery' && scenery.some((s) => s.x === x && s.y === y && s.id !== id));
    if (occupied) {
      this.toast('Feld ist bereits belegt.', 'warn');
      return;
    }
    const list = kind === 'tile' ? tiles : scenery;
    const item = list.find((i) => i.id === id);
    if (!item) return;
    this._pushUndo();
    item.x = x;
    item.y = y;
    store.scheduleSave();
    store.emit('track_changed');
    this.render();
  }

  _placeAtCell(x, y, pushUndo = true) {
    const tiles = store.state.track.tiles;
    const scenery = store.state.track.scenery;
    const existingTile = tiles.find((t) => t.x === x && t.y === y);
    const existingScenery = scenery.find((s) => s.x === x && s.y === y);

    if (this.placeKind === 'scenery') {
      if (existingTile) {
        this.selectedTileId = existingTile.id;
        this.selectedSceneryId = null;
        this.render();
        return;
      }
      if (pushUndo) this._pushUndo();
      if (existingScenery) {
        if (existingScenery.type === this.selectedSceneryType) {
          existingScenery.rotation = ((Number(existingScenery.rotation) || 0) + 90) % 360;
        } else {
          existingScenery.type = this.selectedSceneryType;
          existingScenery.label = `${SCENERY_CATALOG[this.selectedSceneryType]?.name || 'Deko'} (${x},${y})`;
          existingScenery.rotation = 0;
        }
        this.selectedSceneryId = existingScenery.id;
        this.selectedTileId = null;
      } else {
        const newSc = {
          id: `sc_${Date.now().toString(36).slice(-4)}_${x}_${y}`,
          x,
          y,
          type: this.selectedSceneryType,
          label: `${SCENERY_CATALOG[this.selectedSceneryType]?.name || 'Deko'} (${x},${y})`,
          rotation: 0,
          scale: 1,
        };
        store.state.track.scenery.push(newSc);
        this.selectedSceneryId = newSc.id;
        this.selectedTileId = null;
      }
      store.scheduleSave();
      store.emit('track_changed');
      this.render();
      return;
    }

    // Track placement with Smart Auto-Alignment!
    if (pushUndo) this._pushUndo();
    if (!existingTile && existingScenery) {
      store.state.track.scenery = scenery.filter((s) => s.id !== existingScenery.id);
    }

    const chosenRot =
      this._manualHoverRot !== null
        ? this._manualHoverRot
        : this._computeAutoRotation(x, y, this.selectedTrackType).rotation;

    if (existingTile) {
      if (existingTile.type === this.selectedTrackType) {
        existingTile.rotation = (((existingTile.rotation || 0) + 45) % 360 + 360) % 360;
      } else {
        const def = TILE_CATALOG[this.selectedTrackType];
        existingTile.type = this.selectedTrackType;
        existingTile.rotation = chosenRot;
        existingTile.label = def.name;
        existingTile.lengthCm = def.defaultLengthCm;
        existingTile.elevationCm = def.defaultElevationCm ?? 0;
        existingTile.state = def.isSwitch
          ? { branch: 'straight' }
          : this.selectedTrackType === 'bridge'
          ? { open: store.state.bridgeOpen }
          : {};
      }
      this.selectedTileId = existingTile.id;
      this._lastPlacedTileId = existingTile.id;
      this.selectedSceneryId = null;
    } else {
      const def = TILE_CATALOG[this.selectedTrackType];
      const newTile = {
        id: `t_${x}_${y}_${Date.now().toString(36).slice(-4)}`,
        x,
        y,
        type: this.selectedTrackType,
        rotation: chosenRot,
        label: `${def.name} (${x},${y})`,
        lengthCm: def.defaultLengthCm,
        elevationCm: def.defaultElevationCm ?? 0,
        rfidUid: '',
        state: def.isSwitch
          ? { branch: 'straight' }
          : this.selectedTrackType === 'bridge'
          ? { open: store.state.bridgeOpen }
          : {},
      };
      tiles.push(newTile);
      this.selectedTileId = newTile.id;
      this._lastPlacedTileId = newTile.id;
      this.selectedSceneryId = null;
    }

    this._ensureTrainsOnValidTiles();
    store.scheduleSave();
    store.emit('track_changed');
    this.render();
  }

  _handleCellClick(x, y, clickedTile = null, clickedScenery = null) {
    // 'place' clicks are handled immediately on pointerdown for drag-to-paint responsiveness
    if (this.tool === 'place') return;

    const tiles = store.state.track.tiles;
    const scenery = store.state.track.scenery;
    const existingTile = clickedTile || tiles.find((t) => t.x === x && t.y === y);
    const existingScenery = clickedScenery || scenery.find((s) => s.x === x && s.y === y);

    if (this.tool === 'select') {
      if (existingTile) {
        this.selectedTileId = existingTile.id;
        this.selectedSceneryId = null;
      } else if (existingScenery) {
        this.selectedSceneryId = existingScenery.id;
        this.selectedTileId = null;
      } else {
        this.selectedTileId = null;
        this.selectedSceneryId = null;
      }
      this.render();
      return;
    }

    if (this.tool === 'rotate') {
      if (existingTile) this._rotateTile(existingTile.id);
      else if (existingScenery) this._rotateScenery(existingScenery.id);
      return;
    }

    if (this.tool === 'delete') {
      if (existingTile) this._deleteTileById(existingTile.id);
      else if (existingScenery) this._deleteSceneryById(existingScenery.id);
    }
  }

  _updatePalettePreviewRotation() {
    if (!this.trackPaletteWrap) return;
    this.trackPaletteWrap.querySelectorAll('.preview-rot-group').forEach((g) => {
      g.setAttribute('transform', `rotate(${this.placementRotation}, 50, 50)`);
    });
  }

  _rotateTile(tileId, deltaDeg = 45) {
    const tile = store.state.track.tiles.find((t) => t.id === tileId);
    if (!tile) return;
    this._pushUndo();
    tile.rotation = (((tile.rotation || 0) + deltaDeg) % 360 + 360) % 360;
    this.selectedTileId = tile.id;
    this.selectedSceneryId = null;
    store.scheduleSave();
    store.emit('track_changed');
    this.render();
  }

  _rotateScenery(sceneryId) {
    const sc = (store.state.track.scenery || []).find((s) => s.id === sceneryId);
    if (!sc) return;
    this._pushUndo();
    sc.rotation = ((Number(sc.rotation) || 0) + 90) % 360;
    this.selectedSceneryId = sc.id;
    this.selectedTileId = null;
    store.scheduleSave();
    store.emit('track_changed');
    this.render();
  }

  _deleteTileById(tileId) {
    this._pushUndo();
    store.state.track.tiles = store.state.track.tiles.filter((t) => t.id !== tileId);
    if (this.selectedTileId === tileId) this.selectedTileId = null;
    this._ensureTrainsOnValidTiles();
    store.scheduleSave();
    store.emit('track_changed');
    this.render();
  }

  _deleteSceneryById(sceneryId) {
    this._pushUndo();
    store.state.track.scenery = (store.state.track.scenery || []).filter((s) => s.id !== sceneryId);
    if (this.selectedSceneryId === sceneryId) this.selectedSceneryId = null;
    store.scheduleSave();
    store.emit('track_changed');
    this.render();
  }

  _ensureTrainsOnValidTiles() {
    const tiles = store.state.track.tiles;
    for (const train of store.state.trains) {
      const stillExists = tiles.some((t) => t.id === train.runtimeState.position?.tileId);
      if (!stillExists) {
        train.runtimeState.position = getDefaultPlacement(tiles);
        train.runtimeState.speed = 0;
      }
    }
  }

  render() {
    const state = store.state;
    this.renderer.setSelectedTile(this.selectedTileId);
    this.renderer.setSelectedScenery(this.selectedSceneryId);
    this.renderer.renderStatic(state);
    this._updateGhost();

    if (this.mapSelectEl) {
      const maps = store.getMapList();
      this.mapSelectEl.innerHTML = maps
        .map((m) => `<option value="${m.id}" ${m.id === state.activeMapId ? 'selected' : ''}>${m.name}</option>`)
        .join('');
      const activeEntry = maps.find((m) => m.id === state.activeMapId);
      if (this.btnDeleteMap) {
        this.btnDeleteMap.classList.toggle('hidden', !activeEntry || activeEntry.builtin);
      }
    }
    if (this.themeSelectEl) {
      this.themeSelectEl.value = state.track.theme || 'christmas_living_room';
    }
    if (this.gridDimsEl) {
      this.gridDimsEl.textContent = `${state.track.gridWidth} × ${state.track.gridHeight}`;
    }

    const validation = validateTrack(state.track.tiles);
    if (state.track.tiles.length === 0) {
      this.valBarEl.className = 'validation-bar warning';
      this.valIconEl.textContent = '🧩';
      this.valTextEl.textContent = 'Noch keine Gleise platziert – wähle ein Gleis und klicke ins Raster!';
    } else if (validation.isValid) {
      this.valBarEl.className = 'validation-bar valid';
      this.valIconEl.textContent = '✅';
      this.valTextEl.textContent = `Alle ${state.track.tiles.length} Gleisstücke sind sauber verbunden (${state.track.scenery.length} Deko-Objekte)!`;
    } else {
      this.valBarEl.className = 'validation-bar warning';
      this.valIconEl.textContent = '⚠️';
      this.valTextEl.textContent = `${validation.unconnected.length} offene(r) Gleisanschluss/-anschlüsse erkannt (gelb markiert).`;
    }

    this._renderInspector();
  }

  _renderInspector() {
    const tile = store.state.track.tiles.find((t) => t.id === this.selectedTileId);
    const sc = (store.state.track.scenery || []).find((s) => s.id === this.selectedSceneryId);

    if (!tile && !sc) {
      this.inspEmpty.classList.remove('hidden');
      this.inspForm.classList.add('hidden');
      this.inspScForm?.classList.add('hidden');
      return;
    }

    if (sc && !tile) {
      this.inspEmpty.classList.add('hidden');
      this.inspForm.classList.add('hidden');
      this.inspScForm?.classList.remove('hidden');

      const scDef = SCENERY_CATALOG[sc.type];
      this.inspScBadge.textContent = `🌲 ${scDef?.name || sc.type}`;
      this.inspScCoords.textContent = `Feld (${sc.x}, ${sc.y})`;
      this.inspScLabel.value = sc.label || scDef?.name || '';
      this.inspScType.value = sc.type;
      this.inspScRotation.value = String(((Math.round((Number(sc.rotation) || 0) / 90) % 4) + 4) % 4 * 90);
      const scalePct = Math.round((Number(sc.scale) || 1) * 100);
      this.inspScScale.value = String(scalePct);
      if (this.inspScScaleVal) this.inspScScaleVal.textContent = `${scalePct}%`;
      const ox = Number(sc.offsetX) || 0;
      const oy = Number(sc.offsetY) || 0;
      if (this.inspScOx) this.inspScOx.value = String(ox);
      if (this.inspScOxVal) this.inspScOxVal.textContent = `${ox}`;
      if (this.inspScOy) this.inspScOy.value = String(oy);
      if (this.inspScOyVal) this.inspScOyVal.textContent = `${oy}`;
      return;
    }

    this.inspEmpty.classList.add('hidden');
    this.inspScForm?.classList.add('hidden');
    this.inspForm.classList.remove('hidden');

    const def = TILE_CATALOG[tile.type];
    this.inspTypeBadge.textContent = def?.name || tile.type;
    this.inspCoords.textContent = `Feld (${tile.x}, ${tile.y}) · ${tile.rotation || 0}°`;
    this.inspLabel.value = tile.label || '';
    this.inspLength.value = tile.lengthCm || 20;
    if (this.inspElevation) this.inspElevation.value = tile.elevationCm ?? 0;
    this.inspRfid.value = tile.rfidUid || '';

    if (def?.isSwitch) {
      this.inspBranchField.classList.remove('hidden');
      const optStraight = this.inspBranch.querySelector('option[value="straight"]');
      const optDiverge = this.inspBranch.querySelector('option[value="diverge"]');
      if (def.isYSwitch) {
        if (optStraight) optStraight.textContent = 'Links (Abzweig A)';
        if (optDiverge) optDiverge.textContent = 'Rechts (Abzweig B)';
      } else {
        if (optStraight) optStraight.textContent = 'Geradeaus';
        if (optDiverge) optDiverge.textContent = 'Abzweig';
      }
      this.inspBranch.value = tile.state?.branch === 'diverge' ? 'diverge' : 'straight';
    } else {
      this.inspBranchField.classList.add('hidden');
    }

    if (this.inspCrossingField) {
      if (isGateTile(tile)) {
        this.inspCrossingField.classList.remove('hidden');
        if (this.inspCrossingAuto) this.inspCrossingAuto.checked = Boolean(tile.state?.autoOpen);
        if (this.inspCrossingState) this.inspCrossingState.value = tile.state?.active ? 'closed' : 'open';
      } else {
        this.inspCrossingField.classList.add('hidden');
      }
    }

    if (this.inspHwFields && this.inspEsphomeUrl) {
      const smartConfig = def?.isSwitch
        ? {
            label: `Geräte-Adresse (${def.name} · Hub)`,
            placeholder: 'z. B. http://weiche-1.local',
          }
        : {
            bridge: {
              label: 'Geräte-Adresse (Klappbrücke · Hub)',
              placeholder: 'z. B. http://klappbruecke.local',
            },
            crossing: {
              label: 'Geräte-Adresse (Gleisschranke · Hub)',
              placeholder: 'z. B. http://schranke-1.local',
            },
            burgtor: {
              label: 'Geräte-Adresse (Burgtor · Hub)',
              placeholder: 'z. B. http://burgtor-1.local',
            },
            charger: {
              label: 'Geräte-Adresse (Lade-Tankstelle · Hub)',
              placeholder: 'z. B. http://tankstelle.local',
            },
          }[tile.type];

      if (smartConfig) {
        this.inspHwFields.classList.remove('hidden');
        if (this.inspHwUrlLabel) this.inspHwUrlLabel.textContent = smartConfig.label;
        this.inspEsphomeUrl.placeholder = smartConfig.placeholder;
        this.inspEsphomeUrl.value = tile.esphomeUrl || '';
      } else {
        this.inspHwFields.classList.add('hidden');
      }
    }

    const ports = getTileWorldPorts(tile);
    const elevHere = Number(tile.elevationCm) || 0;
    const lenHere = Math.max(5, Number(tile.lengthCm) || 20);
    this.inspConnections.innerHTML = ports
      .map((p) => {
        const neighbor = getNeighborTile(store.state.track.tiles, tile, p);
        if (neighbor) {
          const dh = (Number(neighbor.tile.elevationCm) || 0) - elevHere;
          const gradePct = Math.round((dh / lenHere) * 100);
          const gradeBadge =
            Math.abs(gradePct) >= 1
              ? ` <small>(${gradePct > 0 ? '+' : ''}${gradePct}%)</small>`
              : '';
          return `<div class="conn-chip">🔗 ${PORT_NAMES[p]} → ${neighbor.tile.label}${gradeBadge}</div>`;
        }
        return `<div class="conn-chip open">⚠️ ${PORT_NAMES[p]} → Nicht verbunden</div>`;
      })
      .join('');
  }
}
