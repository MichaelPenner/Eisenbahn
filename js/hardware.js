/**
 * HardwareBridge Abstraction Layer
 * Supports:
 *  1) 'simulation' -> local virtual railway physics (js/simulator.js)
 *  2) 'hub'        -> Starter-Kit Charging Track Hub (Waveshare ESP32-C6-LCD-1.47 WebSocket + REST)
 */

import { store } from './state.js?v=2.29';
import { trainAudio } from './sound.js?v=2.29';
import {
  PORT,
  evaluateTilePosition,
  getTileWorldPorts,
  getNeighborTile,
  hasBridgeOnTrack,
  isGateTile,
  resolveExitPort,
  TILE_CATALOG,
} from './track-graph.js?v=2.29';
import { createDefaultPhysicsModel, physicsTracker } from './physics-model.js?v=2.29';

// Piecewise-linear 18650 Li-Ion open-circuit voltage -> SoC (%) curve
const LI_ION_OCV_CURVE = [
  [3.20, 0],
  [3.30, 2],
  [3.40, 6],
  [3.50, 13],
  [3.60, 24],
  [3.70, 40],
  [3.80, 56],
  [3.90, 70],
  [4.00, 82],
  [4.10, 92],
  [4.20, 100],
];

export function voltageToBatteryPctFloat(voltage) {
  const num = Number(voltage);
  const v = Math.max(3.2, Math.min(4.2, Number.isFinite(num) ? num : 3.7));
  for (let i = 1; i < LI_ION_OCV_CURVE.length; i++) {
    const [v0, p0] = LI_ION_OCV_CURVE[i - 1];
    const [v1, p1] = LI_ION_OCV_CURVE[i];
    if (v <= v1) {
      const t = (v - v0) / (v1 - v0);
      return p0 + t * (p1 - p0);
    }
  }
  return 100;
}

export function voltageToBatteryPct(voltage) {
  return Math.round(voltageToBatteryPctFloat(voltage));
}

class HardwareBridge {
  constructor() {
    this.hubSocket = null;
    this.hubBaseUrl = '';
    this._hubReconnectTimer = null;
    this._hubReconnectDelayMs = 2000;
    this._hubReconnectAttempts = 0;
    this._hubEverConnected = false;
    this._hubDisconnectedAt = 0;
    this._hubWifiRebooting = false;
    this._hubStateSyncTimer = null;
    this._hubManualDisconnect = false;
    this.rfidListeners = new Set();
    this.eventLogListeners = new Set();
    this._batteryFilters = new Map();
    this._lastHardwareBridgeClosed = true;

    store.setRemoteSync((stateObj) => this.syncStateToHub(stateObj));
  }

  onRfidScan(fn) {
    this.rfidListeners.add(fn);
    return () => this.rfidListeners.delete(fn);
  }

  onLog(fn) {
    this.eventLogListeners.add(fn);
    return () => this.eventLogListeners.delete(fn);
  }

  _log(message, level = 'info') {
    for (const fn of this.eventLogListeners) {
      fn(message, level);
    }
  }

  /**
   * Auto-detects whether the page is served directly by the Waveshare ESP32-C6 Charging Track Hub.
   * Preserves saved Home Assistant credentials so both modes coexist seamlessly.
   */
  async detectAndAutoConnectHub() {
    if (window.location.protocol === 'file:') {
      this.connect();
      return { isHub: false };
    }

    const origin = window.location.origin.replace(/\/+$/, '');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1200);

    try {
      const res = await fetch(`${origin}/api/hub/info`, {
        signal: ctrl.signal,
        cache: 'no-store',
      });
      clearTimeout(timer);
      if (res.ok) {
        const info = await res.json();
        if (info && info.hub === 'smart_railway_hub') {
          this.hubBaseUrl = origin;
          store.state.settings.mode = 'hub';
          store.state.settings.hubUrl = origin;
          if (info.rail) {
            store.updateHubStatus({
              connected: false,
              apMode: Boolean(info.apMode),
              ip: info.ip || '',
              mdns: info.mdns || 'eisenbahn.local',
              railEnabled: info.rail.enabled === true,
              railReason: info.rail.reason || 'standby',
              railFault: Boolean(info.rail.fault),
              railVoltageV: Number(info.rail.voltageV) || 0,
              railCurrentMa: Number(info.rail.currentMa) || 0,
              displaySleeping: Boolean(info.display?.sleeping),
              displayScreen: info.display?.screen || 'dashboard',
              pairing: info.pairing || store.hubStatus.pairing,
            });
          }
          if (info.sleep && typeof info.sleep === 'object') {
            store.state.settings.sleep = {
              ...(store.state.settings.sleep || {}),
              ...info.sleep,
            };
          }

          // Hydrate shared layout/fleet stored on the Hub
          try {
            const stRes = await fetch(`${origin}/api/state`, { cache: 'no-store' });
            if (stRes.ok) {
              const rawText = await stRes.text();
              if (rawText && rawText.trim().length > 2) {
                const parsed = JSON.parse(rawText);
                if (parsed && parsed.track && Array.isArray(parsed.track.tiles)) {
                  parsed.settings = {
                    ...(parsed.settings || {}),
                    mode: 'hub',
                    hubUrl: origin,
                  };
                  store.state = store._normalize(parsed);
                  store.emit('all');
                }
              }
            }
          } catch (_) {
            // No saved state on hub yet — continue with default/local layout
          }

          this.connect();
          return { isHub: true, info };
        }
      }
    } catch (_) {
      clearTimeout(timer);
    }

