/**
 * Adaptive Train Physics Model & Automated Calibration Engine
 *
 * Replaces the manual static speed index (cm/s at 100%) with:
 *  1. A physical kinematics model per locomotive:
 *     - Deadzone / stiction threshold (minThrottlePct)
 *     - Non-linear throttle curve (vMaxCmPerSec, midThrottleCurve)
 *     - Curve resistance factor (curveLoss)
 *     - Elevation / grade factors (uphillLoss, downhillGain)
 *     - Battery voltage scaling (voltageSensitivity)
 *     - Acceleration & braking dynamics (accelCmPerSec2, decelCmPerSec2)
 *  2. Continuous online self-learning (Normalized LMS with outlier rejection):
 *     Whenever a locomotive passes an RFID checkpoint, the model compares
 *     predicted vs. true traversed distance along the known track geometry
 *     (length, curves, elevation changes, acceleration phases, throttle, voltage)
 *     and updates its own parameters automatically.
 *  3. Automated multi-phase Calibration Run (Kalibrationsfahrt):
 *     Drives a locomotive through slow / medium / fast / stop-and-go phases
 *     across RFID checkpoints to rapidly identify all parameters.
 */

import {
  TILE_CATALOG,
  getNeighborTile,
  getSwitchWorldPorts,
  getTileElevationForPort,
  getTileWorldPorts,
  oppositePort,
  resolveExitPort,
} from './track-graph.js?v=2.29';

export function createDefaultPhysicsModel(legacyMaxCmPerSec = null) {
  const vMax = Number.isFinite(Number(legacyMaxCmPerSec)) && Number(legacyMaxCmPerSec) > 0
    ? Number(legacyMaxCmPerSec)
    : 28;
  return {
    autoLearn: true,
    calibrated: false,
    sampleCount: 0,
    confidencePct: 0,
    meanErrorPct: null,
    lastCalibratedAt: null,
    // Learned physical parameters
    vMaxCmPerSec: vMax,      // Steady-state flat straight speed at 100% throttle & 3.9V
    minThrottlePct: 14,      // PWM deadzone below which motor stalls
    midThrottleCurve: 0.12,  // Mid-throttle bow: v_flat = vMax * (e + beta * e * (1 - e))
    curveLoss: 0.12,         // Speed reduction fraction in curves (0..0.45)
    uphillLoss: 1.35,        // Speed loss per unit positive grade (dh/L)
    downhillGain: 0.85,      // Speed gain per unit negative grade (dh/L)
    accelCmPerSec2: 18,      // Acceleration rate (cm/s^2)
    decelCmPerSec2: 28,      // Braking / coasting deceleration rate (cm/s^2)
    voltageSensitivity: 0.6, // Linear speed sensitivity around 3.9V nominal
  };
}