    this.connect();
    return { isHub: false };
  }

  /**
   * Re-initializes transport connections based on `state.settings.mode`.
   */
  connect() {
    this.disconnect();
    const { mode, hubUrl } = store.state.settings;

    if (mode === 'hub') {
      const base = (hubUrl || this.hubBaseUrl || (window.location.protocol !== 'file:' ? window.location.origin : 'http://eisenbahn.local')).replace(/\/+$/, '');
      this._hubManualDisconnect = false;
      this._connectHub(base);
      return;
    }

    if (mode !== 'simulation') {
      store.state.settings.mode = 'simulation';
    }
    store.updateHubStatus({ connected: false });
    for (const train of store.state.trains) {
      train.runtimeState.online = true;
    }
    this._log('Simulations-Modus aktiv \u2013 alle virtuellen Loks verbunden.', 'ok');
    store.emit('connection_changed');
  }

  disconnect() {
    this._hubManualDisconnect = true;
    if (this._hubReconnectTimer) {
      clearTimeout(this._hubReconnectTimer);
      this._hubReconnectTimer = null;
    }
    if (this.hubSocket) {
      try {
        this.hubSocket.close();
      } catch (_) {}
      this.hubSocket = null;
    }
  }

  // ==========================================================================
  // MASTER RAILWAY POWER, AUTOMATIK & PER-TRAIN ENABLE (UI <-> Home Assistant)
  // ==========================================================================

  set_railway_power(isOn, { fromHardware = false } = {}) {
    const next = Boolean(isOn);
    const prev = store.state.settings.railwayPower !== false;
    store.state.settings.railwayPower = next;

    if (!next) {
      for (const train of store.state.trains) {
        const rt = train.runtimeState;
        physicsTracker.cancelCalibration(train.id);
        physicsTracker.resetLeg(train.id);
        rt.speed = 0;
        rt.direction = 0;
        rt.actualCmPerSec = 0;
        rt.predictedCmPerSec = 0;
        rt.resumeSpeedAfterHold = 0;
        rt.resumeDirAfterHold = 0;
        rt.holdReason = 'power_off';
        rt.waitingForRfidTileId = '';
        rt.waitingForRfidLabel = '';
        rt.waitingForRfidSinceMs = 0;
        rt.waitingForSwitchTileId = '';
        rt.waitingForSwitchLabel = '';
        train._lastSentHaDir = 'stop';
        this._dispatchOutgoing(train, 'set_speed', 0);
        this._dispatchOutgoing(train, 'set_direction', 'stop');
      }
      if (prev !== next || !fromHardware) {
        this._log('⏻ Eisenbahn AUSGESCHALTET – alle Züge gestoppt.', 'warn');
      }
    } else {
      for (const train of store.state.trains) {
        if (train.runtimeState.holdReason === 'power_off') {
          train.runtimeState.holdReason = train.enabled === false ? 'disabled' : null;
        }
      }
      if (prev !== next || !fromHardware) {
        this._log(
          store.state.settings.autoMode
            ? '⚡ Eisenbahn EINGESCHALTET – Automatik übernimmt aktive Züge!'
            : '⚡ Eisenbahn EINGESCHALTET – bereit für Betrieb.',
          'ok'
        );
      }
    }

    if (!fromHardware) {
      if (store.state.settings.mode === 'hub') {
        this._sendHubCommand({ type: 'set_railway_power', value: next });
      }
    }
    store.scheduleSave();
    store.emit('trains_changed');
    store.emit('connection_changed');
  }

  set_auto_mode(isOn, { fromHardware = false } = {}) {
    const next = Boolean(isOn);
    const prev = Boolean(store.state.settings.autoMode);
    store.state.settings.autoMode = next;

    if (next) {
      for (const train of store.state.trains) {
        if (train.enabled !== false) {
          train.runtimeState.routingMode = 'auto';
        }
      }
      if (prev !== next || !fromHardware) {
        this._log(
          store.state.settings.railwayPower !== false
            ? '🤖 Eisenbahn-Automatik AKTIV – alle freigegebenen Züge fahren selbstständig (inkl. Auto-Laden).'
            : '🤖 Eisenbahn-Automatik vorgemerkt (startet sobald Eisenbahn eingeschaltet ist).',
          'ok'
        );
      }
    } else if (prev !== next || !fromHardware) {
      this._log('🖐️ Eisenbahn-Automatik AUS – manueller Betrieb.', 'info');
    }

    if (!fromHardware) {
      if (store.state.settings.mode === 'hub') {
        this._sendHubCommand({ type: 'set_auto_mode', value: next });
      }
    }
    store.scheduleSave();
    store.emit('trains_changed');
    store.emit('connection_changed');
  }

  set_train_enabled(trainId, isEnabled, { fromHardware = false } = {}) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train) return;
    const next = Boolean(isEnabled);
    const prev = train.enabled !== false;
    train.enabled = next;

    const rt = train.runtimeState;
    if (!next) {
      physicsTracker.cancelCalibration(train.id);
      physicsTracker.resetLeg(train.id);
      rt.speed = 0;
      rt.direction = 0;
      rt.actualCmPerSec = 0;
      rt.predictedCmPerSec = 0;
      rt.returnToCharge = false;
      rt.targetTileId = '';
      rt.resumeSpeedAfterHold = 0;
      rt.resumeDirAfterHold = 0;
      rt.holdReason = store.state.settings.railwayPower === false ? 'power_off' : 'disabled';
      rt.waitingForRfidTileId = '';
      rt.waitingForRfidLabel = '';
      rt.waitingForRfidSinceMs = 0;
      rt.waitingForSwitchTileId = '';
      rt.waitingForSwitchLabel = '';
      train._lastSentHaDir = 'stop';
      this._dispatchOutgoing(train, 'set_speed', 0);
      this._dispatchOutgoing(train, 'set_direction', 'stop');
      if (prev !== next || !fromHardware) {
        this._log(`⛔ ${train.name} deaktiviert (fährt auch bei Automatik nicht).`, 'warn');
      }
    } else {
      if (rt.holdReason === 'disabled') {
        rt.holdReason = store.state.settings.railwayPower === false ? 'power_off' : null;
      }
      if (prev !== next || !fromHardware) {
        this._log(`✅ ${train.name} aktiviert.`, 'ok');
      }
    }

    if (!fromHardware) {
      this._dispatchOutgoing(train, 'set_enabled', next);
    }
    store.scheduleSave();
    store.emit('trains_changed');
  }

  /**
   * Temporarily pauses a train for a safety/interlocking hold ('switch' | 'train' | 'bridge')
   * and commands the physical ESP32 motor to stop while remembering its cruise speed to resume later!
   */
  pause_for_hold(trainId, reason, meta = {}) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train) return;
    const rt = train.runtimeState;

    if (rt.speed > 0 && !rt.resumeSpeedAfterHold) {
      rt.resumeSpeedAfterHold = rt.speed;
      rt.resumeDirAfterHold = rt.direction || 1;
    }

    const reasonChanged = rt.holdReason !== reason;
    rt.holdReason = reason;
    if (reason === 'train') {
      rt.blockedByTrainName = meta.blockerName || rt.blockedByTrainName || 'Zug';
    } else if (reason === 'switch') {
      rt.waitingForSwitchTileId = meta.switchTileId || '';
      rt.waitingForSwitchLabel = meta.switchLabel || 'Weiche';
    } else if (reason === 'crossing') {
      rt.waitingForCrossingTileId = meta.crossingTileId || '';
      rt.waitingForCrossingLabel = meta.crossingLabel || 'Schranke';
    } else if (reason === 'bridge') {
      rt.waitingForBridge = true;
    }

    rt.actualCmPerSec = 0;
    rt.predictedCmPerSec = 0;

    if (store.state.settings.mode !== 'simulation' && reasonChanged) {
      this._dispatchOutgoing(train, 'set_speed', 0);
    }
    store.emit('telemetry_changed', train.id);
  }

  /**
   * Releases a temporary physical hold ('switch' | 'train' | 'bridge') and automatically
   * restores the physical train's previous speed if Eisenbahn & Train are still enabled!
   */
  resume_from_hold(trainId) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train) return;
    const rt = train.runtimeState;

    const prevReason = rt.holdReason;
    rt.holdReason = null;
    rt.blockedByTrainName = '';
    rt.waitingForSwitchTileId = '';
    rt.waitingForSwitchLabel = '';
    rt.waitingForCrossingTileId = '';
    rt.waitingForCrossingLabel = '';
    if (prevReason === 'bridge') {
      rt.waitingForBridge = false;
    }

    const canResume =
      store.state.settings.railwayPower !== false &&
      train.enabled !== false &&
      (store.state.settings.mode === 'simulation' || rt.online);

    if (canResume && rt.resumeSpeedAfterHold > 0) {
      const targetSpd = rt.resumeSpeedAfterHold;
      const targetDir = rt.resumeDirAfterHold || rt.direction || 1;
      rt.resumeSpeedAfterHold = 0;
      rt.resumeDirAfterHold = 0;
      rt.speed = targetSpd;
      rt.direction = targetDir;
      if (store.state.settings.mode !== 'simulation') {
        const dirName = targetDir > 0 ? 'forward' : 'reverse';
        if (train._lastSentHaDir !== dirName) {
          train._lastSentHaDir = dirName;
          this._dispatchOutgoing(train, 'set_direction', dirName);
        }
        this._dispatchOutgoing(train, 'set_speed', targetSpd);
      }
    } else {
      rt.resumeSpeedAfterHold = 0;
      rt.resumeDirAfterHold = 0;
    }

    store.emit('telemetry_changed', train.id);
    store.emit('trains_changed');
  }

  /**
   * Evaluates automatic low-battery return-to-charge and post-charge auto-resume
   * (works identically in Simulation and Hub modes!).
   */
  evaluateBatteryAutonomy(train) {
    if (!train || !train.features?.battery) return;
    const s = store.state.settings;
    const rt = train.runtimeState;
    const isSim = s.mode === 'simulation';

    if (s.railwayPower === false || train.enabled === false) return;
    if (!isSim && !rt.online) return;

    const lowPct = Math.max(5, Math.min(50, Number(s.lowBatteryPct) || 20));
    const resumePct = Math.max(60, Math.min(100, Number(s.chargeResumePct) || 95));
    const cruiseSpeed = Math.max(25, Math.min(95, Number(s.autoCruiseSpeed) || 55));

    // 1. Low-battery trigger -> automatically route to charging station!
    if (
      s.autoChargeEnabled !== false &&
      !rt.isCharging &&
      !rt.returnToCharge &&
      rt.batteryPct <= lowPct
    ) {
      const hasCharger = store.state.track.tiles.some((t) => t.type === 'charger');
      if (hasCharger) {
        rt.returnToCharge = true;
        rt.autoChargingTriggered = true;
        rt.targetTileId = '';
        rt.routingMode = 'auto';
        this._dispatchOutgoing(train, 'set_return_to_charge', true);

        if (rt.speed === 0 && !this._isBlockedByOpenBridge(train, 1)) {
          rt.direction = 1;
          rt.speed = cruiseSpeed;
          train._lastSentHaDir = 'forward';
          this._dispatchOutgoing(train, 'set_direction', 'forward');
          this._dispatchOutgoing(train, 'set_speed', cruiseSpeed);
        }

        this._log(
          `🪫 ${train.name}: Akku niedrig (${rt.batteryPct}%) – fährt automatisch zur Lade-Tankstelle!`,
          'warn'
        );
        store.scheduleSave();
        store.emit('trains_changed');
      }
      return;
    }

    // 2. Charging completed -> if Eisenbahn-Automatik is ON, automatically resume driving!
    if (rt.isCharging && rt.batteryPct >= resumePct) {
      rt.autoChargingTriggered = false;
      if (
        s.autoMode &&
        rt.speed === 0 &&
        !rt.holdReason &&
        !rt.waitingForBridge &&
        !this._isBlockedByOpenBridge(train, 1)
      ) {
        rt.isCharging = false;
        rt.returnToCharge = false;
        rt.routingMode = 'auto';
        rt.direction = 1;
        rt.speed = cruiseSpeed;
        train._lastSentHaDir = 'forward';
        this._dispatchOutgoing(train, 'set_direction', 'forward');
        this._dispatchOutgoing(train, 'set_speed', cruiseSpeed);
        this._log(
          `🔋 ${train.name} aufgeladen (${rt.batteryPct}%) – Automatik startet Weiterfahrt!`,
          'ok'
        );
        store.scheduleSave();
        store.emit('trains_changed');
      }
    }
  }

  // ==========================================================================
  // OUTGOING COMMANDS (UI -> Hardware / Simulation)
  // ==========================================================================

  _isBlockedByOpenBridge(train, direction) {
    if (!store.state.bridgeOpen || !direction) return false;
    const pos = train.runtimeState.position;
    const tiles = store.state.track.tiles;
    const tile = tiles.find((t) => t.id === pos?.tileId);
    if (!tile) return false;
    if (tile.type === 'bridge') return true;

    const outPort = direction > 0 ? resolveExitPort(tile, pos.entryPort) : pos.entryPort;
    if (outPort === null || outPort === undefined) return false;
    const next = getNeighborTile(tiles, tile, outPort);
    if (!next || next.tile.type !== 'bridge') return false;

    return direction > 0 ? pos.progress >= 0.5 : pos.progress <= 0.5;
  }

  set_speed(trainId, speedVal) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train) return;
    const clamped = Math.max(0, Math.min(100, Math.round(Number(speedVal) || 0)));

    if (clamped > 0 && store.state.settings.railwayPower === false) {
      train.runtimeState.speed = 0;
      train.runtimeState.direction = 0;
      this._log('⏻ Eisenbahn ist ausgeschaltet – bitte zuerst einschalten!', 'warn');
      store.emit('trains_changed');
      return;
    }

    if (clamped > 0 && train.enabled === false) {
      train.runtimeState.speed = 0;
      train.runtimeState.direction = 0;
      this._log(`⛔ ${train.name} ist deaktiviert – bitte Zug zuerst aktivieren.`, 'warn');
      store.emit('trains_changed');
      return;
    }

    if (clamped > 0 && store.state.settings.mode !== 'simulation' && !train.runtimeState.online) {
      train.runtimeState.speed = 0;
      train.runtimeState.direction = 0;
      this._log(`⚠️ ${train.name} ist offline (im Hub nicht erreichbar).`, 'warn');
      store.emit('trains_changed');
      return;
    }

    const nextDir = clamped > 0 && train.runtimeState.direction === 0 ? 1 : train.runtimeState.direction;

    // Safety check: only block if this train is right in front of or on the open bridge
    if (clamped > 0 && this._isBlockedByOpenBridge(train, nextDir)) {
      train.runtimeState.speed = 0;
      train.runtimeState.waitingForBridge = true;
      this._dispatchOutgoing(train, 'trigger_horn', true);
      this._log(`📣 ${train.name} hupt: Weiterfahrt gesperrt, Klappbrücke voraus ist offen!`, 'warn');
      store.emit('trains_changed');
      return;
    }

    train.runtimeState.speed = clamped;
    if (clamped === 0) {
      train.runtimeState.resumeSpeedAfterHold = 0;
      train.runtimeState.resumeDirAfterHold = 0;
      if (train.runtimeState.holdReason === 'rfid_wait' || train.runtimeState.holdReason === 'switch') {
        train.runtimeState.holdReason = null;
        train.runtimeState.waitingForRfidTileId = '';
        train.runtimeState.waitingForRfidLabel = '';
        train.runtimeState.waitingForRfidSinceMs = 0;
        train.runtimeState.waitingForSwitchTileId = '';
        train.runtimeState.waitingForSwitchLabel = '';
      }
    } else {
      train.runtimeState.direction = nextDir;
      train.runtimeState.isCharging = false;
      train.runtimeState.waitingForBridge = false;
      const dirName = nextDir > 0 ? 'forward' : nextDir < 0 ? 'reverse' : 'stop';
      if (train._lastSentHaDir !== dirName) {
        train._lastSentHaDir = dirName;
        this._dispatchOutgoing(train, 'set_direction', dirName);
      }
    }

    this._dispatchOutgoing(train, 'set_speed', clamped);
    store.scheduleSave();
    store.emit('trains_changed');
  }

  set_direction(trainId, dir) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train) return;

    const normalized = dir > 0 ? 1 : dir < 0 ? -1 : 0;
    if (normalized !== 0 && store.state.settings.railwayPower === false) {
      train.runtimeState.speed = 0;
      train.runtimeState.direction = 0;
      this._log('⏻ Eisenbahn ist ausgeschaltet – bitte zuerst einschalten!', 'warn');
      store.emit('trains_changed');
      return;
    }

    if (normalized !== 0 && train.enabled === false) {
      train.runtimeState.speed = 0;
      train.runtimeState.direction = 0;
      this._log(`⛔ ${train.name} ist deaktiviert – bitte Zug zuerst aktivieren.`, 'warn');
      store.emit('trains_changed');
      return;
    }

    if (normalized !== 0 && store.state.settings.mode !== 'simulation' && !train.runtimeState.online) {
      train.runtimeState.speed = 0;
      train.runtimeState.direction = 0;
      this._log(`⚠️ ${train.name} ist offline (im Hub nicht erreichbar).`, 'warn');
      store.emit('trains_changed');
      return;
    }

    if (normalized !== 0 && this._isBlockedByOpenBridge(train, normalized)) {
      train.runtimeState.speed = 0;
      train.runtimeState.waitingForBridge = true;
      this._dispatchOutgoing(train, 'trigger_horn', true);
      this._log(`📣 ${train.name} hupt: Klappbrücke voraus ist offen (Rückwärtsfahren möglich)!`, 'warn');
      store.emit('trains_changed');
      return;
    }

    const dirChanged = train.runtimeState.direction !== normalized;
    train.runtimeState.direction = normalized;
    if (normalized === 0 || dirChanged) {
      // Clear NFC / switch waits when stopping or changing travel direction
      if (train.runtimeState.holdReason === 'rfid_wait' || train.runtimeState.holdReason === 'switch') {
        train.runtimeState.holdReason = null;
        train.runtimeState.waitingForRfidTileId = '';
        train.runtimeState.waitingForRfidLabel = '';
        train.runtimeState.waitingForRfidSinceMs = 0;
        train.runtimeState.waitingForSwitchTileId = '';
        train.runtimeState.waitingForSwitchLabel = '';
      }
    }
    if (normalized === 0) {
      train.runtimeState.speed = 0;
      train.runtimeState.resumeSpeedAfterHold = 0;
      train.runtimeState.resumeDirAfterHold = 0;
    } else if (train.runtimeState.speed === 0) {
      // Gentle nudge so clicking Forward/Reverse immediately starts moving at a safe speed
      train.runtimeState.speed = 45;
      train.runtimeState.isCharging = false;
      train.runtimeState.waitingForBridge = false;
    }

    const dirName = normalized > 0 ? 'forward' : normalized < 0 ? 'reverse' : 'stop';
    train._lastSentHaDir = dirName;
    this._dispatchOutgoing(train, 'set_direction', dirName);
    this._dispatchOutgoing(train, 'set_speed', train.runtimeState.speed);
    store.scheduleSave();
    store.emit('trains_changed');
  }

  emergency_stop() {
    for (const train of store.state.trains) {
      physicsTracker.cancelCalibration(train.id);
      physicsTracker.resetLeg(train.id);
      train.runtimeState.speed = 0;
      train.runtimeState.actualCmPerSec = 0;
      train.runtimeState.predictedCmPerSec = 0;
      train.runtimeState.direction = 0;
      train.runtimeState.returnToCharge = false;
      train._lastSentHaDir = 'stop';
      this._dispatchOutgoing(train, 'emergency_stop', true);
    }
    this._log('🛑 NOT-AUS ausgelöst! Alle Züge wurden sofort gestoppt.', 'danger');
    store.scheduleSave();
    store.emit('trains_changed');
  }

  start_calibration(trainId) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train) return { ok: false, error: 'Zug nicht gefunden.' };

    if (store.state.bridgeOpen) {
      this.set_bridge_open(false);
    }

    const res = physicsTracker.startCalibration(train, store.state.track.tiles);
    if (!res.ok) {
      this._log(`⚠️ ${res.error}`, 'warn');
      return res;
    }

    train.runtimeState.routingMode = 'auto';
    train.runtimeState.targetTileId = '';
    train.runtimeState.returnToCharge = false;
    train.runtimeState.direction = 1;
    train.runtimeState.speed = res.initialThrottle;
    train.runtimeState.isCharging = false;
    train.runtimeState.waitingForBridge = false;

    this._dispatchOutgoing(train, 'set_direction', 'forward');
    this._dispatchOutgoing(train, 'set_speed', res.initialThrottle);

    this._log(
      `🎯 Kalibrationsfahrt gestartet für ${train.name} (${res.session.statusText})`,
      'ok'
    );
    store.scheduleSave();
    store.emit('trains_changed');
    return res;
  }

  cancel_calibration(trainId) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train) return;
    if (physicsTracker.cancelCalibration(trainId)) {
      this.set_speed(trainId, 0);
      this._log(`⏹ Kalibrationsfahrt für ${train.name} abgebrochen.`, 'warn');
      store.emit('trains_changed');
    }
  }

  reset_physics_model(trainId) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train) return;
    physicsTracker.cancelCalibration(trainId);
    physicsTracker.resetLeg(trainId);
    train.physicsModel = createDefaultPhysicsModel(28);
    train.maxCmPerSec = train.physicsModel.vMaxCmPerSec;
    this._log(`♻️ Fahr-Modell für ${train.name} zurückgesetzt – lernt ab sofort neu.`, 'info');
    store.saveNow();
    store.emit('trains_changed');
  }

  set_auto_learn(trainId, enabled) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train) return;
    if (!train.physicsModel) {
      train.physicsModel = createDefaultPhysicsModel(train.maxCmPerSec);
    }
    train.physicsModel.autoLearn = Boolean(enabled);
    this._log(
      enabled
        ? `🧠 Selbstlernendes Modell für ${train.name} aktiviert.`
        : `⏸ Selbstlernendes Modell für ${train.name} pausiert (Parameter eingefroren).`,
      'info'
    );
    store.scheduleSave();
    store.emit('trains_changed');
  }

  set_steam(trainId, mode) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train || !train.features?.steam) return;
    const valid = ['off', 'sync', 'interval', 'on'].includes(mode) ? mode : 'off';
    train.runtimeState.steamMode = valid;
    train.runtimeState.steamPuffing = valid === 'on';
    if (valid === 'off') {
      train.runtimeState.steamBurstUntil = 0;
    }
    this._dispatchOutgoing(train, 'set_steam', valid);
    store.scheduleSave();
    store.emit('trains_changed');
  }

  set_light(trainId, isOn) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train || !train.features?.light) return;
    train.runtimeState.lightOn = Boolean(isOn);
    this._dispatchOutgoing(train, 'set_light', {
      on: train.runtimeState.lightOn,
      effect: train.runtimeState.lightEffect || 'Warmes Fahrlicht',
      brightnessPct: train.runtimeState.lightBrightness ?? 85,
    });
    store.scheduleSave();
    store.emit('trains_changed');
  }

  set_light_effect(trainId, effect) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train || !train.features?.light) return;
    train.runtimeState.lightEffect = effect || 'Warmes Fahrlicht';
    train.runtimeState.lightOn = true;
    this._dispatchOutgoing(train, 'set_light', {
      on: true,
      effect: train.runtimeState.lightEffect,
      brightnessPct: train.runtimeState.lightBrightness ?? 85,
    });
    this._log(`💡 ${train.name}: Licht-Effekt „${train.runtimeState.lightEffect}“`, 'info');
    store.scheduleSave();
    store.emit('trains_changed');
  }

  set_light_brightness(trainId, brightnessPct) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train || !train.features?.light) return;
    const pct = Math.max(10, Math.min(100, Math.round(Number(brightnessPct) || 85)));
    train.runtimeState.lightBrightness = pct;
    if (train.runtimeState.lightOn) {
      this._dispatchOutgoing(train, 'set_light', {
        on: true,
        effect: train.runtimeState.lightEffect || 'Warmes Fahrlicht',
        brightnessPct: pct,
      });
    }
    store.scheduleSave();
    store.emit('trains_changed');
  }

  set_cabin_light(trainId, isOn) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train || !train.features?.light) return;
    train.runtimeState.cabinLightOn = Boolean(isOn);
    this._dispatchOutgoing(train, 'set_cabin_light', {
      on: train.runtimeState.cabinLightOn,
      effect: train.runtimeState.cabinLightEffect || 'Kesselfeuer',
    });
    store.scheduleSave();
    store.emit('trains_changed');
  }

  set_cabin_effect(trainId, effect) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train || !train.features?.light) return;
    train.runtimeState.cabinLightEffect = effect || 'Kesselfeuer';
    train.runtimeState.cabinLightOn = true;
    this._dispatchOutgoing(train, 'set_cabin_light', {
      on: true,
      effect: train.runtimeState.cabinLightEffect,
    });
    this._log(`🔥 ${train.name}: Kabinen-Effekt „${train.runtimeState.cabinLightEffect}“`, 'info');
    store.scheduleSave();
    store.emit('trains_changed');
  }

  set_horn_sound(trainId, hornType) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train || !train.features?.sound) return;
    const valid = ['Dampfpfeife', 'Signalhorn', 'Glocke', 'Doppelpfiff'].includes(hornType)
      ? hornType
      : 'Dampfpfeife';
    train.runtimeState.hornSound = valid;
    this._dispatchOutgoing(train, 'set_horn_sound', valid);
    store.scheduleSave();
    store.emit('trains_changed');
  }

  set_sound_volume(trainId, volumePct) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train || !train.features?.sound) return;
    const pct = Math.max(0, Math.min(100, Math.round(Number(volumePct) || 0)));
    train.runtimeState.soundVolume = pct;
    this._dispatchOutgoing(train, 'set_sound_volume', pct);
    store.scheduleSave();
    store.emit('trains_changed');
  }

  trigger_horn(trainId) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train || !train.features?.sound) return;
    const rt = train.runtimeState;
    const hornType = rt.hornSound || 'Dampfpfeife';

    // Synchronized visual headlight flash + steam whistle plume!
    rt.hornFlashUntil = Date.now() + 950;
    if (train.features?.steam && (rt.steamMode === 'sync' || rt.steamMode === 'interval')) {
      rt.steamBurstUntil = Date.now() + 1600;
      rt.steamPuffing = true;
    }

    if (store.state.settings.mode === 'simulation') {
      trainAudio.playHorn(hornType, rt.soundVolume ?? 60);
    } else {
      this._dispatchOutgoing(train, 'trigger_horn', hornType);
    }

    this._log(`📣 ${train.name}: ${hornType} ausgelöst`, 'info');
    store.emit('telemetry_changed', trainId);
  }

  set_sound(trainId, isOn) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train || !train.features?.sound) return;
    train.runtimeState.soundOn = Boolean(isOn);
    this._dispatchOutgoing(train, 'set_sound', train.runtimeState.soundOn);
    this._log(
      train.runtimeState.soundOn
        ? `🔊 ${train.name}: Fahrgeräusch aktiviert (synchron zu Fahrt & Dampf)`
        : `🔇 ${train.name}: Fahrgeräusch ausgeschaltet`,
      'info'
    );
    store.scheduleSave();
    store.emit('trains_changed');
  }

  set_return_to_charge(trainId, enabled) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train) return;
    if (enabled && store.state.settings.railwayPower === false) {
      this._log('⏻ Eisenbahn ist ausgeschaltet – bitte zuerst einschalten!', 'warn');
      return;
    }
    if (enabled && train.enabled === false) {
      this._log(`⛔ ${train.name} ist deaktiviert – bitte Zug zuerst aktivieren.`, 'warn');
      return;
    }
    train.runtimeState.returnToCharge = Boolean(enabled);
    if (enabled) {
      train.runtimeState.targetTileId = '';
    }
    if (enabled && train.runtimeState.speed === 0 && !this._isBlockedByOpenBridge(train, 1)) {
      const canStart = store.state.settings.mode === 'simulation' || train.runtimeState.online;
      if (canStart) {
        train.runtimeState.direction = 1;
        train.runtimeState.speed = 50;
        train._lastSentHaDir = 'forward';
        this._dispatchOutgoing(train, 'set_direction', 'forward');
        this._dispatchOutgoing(train, 'set_speed', 50);
      }
    }
    this._dispatchOutgoing(train, 'set_return_to_charge', train.runtimeState.returnToCharge);
    this._log(
      enabled
        ? `⚡ ${train.name} fährt zur Lade-Tankstelle und stoppt dort automatisch.`
        : `${train.name}: Tankstellen-Modus deaktiviert.`,
      'info'
    );
    store.scheduleSave();
    store.emit('trains_changed');
  }

  set_routing_mode(trainId, mode) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train) return;
    const valid = mode === 'manual' ? 'manual' : 'auto';
    train.runtimeState.routingMode = valid;
    this._log(
      valid === 'auto'
        ? `🧠 ${train.name}: Intelligentes Stellwerk aktiv (automatische Umleitung & Ziel-Routing).`
        : `🖐️ ${train.name}: Manueller Streckenmodus (Kollisionsschutz bleibt aktiv).`,
      'info'
    );
    store.scheduleSave();
    store.emit('trains_changed');
  }

  set_target_tile(trainId, tileId) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train) return;
    if (tileId && (store.state.settings.railwayPower === false || train.enabled === false)) {
      this._log(`⛔ ${train.name} kann kein Ziel anfahren (Eisenbahn oder Zug ausgeschaltet).`, 'warn');
      return;
    }
    train.runtimeState.targetTileId = tileId || '';
    if (tileId) {
      train.runtimeState.returnToCharge = false;
      const tile = store.state.track.tiles.find((t) => t.id === tileId);
      const canStart = store.state.settings.mode === 'simulation' || train.runtimeState.online;
      if (canStart && train.runtimeState.speed === 0 && !this._isBlockedByOpenBridge(train, 1)) {
        train.runtimeState.direction = 1;
        train.runtimeState.speed = 55;
        train._lastSentHaDir = 'forward';
        this._dispatchOutgoing(train, 'set_direction', 'forward');
        this._dispatchOutgoing(train, 'set_speed', 55);
      }
      this._log(`🎯 ${train.name}: Ziel gesetzt → „${tile?.label || tileId}“`, 'info');
    } else {
      this._log(`🚂 ${train.name}: Freie Fahrt (kein festes Ziel).`, 'info');
    }
    store.scheduleSave();
    store.emit('trains_changed');
  }

  /**
   * Sets a switch tile to `'straight'` or `'diverge'`.
   * - In Simulation (or virtual switches without Hub URL): updates immediately & confirms.
   * - For hardware-backed switches: dispatches command to switch ESP and marks `pendingBranch`
   *   until the Hub echoes the confirmed position back!
   */
  set_switch_branch(tileId, newBranch, reason = '') {
    const tile = store.state.track.tiles.find((t) => t.id === tileId);
    if (!tile || !TILE_CATALOG[tile.type]?.isSwitch) return false;
    if (!tile.state) tile.state = {};

    const desired = newBranch === 'diverge' ? 'diverge' : 'straight';
    const mode = store.state.settings.mode;
    const isHwSwitch =
      mode !== 'simulation' &&
      Boolean((tile.haEntityId || '').trim() || (tile.esphomeUrl || '').trim());

    const nowMs = Date.now();
    if (isHwSwitch) {
      // Avoid spamming the same pending command every animation frame
      if (tile.state.pendingBranch === desired && nowMs - (tile.state.pendingSinceMs || 0) < 1800) {
        return false;
      }
      if (tile.state.confirmedBranch === desired && !tile.state.pendingBranch) {
        tile.state.branch = desired;
        return false;
      }
      tile.state.pendingBranch = desired;
      tile.state.pendingSinceMs = nowMs;
      this._dispatchTrackElementCommand(tile, desired === 'diverge');
      this._log(
        `🔀 Weiche „${tile.label}“ → ${desired === 'diverge' ? 'Abzweig' : 'Geradeaus'} gesendet${
          reason ? ` (${reason})` : ''
        } · warte auf Rückmeldung…`,
        'info'
      );
      store.emit('track_changed');
      return true;
    }

    // Simulation or virtual switch: confirm immediately
    if (tile.state.branch === desired && tile.state.confirmedBranch === desired && !tile.state.pendingBranch) {
      return false;
    }
    tile.state.branch = desired;
    tile.state.confirmedBranch = desired;
    tile.state.pendingBranch = null;
    tile.state.pendingSinceMs = 0;

    // If a train is currently sitting on this switch, keep its exitPort in sync
    for (const train of store.state.trains) {
      if (train.runtimeState.position?.tileId === tile.id) {
        train.runtimeState.position.exitPort = resolveExitPort(tile, train.runtimeState.position.entryPort);
      }
    }

    this._log(
      `🔀 ${tile.label}: umgestellt auf ${desired === 'diverge' ? 'Abzweig' : 'Geradeaus'}${
        reason ? ` (${reason})` : ''
      }.`,
      'info'
    );
    store.scheduleSave();
    store.emit('track_changed');
    return true;
  }

  toggle_switch(tileId) {
    const tile = store.state.track.tiles.find((t) => t.id === tileId);
    if (!tile || !TILE_CATALOG[tile.type]?.isSwitch) return;
    const baseBranch = tile.state?.pendingBranch || tile.state?.branch || 'straight';
    const nextBranch = baseBranch === 'diverge' ? 'straight' : 'diverge';
    this.set_switch_branch(tileId, nextBranch, 'Manuell');
  }

  set_crossing_active(tileId, active, { manual = false } = {}) {
    const tile = store.state.track.tiles.find((t) => t.id === tileId);
    if (!tile || !isGateTile(tile)) return;
    if (!tile.state) tile.state = {};
    const next = Boolean(active);
    if (manual) {
      tile.state.manualOverride = Boolean(tile.state.autoOpen);
    }
    if (Boolean(tile.state.active) === next) {
      if (manual) store.emit('track_changed');
      return;
    }
    tile.state.active = next;
    this._dispatchTrackElementCommand(tile, next);
    if (manual) {
      const icon = tile.type === 'burgtor' ? '🏰' : '🚧';
      this._log(
        `${icon} ${tile.label}: manuell ${next ? 'GESCHLOSSEN (Gleis gesperrt · Rot)' : 'GEÖFFNET (Gleis frei · Grün)'}.`,
        'info'
      );
    }
    store.scheduleSave();
    store.emit('track_changed');
  }

  toggle_crossing(tileId) {
    const tile = store.state.track.tiles.find((t) => t.id === tileId);
    if (!tile || !isGateTile(tile)) return;
    const next = !Boolean(tile.state?.active);
    this.set_crossing_active(tileId, next, { manual: true });
  }

  toggle_all_crossings() {
    const crossings = (store.state.track.tiles || []).filter((t) => isGateTile(t));
    if (crossings.length === 0) return;
    const anyOpen = crossings.some((t) => !t.state?.active);
    for (const tile of crossings) {
      this.set_crossing_active(tile.id, anyOpen, { manual: true });
    }
  }

  async _dispatchTrackElementCommand(tile, activeOrDiverge) {
    if (store.state.settings.mode !== 'hub') return;

    this._sendHubCommand({
      type: 'track_element',
      tileId: tile.id,
      elementType: tile.type,
      prefix: tile.esphomeUrl || tile.haEntityId || tile.id,
      active: Boolean(activeOrDiverge),
      branch: TILE_CATALOG[tile.type]?.isSwitch ? (activeOrDiverge ? 'diverge' : 'straight') : undefined,
    });
  }

  set_bridge_open(isOpen) {
    this.handleIncomingBridgeClosed(!isOpen);
  }

  // ==========================================================================
  // INCOMING EVENTS (Hardware / Simulator -> State + Smooth Snap/Correct)
  // ==========================================================================

  /**
   * Called whenever an NFC/RFID tag UID is detected by a train.
   * Performs smooth visual Snap/Correct onto the matching track tile!
   */
  handleIncomingRfid(trainId, rawUid) {
    const uid = String(rawUid || '').trim().toUpperCase();
    if (!uid) return;

    const train = store.state.trains.find((t) => t.id === trainId) || store.getSelectedTrain();
    const matchedTile = store.state.track.tiles.find(
      (t) => t.rfidUid && t.rfidUid.trim().toUpperCase() === uid
    );

    const nowStr = new Date().toLocaleTimeString('de-DE');

    if (train) {
      const rt = train.runtimeState;
      rt.lastRfidUid = uid;
      rt.lastRfidTime = nowStr;

      if (matchedTile) {
        // Compute current visual position BEFORE snapping so we can blend smoothly!
        const oldTile = store.state.track.tiles.find((t) => t.id === rt.position?.tileId);
        let oldWorld = null;
        if (oldTile) {
          oldWorld = evaluateTilePosition(
            oldTile,
            rt.position.entryPort,
            rt.position.exitPort,
            rt.position.progress
          );
          oldWorld.x += rt.visualOffset?.x || 0;
          oldWorld.y += rt.visualOffset?.y || 0;
        }

        // Preserve travel orientation if already on this tile, otherwise deduce cleanly
        if (rt.position?.tileId !== matchedTile.id) {
          const ports = getTileWorldPorts(matchedTile);
          let entryPort = ports[0] ?? PORT.W;
          // If the matched tile connects directly to our previous tile, pick the matching entry port!
          if (oldTile) {
            for (const p of ports) {
              const nb = getNeighborTile(store.state.track.tiles, matchedTile, p);
              if (nb && nb.tile.id === oldTile.id) {
                entryPort = p;
                break;
              }
            }
          }
          const exitPort = resolveExitPort(matchedTile, entryPort);
          rt.position = {
            tileId: matchedTile.id,
            entryPort,
            exitPort,
            progress: 0.5,
          };
        } else {
          rt.position.progress = 0.5;
        }

        // Release Hardware-Mode NFC checkpoint wait now that the real tag arrived!
        if (rt.holdReason === 'rfid_wait') {
          rt.holdReason = null;
          rt.waitingForRfidTileId = '';
          rt.waitingForRfidLabel = '';
          rt.waitingForRfidSinceMs = 0;
        }

        const newWorld = evaluateTilePosition(
          matchedTile,
          rt.position.entryPort,
          rt.position.exitPort,
          0.5
        );

        // Apply gentle visual offset that decays smoothly to (0, 0) in the animation loop
        if (oldWorld) {
          const dx = oldWorld.x - newWorld.x;
          const dy = oldWorld.y - newWorld.y;
          const dist = Math.hypot(dx, dy);
          // Only smoothly interpolate moderate corrections (< 240px); teleport if far away
          rt.visualOffset = dist < 240 ? { x: dx, y: dy } : { x: 0, y: 0 };
        }

        rt.lastRfidTileId = matchedTile.id;

        // Hardware-Mode real-world arrival & safety triggers on NFC checkpoint confirmation!
        if (store.state.settings.mode !== 'simulation') {
          if (matchedTile.type === 'bridge' && store.state.bridgeOpen && rt.speed > 0) {
            rt.speed = 0;
            rt.direction = 0;
            rt.actualCmPerSec = 0;
            rt.predictedCmPerSec = 0;
            rt.waitingForBridge = true;
            rt.holdReason = 'bridge';
            train._lastSentHaDir = 'stop';
            this._dispatchOutgoing(train, 'emergency_stop', true);
            this._dispatchOutgoing(train, 'trigger_horn', true);
            this._log(`📣 ${train.name}: Not-Stopp auf offener Klappbrücke!`, 'danger');
            store.emit('trains_changed');
          } else if (rt.returnToCharge && matchedTile.type === 'charger') {
            if (rt.isCharging) {
              rt.speed = 0;
              rt.direction = 0;
              rt.actualCmPerSec = 0;
              rt.predictedCmPerSec = 0;
              rt.returnToCharge = false;
              train._lastSentHaDir = 'stop';
              this._dispatchOutgoing(train, 'set_speed', 0);
              this._dispatchOutgoing(train, 'set_direction', 'stop');
              this._dispatchOutgoing(train, 'set_return_to_charge', false);
              this._log(`⚡ ${train.name} hat die Lade-Tankstelle (NFC + 5V) erreicht und gestoppt!`, 'ok');
            } else {
              // Slow down to docking crawl so the pogo pins (40mm ahead of RC522) glide onto the 5V strips
              // and handleIncomingCharging(train.id, true) executes the exact stop on solid electrical contact!
              const dockSpeed = 30;
              if (rt.speed > dockSpeed) {
                rt.speed = dockSpeed;
                this._dispatchOutgoing(train, 'set_speed', dockSpeed);
              }
              this._log(`⚡ ${train.name}: Lade-NFC erkannt – bremst zum Andocken an die 5V-Kontakte ab…`, 'info');
            }
            store.emit('trains_changed');
          } else if (rt.targetTileId && matchedTile.id === rt.targetTileId) {
            rt.speed = 0;
            rt.direction = 0;
            rt.actualCmPerSec = 0;
            rt.predictedCmPerSec = 0;
            rt.targetTileId = '';
            train._lastSentHaDir = 'stop';
            this._dispatchOutgoing(train, 'set_speed', 0);
            this._dispatchOutgoing(train, 'set_direction', 'stop');
            this._log(`🎯 ${train.name} hat das Ziel „${matchedTile.label}“ per NFC erreicht!`, 'ok');
            store.emit('trains_changed');
          }
        }

        // Feed checkpoint into the adaptive physics model & calibration state machine
        const learnRes = physicsTracker.onRfidCheckpoint(
          train,
          matchedTile,
          store.state.track.tiles
        );

        if (learnRes.updated) {
          store.scheduleSave();
        }

        if (learnRes.calibrationEvent) {
          const ev = learnRes.calibrationEvent;
          if (ev.type === 'phase_change' && ev.setSpeed !== undefined) {
            this.set_speed(train.id, ev.setSpeed);
            this._log(`🎯 ${train.name}: ${ev.session.statusText}`, 'info');
          } else if (ev.type === 'complete') {
            this.set_speed(train.id, 0);
            const m = ev.model;
            this._log(
              `✅ Kalibrierung für ${train.name} fertig! Max: ${m.vMaxCmPerSec} cm/s · Anfahr-PWM: ${m.minThrottlePct}% · Genauigkeit: ${m.confidencePct}%`,
              'ok'
            );
          }
          store.emit('trains_changed');
        } else if (learnRes.updated) {
          const m = train.physicsModel;
          this._log(
            `📡 ${train.name} passiert „${matchedTile.label}“ · 🧠 Modell nachjustiert (Abw. ${learnRes.errorPct}% · Max ${m.vMaxCmPerSec} cm/s)`,
            'info'
          );
        } else {
          this._log(`📡 ${train.name} passiert „${matchedTile.label}“ (${uid})`, 'info');
        }
      } else {
        this._log(`📡 Unbekannter NFC-Tag erkannt: ${uid} (${train.name})`, 'warn');
      }
    }

    // Notify RFID learning tab and map ripple renderer
    for (const fn of this.rfidListeners) {
      fn({ uid, train, matchedTile, timestamp: nowStr });
    }
    store.emit('rfid_triggered', { uid, train, matchedTile, timestamp: nowStr });
  }

  handleIncomingBattery(trainId, voltage, { isInitialSync = false } = {}) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train) return;
    const num = Number(voltage);
    if (!Number.isFinite(num)) return;
    const rawV = Math.max(3.1, Math.min(4.25, num));
    const rt = train.runtimeState;
    const isCharging = Boolean(rt.isCharging);

    let filter = this._batteryFilters.get(trainId);
    if (!filter || isInitialSync || filter.smoothedV === null) {
      const initPct = Math.round(voltageToBatteryPctFloat(rawV));
      filter = {
        samples: [rawV],
        smoothedV: rawV,
        displayedPct: initPct,
        lastCharging: isCharging,
      };
      this._batteryFilters.set(trainId, filter);
    } else {
      let alpha;
      let maxStepV;
      if (filter.lastCharging !== isCharging) {
        filter.samples = [rawV];
        filter.lastCharging = isCharging;
        alpha = 0.28;
        maxStepV = 0.05;
      } else {
        filter.samples.push(rawV);
        if (filter.samples.length > 5) filter.samples.shift();
        if (isCharging) {
          alpha = 0.20;
          maxStepV = 0.04;
        } else if (rt.speed > 0 || rt.steamPuffing) {
          alpha = 0.12;
          maxStepV = 0.025;
        } else {
          alpha = 0.22;
          maxStepV = 0.04;
        }
      }

      const sorted = [...filter.samples].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      const medV =
        sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

      const delta = Math.max(-maxStepV, Math.min(maxStepV, (medV - filter.smoothedV) * alpha));
      filter.smoothedV += delta;

      const targetPct = voltageToBatteryPctFloat(filter.smoothedV);
      if (
        Math.abs(targetPct - filter.displayedPct) >= 1.4 ||
        targetPct <= 0.5 ||
        targetPct >= 99.5
      ) {
        filter.displayedPct = Math.round(targetPct);
      }
    }

    rt.batteryVoltage = Number(filter.smoothedV.toFixed(2));
    rt.batteryPct = filter.displayedPct;
    this.evaluateBatteryAutonomy(train);
    store.emit('telemetry_changed', trainId);
  }

  handleIncomingCharging(trainId, isCharging) {
    const train = store.state.trains.find((t) => t.id === trainId);
    if (!train) return;
    const next = Boolean(isCharging);
    const rt = train.runtimeState;
    rt.isCharging = next;

    // If train physically made contact with the 5V charging strips while returning to charge -> stop immediately!
    if (next && rt.returnToCharge) {
      rt.speed = 0;
      rt.direction = 0;
      rt.actualCmPerSec = 0;
      rt.predictedCmPerSec = 0;
      rt.returnToCharge = false;
      train._lastSentHaDir = 'stop';
      this._dispatchOutgoing(train, 'set_speed', 0);
      this._dispatchOutgoing(train, 'set_direction', 'stop');
      this._dispatchOutgoing(train, 'set_return_to_charge', false);
      this._log(`⚡ ${train.name} lädt jetzt an der Tankstelle!`, 'ok');
      store.emit('trains_changed');
    }

    this.evaluateBatteryAutonomy(train);
    store.emit('telemetry_changed', trainId);
  }

  /**
   * Reed-Kontakt Absturzschutz der Klappbrücke.
   * bridgeClosed === false => Klappbrücke ist OFFEN.
   * Andere Züge fahren weiter; Züge auf der Brücke stoppen sofort,
   * anfahrende Züge stoppen automatisch an der Station davor und hupen.
   */
  handleIncomingBridgeClosed(bridgeClosed) {
    this._lastHardwareBridgeClosed = Boolean(bridgeClosed);
    if (!hasBridgeOnTrack(store.state.track.tiles)) {
      store.state.bridgeOpen = false;
      return;
    }

    const isOpen = !bridgeClosed;
    store.state.bridgeOpen = isOpen;

    for (const tile of store.state.track.tiles) {
      if (tile.type === 'bridge') {
        if (!tile.state) tile.state = {};
        tile.state.open = isOpen;
      }
    }

    if (isOpen) {
      // Only stop trains that are directly on the bridge tile right now
      for (const train of store.state.trains) {
        const currentTile = store.state.track.tiles.find(
          (t) => t.id === train.runtimeState.position?.tileId
        );
        if (currentTile?.type === 'bridge') {
          train.runtimeState.speed = 0;
          train.runtimeState.direction = 0;
          train.runtimeState.waitingForBridge = true;
          this._dispatchOutgoing(train, 'emergency_stop', true);
          this._dispatchOutgoing(train, 'trigger_horn', true);
        }
      }
      this._log('⚠️ Klappbrücke OFFEN – Züge stoppen an der Station davor und hupen!', 'warn');
    } else {
      for (const train of store.state.trains) {
        train.runtimeState.waitingForBridge = false;
        if (train.runtimeState.holdReason === 'bridge') {
          this.resume_from_hold(train.id);
        }
      }
      this._log('✅ Klappbrücke wieder geschlossen – Freie Fahrt!', 'ok');
    }

    store.scheduleSave();
    store.emit('bridge_changed', isOpen);
    store.emit('track_changed');
    store.emit('trains_changed');
  }

  // ==========================================================================
  // HUB COMMAND ADAPTER
  // ==========================================================================

  _dispatchOutgoing(train, command, value) {
    if (store.state.settings.mode !== 'hub') return;
    this._sendHubCommand({
      type: 'train_command',
      trainId: train.id,
      entityPrefix: train.entityPrefix,
      command,
      value,
    });
  }

  _setTrainOnline(train, isOnline, isInitialSync = false) {
    const rt = train.runtimeState;
    const prev = Boolean(rt.online);
    rt.online = Boolean(isOnline);

    if (!isOnline) {
      rt.speed = 0;
      rt.direction = 0;
      rt.actualCmPerSec = 0;
      rt.predictedCmPerSec = 0;
      train._lastSentHaDir = null;
      if (prev && !isInitialSync) {
        this._log(`⚠️ ${train.name} ist offline (im Hub nicht erreichbar).`, 'warn');
      }
      if (prev || !isInitialSync) {
        store.emit('connection_changed');
        store.emit('trains_changed');
      }
    } else if (!prev) {
      if (!isInitialSync) {
        this._log(`✅ ${train.name} ist wieder online!`, 'ok');
      }
      store.emit('connection_changed');
    }
  }

  // ==========================================================================
  // STARTER-KIT CHARGING TRACK HUB ADAPTER (Waveshare ESP32-C6-LCD-1.47)
  // ==========================================================================

  _notifyParentHubStatus(connected, baseUrl) {
    if (window.parent && window.parent !== window) {
      try {
        window.parent.postMessage(
          { type: 'eisenbahn_hub_status', connected: Boolean(connected), baseUrl: String(baseUrl || '') },
          '*'
        );
      } catch (_) {}
    }
  }

  reconnectHubNow() {
    if (store.state.settings.mode !== 'hub') return;
    if (this._hubReconnectTimer) {
      clearTimeout(this._hubReconnectTimer);
      this._hubReconnectTimer = null;
    }
    this._hubManualDisconnect = false;
    this._hubReconnectDelayMs = 1500;
    const oldWs = this.hubSocket;
    this.hubSocket = null;
    if (oldWs) {
      try {
        oldWs.onclose = null;
        oldWs.onerror = null;
        oldWs.close();
      } catch (_) {}
    }
    const base = (
      store.state.settings.hubUrl ||
      this.hubBaseUrl ||
      (window.location.protocol !== 'file:' ? window.location.origin : 'http://eisenbahn.local')
    ).replace(/\/+$/, '');
    this._connectHub(base);
  }

  _connectHub(baseUrl) {
    const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
    this.hubBaseUrl = cleanBase;
    const wsUrl = cleanBase.replace(/^http/i, 'ws') + '/ws';

    try {
      const ws = new WebSocket(wsUrl);
      this.hubSocket = ws;

      ws.onopen = () => {
        this._hubReconnectDelayMs = 2000;
        this._hubEverConnected = true;
        this._hubReconnectAttempts = 0;
        this._hubDisconnectedAt = 0;
        store.updateHubStatus({ connected: true, reconnectAttempts: 0 });
        this._notifyParentHubStatus(true, cleanBase);
        try {
          ws.send(JSON.stringify({ type: 'sync_time', epoch: Math.floor(Date.now() / 1000) }));
        } catch (_) {}
        this._log(`⚡ Mit Ladegleis-Hub verbunden (${cleanBase})`, 'ok');
        store.emit('connection_changed');
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          this._handleHubMessage(msg);
        } catch (err) {
          console.warn('Ungültige Hub-Nachricht:', err);
        }
      };

      ws.onerror = () => {
        store.updateHubStatus({ connected: false, reconnectAttempts: this._hubReconnectAttempts });
      };

      ws.onclose = () => {
        if (this.hubSocket === ws) {
          this.hubSocket = null;
        }
        this._hubReconnectAttempts += 1;
        this._hubDisconnectedAt = this._hubDisconnectedAt || Date.now();
        store.updateHubStatus({ connected: false, reconnectAttempts: this._hubReconnectAttempts });
        this._notifyParentHubStatus(false, cleanBase);
        store.emit('connection_changed');
        if (!this._hubManualDisconnect && store.state.settings.mode === 'hub') {
          const waitMs = this._hubReconnectDelayMs;
          this._hubReconnectDelayMs = Math.min(5000, Math.round(waitMs * 1.5));
          this._hubReconnectTimer = setTimeout(() => {
            if (!this._hubManualDisconnect && store.state.settings.mode === 'hub') {
              this._connectHub(cleanBase);
            }
          }, waitMs);
        }
      };
    } catch (err) {
      this._log(`⚠️ Hub-Verbindung fehlgeschlagen: ${err.message}`, 'warn');
    }
  }

  _handleHubMessage(msg) {
    if (!msg || !msg.type) return;

    if (msg.type === 'hub_status') {
      const wasFault = Boolean(store.hubStatus.railFault);
      const isFault = Boolean(msg.rail?.fault ?? msg.railFault);
      store.updateHubStatus({
        connected: true,
        apMode: Boolean(msg.apMode ?? store.hubStatus.apMode),
        ip: msg.ip ?? store.hubStatus.ip,
        mdns: msg.mdns ?? store.hubStatus.mdns,
        railEnabled: msg.rail ? Boolean(msg.rail.enabled) : (msg.railEnabled ?? store.hubStatus.railEnabled),
        railReason: msg.rail?.reason ?? store.hubStatus.railReason,
        railFault: isFault,
        railVoltageV: Number(msg.rail?.voltageV ?? msg.railVoltageV ?? store.hubStatus.railVoltageV) || 0,
        railCurrentMa: Number(msg.rail?.currentMa ?? msg.railCurrentMa ?? store.hubStatus.railCurrentMa) || 0,
        displaySleeping: msg.display ? Boolean(msg.display.sleeping) : store.hubStatus.displaySleeping,
        displayScreen: msg.display?.screen ?? store.hubStatus.displayScreen,
        pairing: msg.pairing || store.hubStatus.pairing,
        chargingTrainId: msg.chargingTrainId ?? store.hubStatus.chargingTrainId,
        hubTime: msg.hubTime ?? store.hubStatus.hubTime,
        timeSynced: Boolean(msg.timeSynced ?? store.hubStatus.timeSynced),
        autoPhase: msg.autoPhase ?? store.hubStatus.autoPhase,
        autoSummary: msg.autoSummary ?? store.hubStatus.autoSummary,
        chargerSlotTrainId: msg.chargerSlotTrainId ?? null,
      });
      if (msg.schedule && typeof msg.schedule === 'object' && Array.isArray(msg.schedule.windows)) {
        const cur = store.state.settings.schedule;
        const incoming = JSON.stringify(msg.schedule);
        if (this._lastHubScheduleJson !== incoming) {
          this._lastHubScheduleJson = incoming;
          if (!cur || !this._hubSchedDirty) {
            store.state.settings.schedule = {
              ...(cur || {}),
              ...msg.schedule,
            };
          }
        }
      }
      if (msg.sleep && typeof msg.sleep === 'object') {
        const curS = store.state.settings.sleep;
        const incomingS = JSON.stringify(msg.sleep);
        if (this._lastHubSleepJson !== incomingS) {
          this._lastHubSleepJson = incomingS;
          if (!curS || !this._hubSleepDirty) {
            store.state.settings.sleep = {
              ...(curS || {}),
              ...msg.sleep,
            };
          }
        }
      }
      if (isFault && !wasFault) {
        this._log('⚠️ KURZSCHLUSS auf der Ladeschiene! 5V wurde automatisch abgeschaltet.', 'danger');
      } else if (!isFault && wasFault) {
        this._log('✅ Ladeschiene wieder freigegeben (5V aktiv).', 'ok');
      }
      if (typeof msg.railwayPower === 'boolean' && msg.railwayPower !== (store.state.settings.railwayPower !== false)) {
        this.set_railway_power(msg.railwayPower, { fromHardware: true });
      }
      if (typeof msg.autoMode === 'boolean' && msg.autoMode !== Boolean(store.state.settings.autoMode)) {
        this.set_auto_mode(msg.autoMode, { fromHardware: true });
      }
      return;
    }

    if (msg.type === 'train_paired') {
      const id = msg.trainId || `train_${store.state.trains.length + 1}`;
      const prefix = msg.entityPrefix || `lok_${store.state.trains.length + 1}`;
      const name = msg.name || `Lok #${store.state.trains.length + 1}`;
      const mask = Number(msg.featuresMask ?? 0x0f);
      let existing = store.state.trains.find((t) => t.id === id || t.entityPrefix === prefix);
      if (!existing) {
        const startTile = store.state.track.tiles.find((t) => t.type === 'charger') || store.state.track.tiles[0];
        existing = {
          id,
          name,
          type: msg.model || 'coal_steam',
          color: ['#D84B55', '#4A7A9B', '#2FB36D', '#E69A1E'][store.state.trains.length % 4],
          entityPrefix: prefix,
          esphomeUrl: '',
          enabled: true,
          maxCmPerSec: 28,
          physicsModel: createDefaultPhysicsModel(28),
          features: {
            steam: Boolean(mask & 1),
            light: Boolean(mask & 2),
            sound: Boolean(mask & 4),
            battery: Boolean(mask & 8),
          },
          runtimeState: {
            online: false,
            sleeping: false,
            speed: 0,
            actualCmPerSec: 0,
            predictedCmPerSec: 0,
            currentGradePct: 0,
            direction: 1,
            routingMode: 'auto',
            targetTileId: '',
            holdReason: null,
            steamMode: (mask & 1) ? 'sync' : 'off',
            lightOn: Boolean(mask & 2),
            lightEffect: 'Warmes Fahrlicht',
            lightBrightness: 85,
            cabinLightOn: false,
            cabinLightEffect: 'Kesselfeuer',
            soundOn: false,
            hornSound: 'Dampfpfeife',
            soundVolume: 60,
            returnToCharge: false,
            batteryPct: 85,
            batteryVoltage: 4.02,
            isCharging: true,
            lastRfidUid: startTile?.rfidUid || null,
            lastRfidTileId: startTile?.id || null,
            lastRfidTime: null,
            position: {
              tileId: startTile?.id || null,
              entryPort: PORT.W,
              exitPort: PORT.E,
              progress: 0.5,
            },
            visualOffset: { x: 0, y: 0 },
          },
        };
        store.state.trains.push(existing);
      }
      store.state.selectedTrainId = existing.id;
      store.saveNow();
      store.emit('trains_changed');
      this._log(`🎉 Neuer Zug „${name}“ (${prefix}) automatisch gekoppelt!`, 'ok');
      return;
    }

    if (msg.type === 'train_telemetry') {
      const train =
        store.state.trains.find((t) => t.id === msg.trainId) ||
        store.state.trains.find((t) => t.entityPrefix === msg.entityPrefix);
      if (!train) return;
      const rt = train.runtimeState;
      if (typeof msg.online === 'boolean') this._setTrainOnline(train, msg.online, false);
      if (msg.batteryVoltage !== undefined && msg.batteryVoltage !== null) {
        this.handleIncomingBattery(train.id, msg.batteryVoltage);
      }
      if (typeof msg.isCharging === 'boolean') {
        this.handleIncomingCharging(train.id, msg.isCharging);
      }
      if (typeof msg.sleeping === 'boolean') {
        rt.sleeping = msg.sleeping;
      }
      if (typeof msg.speed === 'number') {
        rt.speed = Math.max(0, Math.min(100, Math.round(msg.speed)));
      }
      if (msg.direction !== undefined) {
        rt.direction =
          msg.direction === 'forward' || msg.direction === 1
            ? 1
            : msg.direction === 'reverse' || msg.direction === -1
            ? -1
            : 0;
      }
      if (typeof msg.lightOn === 'boolean') rt.lightOn = msg.lightOn;
      if (msg.steamMode) rt.steamMode = msg.steamMode;
      if (typeof msg.holdReason === 'string') {
        rt.holdReason = msg.holdReason || null;
      }
      if (msg.currentTileId && rt.position) {
        rt.position.tileId = msg.currentTileId;
      }
      if (typeof msg.lastRfidUid === 'string' && msg.lastRfidUid.length > 3 && rt.lastRfidUid !== msg.lastRfidUid) {
        rt.lastRfidUid = msg.lastRfidUid;
        const matched = (store.state.track.tiles || []).find(
          (tl) => (tl.rfidUid || '').toUpperCase() === msg.lastRfidUid.toUpperCase()
        );
        if (matched) {
          rt.lastRfidTileId = matched.id;
          if (!rt.position) rt.position = { tileId: matched.id, fromPort: 0, toPort: 1, progress: 0.5 };
          else rt.position.tileId = matched.id;
        }
      }
      store.emit('trains_changed');
      return;
    }

    if (msg.type === 'rfid_scan') {
      const train =
        store.state.trains.find((t) => t.id === msg.trainId) ||
        store.state.trains.find((t) => t.entityPrefix === msg.entityPrefix) ||
        store.getSelectedTrain();
      if (train && msg.uid) {
        this.handleIncomingRfid(train.id, msg.uid);
      }
      return;
    }

    if (msg.type === 'bridge_state') {
      this.handleIncomingBridgeClosed(Boolean(msg.closed));
      return;
    }

    if (msg.type === 'track_element_state') {
      const tile = (store.state.track.tiles || []).find((t) => t.id === msg.tileId);
      if (!tile) return;
      if (!tile.state) tile.state = {};
      if (TILE_CATALOG[tile.type]?.isSwitch && msg.branch) {
        const confirmed = msg.branch === 'diverge' ? 'diverge' : 'straight';
        tile.state.branch = confirmed;
        tile.state.confirmedBranch = confirmed;
        tile.state.pendingBranch = null;
        tile.state.pendingSinceMs = 0;
        for (const tr of store.state.trains) {
          if (tr.runtimeState.position?.tileId === tile.id) {
            tr.runtimeState.position.exitPort = resolveExitPort(tile, tr.runtimeState.position.entryPort);
          }
        }
      } else if (isGateTile(tile) && typeof msg.active === 'boolean') {
        tile.state.active = msg.active;
      }
      store.emit('track_changed');
    }
  }

  async _sendHubCommand(payload) {
    if (this.hubSocket && this.hubSocket.readyState === WebSocket.OPEN) {
      try {
        this.hubSocket.send(JSON.stringify(payload));
        return;
      } catch (_) {}
    }
    const base = (this.hubBaseUrl || store.state.settings.hubUrl || '').replace(/\/+$/, '');
    if (!base) return;
    try {
      await fetch(`${base}/api/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      console.warn('Hub-Befehl fehlgeschlagen:', err);
    }
  }

  async resetRailFault() {
    const base = (this.hubBaseUrl || store.state.settings.hubUrl || window.location.origin).replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/api/hub/rail/reset`, { method: 'POST' });
      if (res.ok) {
        store.updateHubStatus({ railFault: false, railEnabled: false, railReason: 'standby' });
        this._log('\u2705 Kurzschluss zur\u00fcckgesetzt \u2013 Schiene im sicheren 0V-Standby.', 'ok');
        return true;
      }
    } catch (err) {
      this._log(`\u26a0\ufe0f Schienen-Reset fehlgeschlagen: ${err.message}`, 'warn');
    }
    return false;
  }

  async wakeChargingRail() {
    const base = (this.hubBaseUrl || store.state.settings.hubUrl || window.location.origin).replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/api/hub/rail/wake`, { method: 'POST' });
      if (res.ok) {
        store.updateHubStatus({ railEnabled: true, railReason: 'manual_wake' });
        this._log('\u26a1 Ladeschiene f\u00fcr 30s auf 5V geweckt (bleibt an solange Ladestrom flie\u00dft).', 'ok');
        return true;
      }
    } catch (err) {
      this._log(`\u26a0\ufe0f 5V-Wecken fehlgeschlagen: ${err.message}`, 'warn');
    }
    return false;
  }

  async disableChargingRail() {
    const base = (this.hubBaseUrl || store.state.settings.hubUrl || window.location.origin).replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/api/hub/rail/off`, { method: 'POST' });
      if (res.ok) {
        store.updateHubStatus({ railEnabled: false, railReason: 'standby' });
        this._log('\u23f9 Ladeschiene abgeschaltet (0V sicher).', 'info');
        return true;
      }
    } catch (err) {
      this._log(`\u26a0\ufe0f Abschalten fehlgeschlagen: ${err.message}`, 'warn');
    }
    return false;
  }

  async setHubDisplay(opts = {}) {
    const base = (this.hubBaseUrl || store.state.settings.hubUrl || window.location.origin).replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/api/hub/display`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts),
      });
      if (res.ok) {
        const data = await res.json();
        store.updateHubStatus({
          displaySleeping: Boolean(data.sleeping),
          displayScreen: data.screen || store.hubStatus.displayScreen,
        });
        return true;
      }
    } catch (err) {
      this._log(`⚠️ Display-Steuerung fehlgeschlagen: ${err.message}`, 'warn');
    }
    return false;
  }

  async sendHubSleepConfig(sleepObj) {
    if (!sleepObj) return false;
    this._hubSleepDirty = true;
    setTimeout(() => { this._hubSleepDirty = false; }, 3000);
    const payload = { type: 'set_sleep', sleep: sleepObj };
    if (this.hubSocket && this.hubSocket.readyState === WebSocket.OPEN) {
      try {
        this.hubSocket.send(JSON.stringify(payload));
        return true;
      } catch (_) {}
    }
    const base = (this.hubBaseUrl || store.state.settings.hubUrl || '').replace(/\/+$/, '');
    if (!base) return false;
    try {
      const res = await fetch(`${base}/api/hub/sleep`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sleepObj),
      });
      return res.ok;
    } catch (_) {
      return false;
    }
  }

  async wakeHubTrains() {
    const base = (this.hubBaseUrl || store.state.settings.hubUrl || window.location.origin).replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/api/hub/trains/wake`, { method: 'POST' });
      if (res.ok) {
        for (const t of store.state.trains) {
          t.runtimeState.sleeping = false;
        }
        store.emit('trains_changed');
        this._log('☀️ Wecksignal an alle schlafenden Züge gesendet!', 'ok');
        return true;
      }
    } catch (err) {
      this._log(`⚠️ Züge wecken fehlgeschlagen: ${err.message}`, 'warn');
    }
    return false;
  }

  uploadHubOta(file, target = 'firmware', password = '', onProgress = null) {
    const base = (this.hubBaseUrl || store.state.settings.hubUrl || window.location.origin).replace(/\/+$/, '');
    const endpoint = target === 'fs' ? '/api/hub/ota-fs' : '/api/hub/ota';
    return new Promise((resolve, reject) => {
      const formData = new FormData();
      formData.append('update', file, file.name);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${base}${endpoint}`, true);
      xhr.setRequestHeader('X-OTA-Password', password || '');
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && typeof onProgress === 'function') {
          onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          this._hubWifiRebooting = true;
          resolve(true);
        } else {
          let errMsg = `HTTP ${xhr.status}`;
          try {
            const j = JSON.parse(xhr.responseText);
            if (j?.error) errMsg = j.error;
          } catch (_) {}
          reject(new Error(errMsg));
        }
      };
      xhr.onerror = () => reject(new Error('Netzwerkfehler beim OTA-Upload'));
      xhr.send(formData);
    });
  }

  async startTrainPairing() {
    const base = (this.hubBaseUrl || store.state.settings.hubUrl || window.location.origin).replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/api/hub/pair/start`, { method: 'POST' });
      if (res.ok) {
        store.updateHubStatus({ pairing: { ...store.hubStatus.pairing, active: true, remainingSec: 60 } });
        this._log('🔗 Kopplungsmodus aktiv (60s) – neuen Zug jetzt auf das Ladegleis stellen!', 'ok');
        return true;
      }
    } catch (err) {
      this._log(`⚠️ Kopplung konnte nicht gestartet werden: ${err.message}`, 'warn');
    }
    return false;
  }

  async stopTrainPairing() {
    const base = (this.hubBaseUrl || store.state.settings.hubUrl || window.location.origin).replace(/\/+$/, '');
    try {
      await fetch(`${base}/api/hub/pair/stop`, { method: 'POST' });
      store.updateHubStatus({ pairing: { ...store.hubStatus.pairing, active: false, remainingSec: 0 } });
      return true;
    } catch (_) {
      return false;
    }
  }

  async sendHubSchedule(scheduleObj) {
    if (!scheduleObj) return false;
    this._hubSchedDirty = true;
    setTimeout(() => { this._hubSchedDirty = false; }, 3000);
    const payload = { type: 'set_schedule', schedule: scheduleObj };
    if (this.hubSocket && this.hubSocket.readyState === WebSocket.OPEN) {
      try {
        this.hubSocket.send(JSON.stringify(payload));
        return true;
      } catch (_) {}
    }
    const base = (this.hubBaseUrl || store.state.settings.hubUrl || '').replace(/\/+$/, '');
    if (!base) return false;
    try {
      const res = await fetch(`${base}/api/hub/schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(scheduleObj),
      });
      return res.ok;
    } catch (_) {
      return false;
    }
  }

  async scanHubWifi() {
    const base = (this.hubBaseUrl || store.state.settings.hubUrl || window.location.origin).replace(/\/+$/, '');
    const res = await fetch(`${base}/api/hub/wifi/scan`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return Array.isArray(data?.networks) ? data.networks : [];
  }

  async saveHubWifi(ssid, password) {
    const base = (this.hubBaseUrl || store.state.settings.hubUrl || window.location.origin).replace(/\/+$/, '');
    const res = await fetch(`${base}/api/hub/wifi`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ssid: String(ssid || '').trim(), password: String(password || '') }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    this._hubWifiRebooting = true;
    return await res.json();
  }

  syncStateToHub(stateObj) {
    if (store.state.settings.mode !== 'hub') return;
    const base = (this.hubBaseUrl || store.state.settings.hubUrl || '').replace(/\/+$/, '');
    if (!base) return;
    if (this._hubStateSyncTimer) clearTimeout(this._hubStateSyncTimer);
    this._hubStateSyncTimer = setTimeout(async () => {
      try {
        // Strip any legacy HA token before persisting to Hub flash
        const copy = JSON.parse(JSON.stringify(stateObj));
        if (copy.settings) {
          copy.settings.haToken = '';
        }
        await fetch(`${base}/api/state`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(copy),
        });
      } catch (_) {}
    }, 1500);
  }
}

export const hardware = new HardwareBridge();