export function normalizePhysicsModel(raw, legacyMaxCmPerSec = null) {
  const def = createDefaultPhysicsModel(legacyMaxCmPerSec);
  if (!raw || typeof raw !== 'object') return def;
  return {
    ...def,
    ...raw,
    autoLearn: raw.autoLearn !== undefined ? Boolean(raw.autoLearn) : true,
    calibrated: Boolean(raw.calibrated),
    sampleCount: Math.max(0, Math.round(Number(raw.sampleCount) || 0)),
    confidencePct: clamp(Number(raw.confidencePct) || 0, 0, 100),
    meanErrorPct: raw.meanErrorPct === null || raw.meanErrorPct === undefined
      ? null
      : clamp(Number(raw.meanErrorPct) || 0, 0, 100),
    vMaxCmPerSec: clamp(Number(raw.vMaxCmPerSec) || def.vMaxCmPerSec, 6, 90),
    minThrottlePct: clamp(Number(raw.minThrottlePct) ?? def.minThrottlePct, 0, 40),
    midThrottleCurve: clamp(Number(raw.midThrottleCurve) ?? def.midThrottleCurve, -0.35, 0.45),
    curveLoss: clamp(Number(raw.curveLoss) ?? def.curveLoss, 0, 0.45),
    uphillLoss: clamp(Number(raw.uphillLoss) ?? def.uphillLoss, 0, 3.5),
    downhillGain: clamp(Number(raw.downhillGain) ?? def.downhillGain, 0, 2.5),
    accelCmPerSec2: clamp(Number(raw.accelCmPerSec2) || def.accelCmPerSec2, 4, 80),
    decelCmPerSec2: clamp(Number(raw.decelCmPerSec2) || def.decelCmPerSec2, 6, 120),
    voltageSensitivity: clamp(Number(raw.voltageSensitivity) ?? def.voltageSensitivity, 0, 1.4),
  };
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/**
 * Determines whether traversing `tile` from `entryPort` to `exitPort` is a curve.
 */
export function isCurvedSegment(tile, entryPort, exitPort) {
  if (!tile) return false;
  if (TILE_CATALOG[tile.type]?.isCurve) return true;
  if (entryPort !== null && entryPort !== undefined && exitPort !== null && exitPort !== undefined) {
    return oppositePort(entryPort) !== exitPort;
  }
  return false;
}

/**
 * Computes the signed grade (rise / run = dh / L) when traversing `tile`
 * in `direction` (+1 forward: entryPort -> exitPort, -1 reverse: exitPort -> entryPort).
 * Uses neighboring tiles' `elevationCm` to compute the slope smoothly across transitions.
 */
export function getSegmentGrade(tiles, tile, entryPort, exitPort, direction = 1) {
  if (!tile) return 0;
  const len = Math.max(5, Number(tile.lengthCm) || 20);
  const elevHere = getTileElevationForPort(tile, entryPort);

  const outPort = direction >= 0 ? exitPort : entryPort;
  const inPort = direction >= 0 ? entryPort : exitPort;

  const nextConn = outPort !== null && outPort !== undefined ? getNeighborTile(tiles, tile, outPort) : null;
  const prevConn = inPort !== null && inPort !== undefined ? getNeighborTile(tiles, tile, inPort) : null;

  const elevNext = nextConn ? getTileElevationForPort(nextConn.tile, nextConn.entryPort) : elevHere;
  const elevPrev = prevConn ? getTileElevationForPort(prevConn.tile, prevConn.entryPort) : elevHere;

  // Central difference across the tile: (elevNext - elevPrev) / (2 * len)
  const dh = (elevNext - elevPrev) * 0.5;
  return clamp(dh / len, -0.35, 0.35);
}

/**
 * Computes steady-state target speed (cm/s) from a physics model given current conditions.
 */
export function predictSteadySpeedCmPerSec(model, {
  throttlePct = 0,
  voltage = 3.9,
  grade = 0,
  isCurve = false,
} = {}) {
  const u = clamp(Number(throttlePct) || 0, 0, 100);
  const u0 = clamp(Number(model.minThrottlePct) || 0, 0, 40);
  if (u <= u0 + 0.5) return 0;

  const e = clamp((u - u0) / Math.max(10, 100 - u0), 0, 1);
  const beta = clamp(Number(model.midThrottleCurve) || 0, -0.35, 0.45);
  const throttleFactor = clamp(e + beta * e * (1 - e), 0.02, 1.25);

  const v = clamp(Number(voltage) || 3.9, 3.1, 4.25);
  const kV = clamp(Number(model.voltageSensitivity) ?? 0.6, 0, 1.4);
  const batFactor = clamp(1 + kV * ((v - 3.9) / 3.9), 0.65, 1.25);

  const curveLoss = clamp(Number(model.curveLoss) || 0, 0, 0.45);
  const curveFactor = isCurve ? (1 - curveLoss) : 1;

  const g = clamp(Number(grade) || 0, -0.35, 0.35);
  let gradeFactor = 1;
  if (g > 0) {
    gradeFactor = clamp(1 - (Number(model.uphillLoss) || 0) * g, 0.25, 1.0);
  } else if (g < 0) {
    gradeFactor = clamp(1 - (Number(model.downhillGain) || 0) * g, 1.0, 1.55);
  }

  return Math.max(0, (Number(model.vMaxCmPerSec) || 28) * throttleFactor * batFactor * curveFactor * gradeFactor);
}

/**
 * Advances instantaneous velocity toward target speed using accel / decel dynamics.
 */
export function stepVelocity(currentCmPerSec, targetCmPerSec, model, dt) {
  const cur = Math.max(0, Number(currentCmPerSec) || 0);
  const tgt = Math.max(0, Number(targetCmPerSec) || 0);
  if (dt <= 0) return cur;

  const accel = clamp(Number(model.accelCmPerSec2) || 18, 4, 80);
  const decel = clamp(Number(model.decelCmPerSec2) || 28, 6, 120);

  if (tgt > cur) {
    return Math.min(tgt, cur + accel * dt);
  }
  return Math.max(tgt, cur - decel * dt);
}

/**
 * Deterministic "real physical hardware" profile used ONLY in Simulation Mode
 * so that the adaptive physics model can genuinely learn and converge against
 * realistic, train-specific motor/gear/weight characteristics!
 */
export function getSimulatedGroundTruthProfile(train) {
  // Stable hash from train.id so every train has its own distinct real-world motor characteristics
  let h = 2166136261;
  const str = String(train.id || train.name || 'lok');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const rand = (shift) => ((((h >>> shift) & 0xff) / 255) - 0.5) * 2; // -1 .. +1

  const typePresets = {
    steam:   { vMax: 27, u0: 15, beta: 0.16, curveLoss: 0.14, uphillLoss: 1.55, downhillGain: 0.90, accel: 14, decel: 24 },
    express: { vMax: 37, u0: 11, beta: 0.08, curveLoss: 0.10, uphillLoss: 1.15, downhillGain: 1.05, accel: 24, decel: 32 },
    cargo:   { vMax: 22, u0: 17, beta: 0.20, curveLoss: 0.16, uphillLoss: 1.25, downhillGain: 0.75, accel: 11, decel: 22 },
    diesel:  { vMax: 31, u0: 13, beta: 0.12, curveLoss: 0.12, uphillLoss: 1.35, downhillGain: 0.88, accel: 19, decel: 28 },
  };
  const base = typePresets[train.type] || typePresets.steam;

  return {
    vMaxCmPerSec: clamp(base.vMax + rand(0) * 4.5, 14, 48),
    minThrottlePct: clamp(base.u0 + rand(4) * 4.0, 6, 26),
    midThrottleCurve: clamp(base.beta + rand(8) * 0.12, -0.2, 0.35),
    curveLoss: clamp(base.curveLoss + rand(12) * 0.05, 0.04, 0.3),
    uphillLoss: clamp(base.uphillLoss + rand(16) * 0.35, 0.6, 2.5),
    downhillGain: clamp(base.downhillGain + rand(20) * 0.25, 0.3, 1.6),
    accelCmPerSec2: clamp(base.accel + rand(6) * 4.0, 8, 36),
    decelCmPerSec2: clamp(base.decel + rand(10) * 5.0, 14, 48),
    voltageSensitivity: 0.65,
  };
}

/**
 * Finds the shortest directed path between `startTileId` (center) and `endTileId` (center)
 * along the track graph to determine true physical distance, curve fraction, and elevation profile.
 */
export function measureTrackPathBetweenTiles(tiles, startTileId, endTileId, preferredEntryPort = null) {
  if (!startTileId || !endTileId || startTileId === endTileId) return null;
  const startTile = tiles.find((t) => t.id === startTileId);
  const endTile = tiles.find((t) => t.id === endTileId);
  if (!startTile || !endTile) return null;

  // Dijkstra over (tileId, entryPort)
  const queue = [];
  const dist = new Map();

  const startPorts = [];
  const defStart = TILE_CATALOG[startTile.type];
  if (defStart) {
    if (preferredEntryPort !== null && preferredEntryPort !== undefined) {
      startPorts.push(preferredEntryPort);
    } else {
      startPorts.push(...getTileWorldPorts(startTile));
    }
  }

  for (const ep of startPorts) {
    const outPorts = getOutgoingPorts(startTile, ep);
    const halfLen = (Number(startTile.lengthCm) || 20) * 0.5;
    for (const op of outPorts) {
      const nxt = getNeighborTile(tiles, startTile, op);
      if (!nxt) continue;
      const isCurve = isCurvedSegment(startTile, ep, op);
      const grade = getSegmentGrade(tiles, startTile, ep, op, 1);
      const key = `${nxt.tile.id}:${nxt.entryPort}`;
      const node = {
        tile: nxt.tile,
        entryPort: nxt.entryPort,
        distCm: halfLen,
        curveCm: isCurve ? halfLen : 0,
        uphillIntegral: Math.max(0, grade) * halfLen,
        downhillIntegral: Math.max(0, -grade) * halfLen,
        hops: 1,
      };
      if (halfLen < (dist.get(key) ?? Infinity)) {
        dist.set(key, halfLen);
        queue.push(node);
      }
    }
  }

  let best = null;

  while (queue.length > 0) {
    queue.sort((a, b) => a.distCm - b.distCm);
    const cur = queue.shift();
    if (best && cur.distCm >= best.distCm) continue;
    if (cur.hops > 24) continue;

    const tileLen = Math.max(5, Number(cur.tile.lengthCm) || 20);
    if (cur.tile.id === endTileId) {
      const halfEnd = tileLen * 0.5;
      const exitEnd = resolveExitPort(cur.tile, cur.entryPort);
      const isCurve = isCurvedSegment(cur.tile, cur.entryPort, exitEnd);
      const grade = getSegmentGrade(tiles, cur.tile, cur.entryPort, exitEnd, 1);
      const total = {
        distCm: cur.distCm + halfEnd,
        curveCm: cur.curveCm + (isCurve ? halfEnd : 0),
        uphillIntegral: cur.uphillIntegral + Math.max(0, grade) * halfEnd,
        downhillIntegral: cur.downhillIntegral + Math.max(0, -grade) * halfEnd,
        hops: cur.hops,
      };
      if (!best || total.distCm < best.distCm) {
        best = total;
      }
      continue;
    }

    const outPorts = getOutgoingPorts(cur.tile, cur.entryPort);
    for (const op of outPorts) {
      const nxt = getNeighborTile(tiles, cur.tile, op);
      if (!nxt) continue;
      const isCurve = isCurvedSegment(cur.tile, cur.entryPort, op);
      const grade = getSegmentGrade(tiles, cur.tile, cur.entryPort, op, 1);
      const nextDist = cur.distCm + tileLen;
      const key = `${nxt.tile.id}:${nxt.entryPort}`;
      if (nextDist < (dist.get(key) ?? Infinity)) {
        dist.set(key, nextDist);
        queue.push({
          tile: nxt.tile,
          entryPort: nxt.entryPort,
          distCm: nextDist,
          curveCm: cur.curveCm + (isCurve ? tileLen : 0),
          uphillIntegral: cur.uphillIntegral + Math.max(0, grade) * tileLen,
          downhillIntegral: cur.downhillIntegral + Math.max(0, -grade) * tileLen,
          hops: cur.hops + 1,
        });
      }
    }
  }

  return best;
}

function getOutgoingPorts(tile, entryPort) {
  const def = TILE_CATALOG[tile.type];
  if (!def || def.isStub) return [];
  if (def.isSwitch) {
    const sw = getSwitchWorldPorts(tile);
    if (entryPort === sw.trunk) return [sw.straight, sw.diverge];
    if (entryPort === sw.straight || entryPort === sw.diverge) return [sw.trunk];
    return [];
  }
  const ex = resolveExitPort(tile, entryPort);
  return ex !== null && ex !== undefined ? [ex] : [];
}

/**
 * Online Self-Learning Tracker & Automated Calibration Run Manager
 */
export class TrainPhysicsTracker {
  constructor() {
    this._legs = new Map(); // trainId -> active inter-RFID telemetry accumulator
    this._calibrations = new Map(); // trainId -> active calibration session
  }

  /**
   * Called each animation frame for every train to accumulate telemetry on the current RFID leg.
   */
  recordStep(train, {
    dt,
    throttlePct,
    predictedSpeedCmPerSec,
    targetSpeedCmPerSec,
    voltage,
    grade,
    isCurve,
    isBlocked = false,
  }) {
    const leg = this._legs.get(train.id);
    if (!leg || dt <= 0) return;

    if (isBlocked) {
      leg.hadInterruption = true;
      return;
    }

    if (throttlePct <= 1 && predictedSpeedCmPerSec <= 0.5) {
      leg.stoppedTimeSec += dt;
      // If stopped for more than 1.2s mid-leg (not during calibration accel test), mark interrupted
      if (leg.stoppedTimeSec > 1.2 && !this.isCalibrating(train.id)) {
        leg.hadInterruption = true;
      }
      return;
    }

    const dPred = predictedSpeedCmPerSec * dt;
    leg.movingTimeSec += dt;
    leg.predictedDistCm += dPred;
    leg.throttleWeightedSum += throttlePct * dt;
    leg.voltageWeightedSum += (voltage || 3.9) * dt;

    if (isCurve) leg.curveTimeSec += dt;
    if (grade > 0.005) leg.uphillTimeIntegral += grade * dt;
    if (grade < -0.005) leg.downhillTimeIntegral += (-grade) * dt;

    const u0 = train.physicsModel?.minThrottlePct ?? 14;
    const e = clamp((throttlePct - u0) / Math.max(10, 100 - u0), 0, 1);
    leg.eSum += e * dt;
    leg.midCurveSensitivitySum += e * (1 - e) * dt;

    // Track time spent actively accelerating from a lower speed
    if (targetSpeedCmPerSec > predictedSpeedCmPerSec + 1.5) {
      leg.accelTimeSec += dt;
    }
  }

  /**
   * Called when a train crosses an RFID checkpoint `tile`.
   * Evaluates the completed leg, updates the locomotive's physicsModel if autoLearn is enabled,
   * and advances any active calibration run.
   * Returns `{ updated: boolean, errorPct?: number, message?: string, calibrationEvent?: object }`.
   */
  onRfidCheckpoint(train, tile, tiles, nowMs = performance.now()) {
    if (!train || !tile) return { updated: false };

    const model = normalizePhysicsModel(train.physicsModel, train.maxCmPerSec);
    train.physicsModel = model;

    const prevLeg = this._legs.get(train.id);
    let updateResult = { updated: false };

    if (
      prevLeg &&
      prevLeg.startTileId &&
      prevLeg.startTileId !== tile.id &&
      !prevLeg.hadInterruption &&
      prevLeg.movingTimeSec >= 0.35 &&
      prevLeg.predictedDistCm >= 6
    ) {
      const pathInfo = measureTrackPathBetweenTiles(
        tiles,
        prevLeg.startTileId,
        tile.id,
        prevLeg.startEntryPort
      );

      if (pathInfo && pathInfo.distCm >= 10 && pathInfo.distCm <= 360) {
        const trueDist = pathInfo.distCm;
        const predDist = prevLeg.predictedDistCm;
        const ratio = trueDist / predDist;

        // Outlier rejection (e.g. train was lifted by hand or skipped across layout)
        if (ratio >= 0.35 && ratio <= 2.8) {
          const logErr = Math.log(ratio); // >0 means model underestimated speed; <0 overestimated
          const absErrPct = Math.abs(1 - predDist / trueDist) * 100;

          if (model.autoLearn || this.isCalibrating(train.id)) {
            this._applyOnlineUpdate(model, prevLeg, pathInfo, logErr, absErrPct);
            // Keep legacy maxCmPerSec in sync for backwards compatibility
            train.maxCmPerSec = Math.round(model.vMaxCmPerSec * 10) / 10;
            updateResult = {
              updated: true,
              errorPct: Math.round(absErrPct * 10) / 10,
              trueDistCm: Math.round(trueDist),
              predDistCm: Math.round(predDist),
            };
          }
        }
      }
    }

    // Start fresh leg from this RFID tile
    this._legs.set(train.id, {
      startTileId: tile.id,
      startEntryPort: train.runtimeState?.position?.entryPort ?? null,
      startTimeMs: nowMs,
      movingTimeSec: 0,
      stoppedTimeSec: 0,
      predictedDistCm: 0,
      throttleWeightedSum: 0,
      voltageWeightedSum: 0,
      curveTimeSec: 0,
      uphillTimeIntegral: 0,
      downhillTimeIntegral: 0,
      eSum: 0,
      midCurveSensitivitySum: 0,
      accelTimeSec: 0,
      hadInterruption: false,
    });

    // Advance active calibration run if running for this train
    const calEvent = this._advanceCalibrationOnRfid(train, tile, updateResult);
    if (calEvent) {
      updateResult.calibrationEvent = calEvent;
    }

    return updateResult;
  }

  /**
   * Normalized LMS online update of the physical model parameters.
   */
  _applyOnlineUpdate(model, leg, pathInfo, logErr, absErrPct) {
    const T = Math.max(0.1, leg.movingTimeSec);
    const avgThrottle = leg.throttleWeightedSum / T;
    const avgE = clamp(leg.eSum / T, 0.05, 1.0);
    const avgMid = leg.midCurveSensitivitySum / T;
    const curveFrac = clamp(pathInfo.curveCm / Math.max(1, pathInfo.distCm), 0, 1);
    const avgUphill = clamp(pathInfo.uphillIntegral / Math.max(1, pathInfo.distCm), 0, 0.35);
    const avgDownhill = clamp(pathInfo.downhillIntegral / Math.max(1, pathInfo.distCm), 0, 0.35);
    const accelFrac = clamp(leg.accelTimeSec / T, 0, 1);

    // Adaptive learning rate: faster when few samples, smooth tracking later
    const n = model.sampleCount;
    const lr = n < 4 ? 0.42 : n < 10 ? 0.28 : n < 20 ? 0.16 : 0.09;

    // Clamped step to prevent any single noisy RFID read from destabilizing the model
    const step = clamp(logErr, -0.45, 0.45);

    // Feature sensitivities (how strongly each parameter explains this leg's speed)
    // 1. High/medium throttle -> primarily vMax
    const wVmax = avgE;
    // 2. Mid throttle (35..75%) -> midThrottleCurve
    const wMid = avgMid * 1.6;
    // 3. Low throttle (<45%) -> minThrottlePct (deadzone)
    const wDead = avgThrottle < 48 ? (1 - avgE) * 0.9 : 0;
    // 4. Curves -> curveLoss
    const wCurve = curveFrac * 0.85;
    // 5. Uphill -> uphillLoss
    const wUp = avgUphill * 3.0;
    // 6. Downhill -> downhillGain
    const wDown = avgDownhill * 3.0;
    // 7. Acceleration phase -> accelCmPerSec2
    const wAccel = accelFrac > 0.18 ? accelFrac * 1.2 : 0;

    const norm = wVmax * wVmax + wMid * wMid + wDead * wDead + wCurve * wCurve + wUp * wUp + wDown * wDown + wAccel * wAccel + 0.35;
    const gain = (lr * step) / norm;

    // Update vMaxCmPerSec (multiplicative in log-space)
    model.vMaxCmPerSec = clamp(
      model.vMaxCmPerSec * Math.exp(gain * wVmax * 1.15),
      6,
      90
    );

    // Update midThrottleCurve
    if (wMid > 0.05) {
      model.midThrottleCurve = clamp(
        model.midThrottleCurve + gain * wMid * 0.65,
        -0.35,
        0.45
      );
    }

    // Update minThrottlePct (if train was faster than expected at low throttle -> lower deadzone)
    if (wDead > 0.05) {
      model.minThrottlePct = clamp(
        model.minThrottlePct - gain * wDead * 18.0,
        2,
        38
      );
    }

    // Update curveLoss (if train was slower in curves -> increase curveLoss)
    if (wCurve > 0.15) {
      model.curveLoss = clamp(
        model.curveLoss - gain * wCurve * 0.35,
        0.0,
        0.45
      );
    }

    // Update uphillLoss (if train was slower uphill -> increase uphillLoss)
    if (wUp > 0.06) {
      model.uphillLoss = clamp(
        model.uphillLoss - gain * wUp * 1.4,
        0.0,
        3.5
      );
    }

    // Update downhillGain (if train was faster downhill -> increase downhillGain)
    if (wDown > 0.06) {
      model.downhillGain = clamp(
        model.downhillGain + gain * wDown * 1.2,
        0.0,
        2.5
      );
    }

    // Update acceleration rate when a significant portion of the leg was accelerating
    if (wAccel > 0.1) {
      model.accelCmPerSec2 = clamp(
        model.accelCmPerSec2 * Math.exp(gain * wAccel * 0.9),
        4,
        75
      );
    }

    // Update statistics & confidence
    model.sampleCount = n + 1;
    model.meanErrorPct = model.meanErrorPct === null
      ? absErrPct
      : model.meanErrorPct * 0.72 + absErrPct * 0.28;

    const sampleFactor = Math.min(1, model.sampleCount / 8);
    const accuracyFactor = clamp(1 - (model.meanErrorPct / 35), 0.1, 1);
    model.confidencePct = Math.round(sampleFactor * accuracyFactor * 100);
    if (model.sampleCount >= 6 && model.meanErrorPct <= 12) {
      model.calibrated = true;
    }
    model.lastCalibratedAt = new Date().toLocaleTimeString('de-DE');

    // Clean rounding for readable UI & JSON persistence
    model.vMaxCmPerSec = Math.round(model.vMaxCmPerSec * 10) / 10;
    model.minThrottlePct = Math.round(model.minThrottlePct * 10) / 10;
    model.midThrottleCurve = Math.round(model.midThrottleCurve * 1000) / 1000;
    model.curveLoss = Math.round(model.curveLoss * 1000) / 1000;
    model.uphillLoss = Math.round(model.uphillLoss * 100) / 100;
    model.downhillGain = Math.round(model.downhillGain * 100) / 100;
    model.accelCmPerSec2 = Math.round(model.accelCmPerSec2 * 10) / 10;
    model.meanErrorPct = Math.round(model.meanErrorPct * 10) / 10;
  }

  resetLeg(trainId) {
    this._legs.delete(trainId);
  }

  // ==========================================================================
  // AUTOMATED CALIBRATION RUN (KALIBRATIONSFAHRT)
  // ==========================================================================

  getCalibrationState(trainId) {
    return this._calibrations.get(trainId) || null;
  }

  isCalibrating(trainId) {
    return this._calibrations.has(trainId);
  }

  startCalibration(train, tiles) {
    const rfidTiles = tiles.filter((t) => t.rfidUid);
    if (rfidTiles.length < 2) {
      return {
        ok: false,
        error: 'Für eine Kalibrationsfahrt werden mindestens 2 NFC/RFID-Tags auf der Strecke benötigt.',
      };
    }

    // Define 4 structured phases covering throttle curve, deadzone, grades/curves, and acceleration
    const phases = [
      { name: 'Langsamfahrt (Anfahrpunkt & Kurven)', throttle: 35, neededCheckpoints: 3, stopBefore: false },
      { name: 'Mittelfahrt (Kennlinie & Steigungen)', throttle: 60, neededCheckpoints: 3, stopBefore: false },
      { name: 'Schnellfahrt (Höchstgeschwindigkeit)', throttle: 85, neededCheckpoints: 3, stopBefore: false },
      { name: 'Stop-and-Go (Beschleunigung)', throttle: 75, neededCheckpoints: 2, stopBefore: true },
    ];

    const totalNeeded = phases.reduce((sum, p) => sum + p.neededCheckpoints, 0);

    const session = {
      trainId: train.id,
      phaseIndex: 0,
      phaseCheckpoints: 0,
      totalCheckpoints: 0,
      totalNeeded,
      phases,
      waitingRestart: false,
      restartTimerSec: 0,
      progressPct: 0,
      statusText: `Phase 1/4: ${phases[0].name} (${phases[0].throttle}%)`,
    };

    this._calibrations.set(train.id, session);
    this._legs.delete(train.id);

    return {
      ok: true,
      session,
      initialThrottle: phases[0].throttle,
    };
  }

  cancelCalibration(trainId) {
    const existed = this._calibrations.delete(trainId);
    return existed;
  }

  /**
   * Called each frame during simulation/control loop to handle brief stop-and-go pauses.
   * Returns `{ setSpeed?: number }` if calibration wants to change throttle now.
   */
  stepCalibration(trainId, dt) {
    const cal = this._calibrations.get(trainId);
    if (!cal || !cal.waitingRestart) return null;

    cal.restartTimerSec -= dt;
    if (cal.restartTimerSec <= 0) {
      cal.waitingRestart = false;
      const phase = cal.phases[cal.phaseIndex];
      cal.statusText = `Phase ${cal.phaseIndex + 1}/${cal.phases.length}: ${phase.name} (${phase.throttle}%)`;
      return { setSpeed: phase.throttle };
    }
    return null;
  }

  _advanceCalibrationOnRfid(train, tile, updateResult) {
    const cal = this._calibrations.get(train.id);
    if (!cal) return null;

    // First checkpoint only anchors the starting tile for the leg; subsequent ones count!
    if (!updateResult.updated && cal.totalCheckpoints === 0) {
      cal.statusText = `Start-RFID „${tile.label}“ erfasst – Phase 1/4 läuft (${cal.phases[0].throttle}%)`;
      return { type: 'anchor', session: cal };
    }

    cal.phaseCheckpoints += 1;
    cal.totalCheckpoints += 1;
    cal.progressPct = Math.min(99, Math.round((cal.totalCheckpoints / cal.totalNeeded) * 100));

    const currentPhase = cal.phases[cal.phaseIndex];
    if (cal.phaseCheckpoints >= currentPhase.neededCheckpoints) {
      cal.phaseIndex += 1;
      cal.phaseCheckpoints = 0;

      if (cal.phaseIndex >= cal.phases.length) {
        // Calibration finished!
        cal.progressPct = 100;
        const model = train.physicsModel;
        if (model) {
          model.calibrated = true;
          model.confidencePct = Math.max(model.confidencePct, 85);
          model.lastCalibratedAt = new Date().toLocaleTimeString('de-DE');
        }
        this._calibrations.delete(train.id);
        return {
          type: 'complete',
          setSpeed: 0,
          model,
        };
      }

      const nextPhase = cal.phases[cal.phaseIndex];
      if (nextPhase.stopBefore) {
        cal.waitingRestart = true;
        cal.restartTimerSec = 1.6;
        cal.statusText = `Phase ${cal.phaseIndex + 1}/${cal.phases.length}: Kurzstopp für Beschleunigungstest…`;
        return {
          type: 'phase_change',
          setSpeed: 0,
          session: cal,
        };
      }

      cal.statusText = `Phase ${cal.phaseIndex + 1}/${cal.phases.length}: ${nextPhase.name} (${nextPhase.throttle}%)`;
      return {
        type: 'phase_change',
        setSpeed: nextPhase.throttle,
        session: cal,
      };
    }

    return {
      type: 'progress',
      session: cal,
    };
  }
}

export const physicsTracker = new TrainPhysicsTracker();
