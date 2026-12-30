/**
 * Virtual Railway Simulation & Live Interpolation Engine
 * - In 'simulation' mode: simulates realistic movement along the track graph,
 *   fires real RFID events through HardwareBridge, discharges 18650 battery
 *   (extra drain when steam is active!), auto-recharges at charger tiles,
 *   runs 3s on / 5s off interval steam cycles, operates crossing signals,
 *   and enforces Klappbrücke emergency braking.
 * - In 'homeassistant' / 'esphome' mode: smoothly interpolates train position
 *   between RFID checkpoints based on speed & segment length, and gently
 *   decays visualOffset during RFID Snap/Correct!
 */

import { store } from './state.js?v=2.29';
import { hardware, voltageToBatteryPct } from './hardware.js?v=2.29';
import { trainAudio } from './sound.js?v=2.29';
import { TILE_SIZE, advanceAlongTrack, advanceAlongTrackPx, getNeighborTile, isGateTile, resolveExitPort } from './track-graph.js?v=2.29';
import {
  checkClosedCrossingAhead,
  checkCollisionAhead,
  checkUnconfirmedSwitchAhead,
  evaluateSmartSwitch,
} from './dispatcher.js?v=2.29';
import {
  getSegmentGrade,
  getSimulatedGroundTruthProfile,
  isCurvedSegment,
  normalizePhysicsModel,
  physicsTracker,
  predictSteadySpeedCmPerSec,
  stepVelocity,
} from './physics-model.js?v=2.29';

export class RailwaySimulator {
  constructor() {
    this._steamClock = 0; // seconds for 3s on / 5s off interval
    this._syncSteamClock = 0;
    this._chugAccum = 0;
    this._chugBeat = 0;
    this._wasMovingMap = new Map();
    this._telemetryEmitAccum = 0;
    this._lastCrossingState = new Map();
    this._crossingReleaseAt = new Map();
    this._lastChargerActive = new Map();
  }

  /**
   * Called every animation frame with delta time `dt` in seconds (clamped <= 0.1s).
   */
  step(dt) {
    const state = store.state;
    const isSim = state.settings.mode === 'simulation';
    const isHubMode = state.settings.mode === 'hub';
    const tiles = state.track.tiles;

    this._steamClock = (this._steamClock + dt) % 8.0; // 0..3s ON, 3..8s OFF
    this._syncSteamClock = (this._syncSteamClock + dt) % 3.0;
    const intervalPuffing = this._steamClock < 3.0;
    const nowMs = Date.now();

    let trackVisualDirty = false;
    let telemetryDirty = false;
    let anyTrainChugging = false;
    let fastestChugSpeed = 0;
    let loudestChugVol = 60;

    const occupiedTileIds = new Set();
    const chargingTileIds = new Set();

    for (const train of state.trains) {
      const rt = train.runtimeState;

      // 1. Decay visualOffset smoothly for RFID Snap/Correct
      if (rt.visualOffset && (Math.abs(rt.visualOffset.x) > 0.2 || Math.abs(rt.visualOffset.y) > 0.2)) {
        const decay = Math.exp(-9 * dt);
        rt.visualOffset.x *= decay;
        rt.visualOffset.y *= decay;
      } else if (rt.visualOffset) {
        rt.visualOffset.x = 0;
        rt.visualOffset.y = 0;
      }

      // 2. Steam Vaporizer cycling (off | sync | interval | on)
      // In Hardware mode, binary_sensor.<p>_steam_active updates rt.steamPuffing directly;
      // in Simulation mode we simulate exact ESP32 sync timing (driving cadence + horn/brake plumes)!
      if (isSim) {
        const isCurrentlyMoving = rt.speed > 0 && rt.direction !== 0 && !rt.holdReason;
        const wasMoving = Boolean(this._wasMovingMap.get(train.id));
        this._wasMovingMap.set(train.id, isCurrentlyMoving);

        if (wasMoving && !isCurrentlyMoving) {
          // Braking to a stop: synchronized steam release plume + hiss!
          if (train.features?.steam && rt.steamMode === 'sync') {
            rt.steamBurstUntil = Math.max(rt.steamBurstUntil || 0, nowMs + 1200);
          }
          if (train.features?.sound && rt.soundOn) {
            trainAudio.playSteamHiss(rt.soundVolume ?? 60);
          }
        }

        if (train.features?.steam) {
          const burstActive = (rt.steamBurstUntil || 0) > nowMs;
          let shouldPuff = false;
          if (rt.steamMode === 'on') {
            shouldPuff = true;
          } else if (rt.steamMode === 'sync') {
            if (burstActive) {
              shouldPuff = true;
            } else if (isCurrentlyMoving) {
              const spd = Math.max(15, Math.min(100, rt.speed));
              const onSec = 1.65 - (spd / 100) * 0.65; // 1.65s .. 1.00s
              const period = onSec + (1.4 + (spd / 100) * 0.5);
              shouldPuff = (this._syncSteamClock % period) < onSec;
            }
          } else if (rt.steamMode === 'interval') {
            shouldPuff = burstActive || intervalPuffing;
          }
          if (rt.steamPuffing !== shouldPuff) {
            rt.steamPuffing = shouldPuff;
            telemetryDirty = true;
          }
        } else {
          rt.steamPuffing = false;
        }
      }

      // 3. Movement / Path Interpolation + Adaptive Physics Model + Calibration + Automatik
      const calAction = physicsTracker.stepCalibration(train.id, dt);
      if (calAction && calAction.setSpeed !== undefined) {
        hardware.set_speed(train.id, calAction.setSpeed);
      }

      if (!train.physicsModel) {
        train.physicsModel = normalizePhysicsModel(null, train.maxCmPerSec);
      }

      const railwayPower = state.settings.railwayPower !== false;
      const trainEnabled = train.enabled !== false;

      if (!railwayPower) {
        if (rt.holdReason !== 'power_off') {
          rt.holdReason = 'power_off';
          telemetryDirty = true;
        }
      } else if (!trainEnabled) {
        if (rt.holdReason !== 'disabled') {
          rt.holdReason = 'disabled';
          telemetryDirty = true;
        }
      } else {
        if (rt.holdReason === 'power_off' || rt.holdReason === 'disabled') {
          rt.holdReason = null;
          telemetryDirty = true;
        }

        // Automatik Supervisor: start every available enabled train (including after recharging!)
        // In Hub mode the ESP32-C6 Hub is the single authoritative 24/7 dispatcher.
        if (
          !isHubMode &&
          state.settings.autoMode &&
          (isSim || rt.online) &&
          rt.speed === 0 &&
          !rt.holdReason &&
          !rt.waitingForBridge &&
          !physicsTracker.isCalibrating(train.id)
        ) {
          const curTileForAuto = tiles.find((t) => t.id === rt.position?.tileId);
          const lowPct = Math.max(5, Math.min(50, Number(state.settings.lowBatteryPct) || 20));
          const resumePct = Math.max(60, Math.min(100, Number(state.settings.chargeResumePct) || 95));
          const needsChargeHere =
            train.features?.battery &&
            rt.batteryPct < resumePct &&
            (rt.autoChargingTriggered ||
              (curTileForAuto?.type === 'charger' && rt.batteryPct <= lowPct) ||
              (rt.isCharging && rt.batteryPct <= lowPct + 10));
          const batteryTooLow =
            train.features?.battery && rt.batteryVoltage <= 3.22 && !rt.isCharging;
          const cruiseSpeed = Math.max(25, Math.min(95, Number(state.settings.autoCruiseSpeed) || 55));
          const startDir = rt.direction || 1;

          if (
            !needsChargeHere &&
            !batteryTooLow &&
            !hardware._isBlockedByOpenBridge(train, startDir)
          ) {
            rt.routingMode = 'auto';
            rt.isCharging = false;
            rt.direction = startDir;
            rt.speed = cruiseSpeed;
            if (train.features?.battery && rt.batteryPct <= lowPct && state.settings.autoChargeEnabled !== false) {
              rt.returnToCharge = true;
            }
            if (!isSim) {
              const dirName = startDir > 0 ? 'forward' : 'reverse';
              train._lastSentHaDir = dirName;
              hardware._dispatchOutgoing(train, 'set_direction', dirName);
              hardware._dispatchOutgoing(train, 'set_speed', cruiseSpeed);
            }
            hardware._log(`🤖 Automatik startet ${train.name} (${cruiseSpeed}%)`, 'info');
            telemetryDirty = true;
            store.emit('trains_changed');
          }
        }
      }

      const effectiveSpeed = rt.speed;
      const preTile = tiles.find((t) => t.id === rt.position?.tileId);
      const dir = rt.direction;
      const activeDir = dir !== 0 ? dir : (rt.resumeDirAfterHold || 1);
      const segCurve = preTile
        ? isCurvedSegment(preTile, rt.position?.entryPort, rt.position?.exitPort)
        : false;
      const segGrade = preTile
        ? getSegmentGrade(tiles, preTile, rt.position?.entryPort, rt.position?.exitPort, activeDir)
        : 0;
      rt.currentGradePct = Math.round(segGrade * 100);

      const physEnv = {
        throttlePct: effectiveSpeed,
        voltage: rt.batteryVoltage || 3.9,
        grade: segGrade,
        isCurve: segCurve,
      };

      const modelTargetCmPerSec = predictSteadySpeedCmPerSec(train.physicsModel, physEnv);
      let moveCmPerSec = 0;

      const inResumableHold =
        (rt.holdReason === 'train' || rt.holdReason === 'switch' || rt.holdReason === 'crossing') &&
        (effectiveSpeed > 0 || rt.resumeSpeedAfterHold > 0);
      const canMove =
        railwayPower &&
        trainEnabled &&
        (isSim || rt.online) &&
        rt.position?.tileId &&
        ((effectiveSpeed > 0 && dir !== 0) || inResumableHold);

      if (canMove) {
        // 3a. Intelligent Switch Dispatching (3-tile lookahead + real hardware command!)
        // In Hub mode, the Hub executes switch & crossing commands autonomously.
        const switchDecision = !isHubMode ? evaluateSmartSwitch(state, train, activeDir) : null;
        if (switchDecision) {
          const { switchTile, newBranch, reason } = switchDecision;
          const switched = hardware.set_switch_branch(
            switchTile.id,
            newBranch,
            `${reason} · ${train.name}`
          );
          if (switched) {
            trackVisualDirty = true;
          }
        }

        // 3a-ii. Hardware Switch Confirmation Gate (train MUST wait until hub confirms SG90 switch!)
        const swWait = !isHubMode
          ? checkUnconfirmedSwitchAhead(state, train, activeDir)
          : { blocked: false, switchTile: null };
        const crWait =
          !isHubMode && !swWait.blocked
            ? checkClosedCrossingAhead(tiles, train, activeDir)
            : { blocked: false, crossingTile: null };
        if (swWait.blocked) {
          physicsTracker.recordStep(train, {
            dt,
            throttlePct: 0,
            predictedSpeedCmPerSec: 0,
            targetSpeedCmPerSec: 0,
            voltage: rt.batteryVoltage || 3.9,
            grade: segGrade,
            isCurve: segCurve,
            isBlocked: true,
          });
          if (rt.holdReason !== 'switch' || rt.waitingForSwitchTileId !== swWait.switchTile.id) {
            hardware.pause_for_hold(train.id, 'switch', {
              switchTileId: swWait.switchTile.id,
              switchLabel: swWait.switchTile.label,
            });
            hardware._log(
              `⏳ ${train.name} wartet vor Weiche „${swWait.switchTile.label}“ auf Bestätigung…`,
              'info'
            );
            telemetryDirty = true;
          }
        } else if (crWait.blocked) {
          physicsTracker.recordStep(train, {
            dt,
            throttlePct: 0,
            predictedSpeedCmPerSec: 0,
            targetSpeedCmPerSec: 0,
            voltage: rt.batteryVoltage || 3.9,
            grade: segGrade,
            isCurve: segCurve,
            isBlocked: true,
          });
          if (rt.holdReason !== 'crossing' || rt.waitingForCrossingTileId !== crWait.crossingTile.id) {
            hardware.pause_for_hold(train.id, 'crossing', {
              crossingTileId: crWait.crossingTile.id,
              crossingLabel: crWait.crossingTile.label,
            });
            hardware.trigger_horn(train.id);
            hardware._log(
              `🚧 ${train.name} stoppt vor geschlossener Schranke „${crWait.crossingTile.label || 'Schranke'}“!`,
              'warn'
            );
            telemetryDirty = true;
          }
        } else {
          if (rt.holdReason === 'switch') {
            hardware.resume_from_hold(train.id);
            hardware._log(`✅ Weiche bestätigt – ${train.name} fährt weiter!`, 'ok');
            telemetryDirty = true;
          } else if (rt.holdReason === 'crossing') {
            hardware.resume_from_hold(train.id);
            hardware._log(`🟢 Schranke offen – ${train.name} fährt weiter!`, 'ok');
            telemetryDirty = true;
          }

          // 3b. Block & Collision Protection (never drive through another train!)
          const collision = !isHubMode
            ? checkCollisionAhead(tiles, state.trains, train, activeDir)
            : { blocked: false, blocker: null };
          if (collision.blocked) {
            physicsTracker.recordStep(train, {
              dt,
              throttlePct: 0,
              predictedSpeedCmPerSec: 0,
              targetSpeedCmPerSec: 0,
              voltage: rt.batteryVoltage || 3.9,
              grade: segGrade,
              isCurve: segCurve,
              isBlocked: true,
            });
            if (rt.holdReason !== 'train' || rt.blockedByTrainName !== collision.blocker?.name) {
              hardware.pause_for_hold(train.id, 'train', {
                blockerName: collision.blocker?.name || 'Zug',
              });
              hardware._log(
                `⏳ ${train.name} wartet – Abschnitt voraus belegt durch ${rt.blockedByTrainName}.`,
                'info'
              );
              telemetryDirty = true;
            }
          } else {
            if (rt.holdReason === 'train') {
              hardware.resume_from_hold(train.id);
              hardware._log(`✅ Strecke frei – ${train.name} fährt weiter!`, 'info');
              telemetryDirty = true;
            }

            // 3b-ii. Hardware-Mode NFC Checkpoint Gate:
            // If dead-reckoning already reached the next NFC checkpoint tile, HOLD visually here
            // until the real locomotive scans an NFC tag (do NOT stop the real ESP32 motor!).
            if (!isSim && rt.holdReason === 'rfid_wait') {
              rt.actualCmPerSec = 0;
              rt.predictedCmPerSec = 0;
              if (
                !rt._rfidOverdueLogged &&
                rt.waitingForRfidSinceMs > 0 &&
                nowMs - rt.waitingForRfidSinceMs >= 8000
              ) {
                rt._rfidOverdueLogged = true;
                hardware._log(
                  `⚠️ ${train.name} wartet seit 8s auf NFC-Scan an „${rt.waitingForRfidLabel || 'Checkpoint'}“ (Zug steht evtl. oder entgleist?)`,
                  'warn'
                );
                telemetryDirty = true;
              }
            } else {
              // 3c. Check if approaching an open Klappbrücke from the station/tile right before it
              let nextIsOpenBridge = false;
              if (state.bridgeOpen && preTile && !isHubMode) {
                if (preTile.type === 'bridge') {
                  rt.speed = 0;
                  rt.direction = 0;
                  rt.actualCmPerSec = 0;
                  rt.predictedCmPerSec = 0;
                  rt.waitingForBridge = true;
                  rt.holdReason = 'bridge';
                  if (!isSim) {
                    train._lastSentHaDir = 'stop';
                    hardware._dispatchOutgoing(train, 'emergency_stop', true);
                  }
                  hardware.trigger_horn(train.id);
                  hardware._log(`📣 ${train.name} stoppt auf der Klappbrücke und hupt!`, 'warn');
                  telemetryDirty = true;
                } else {
                  const outPort =
                    activeDir > 0 ? resolveExitPort(preTile, rt.position.entryPort) : rt.position.entryPort;
                  const nextConn =
                    outPort !== null && outPort !== undefined
                      ? getNeighborTile(tiles, preTile, outPort)
                      : null;
                  if (nextConn?.tile?.type === 'bridge' && (nextConn.tile.state?.open || state.bridgeOpen)) {
                    nextIsOpenBridge = true;
                  }
                }
              }

              if (rt.speed > 0) {
                // Step learned model velocity (with accel/decel inertia)
                rt.predictedCmPerSec = stepVelocity(
                  rt.predictedCmPerSec,
                  modelTargetCmPerSec,
                  train.physicsModel,
                  dt
                );

                if (isSim) {
                  // In Simulation Mode: train moves according to its hidden true physical hardware profile,
                  // so the adaptive model genuinely learns from real RFID timing differences!
                  const trueProfile = getSimulatedGroundTruthProfile(train);
                  const trueTarget = predictSteadySpeedCmPerSec(trueProfile, physEnv);
                  rt.actualCmPerSec = stepVelocity(rt.actualCmPerSec, trueTarget, trueProfile, dt);
                  moveCmPerSec = rt.actualCmPerSec;
                } else {
                  // In Hardware Mode (HA / ESPHome): interpolate visually using the learned physics model!
                  rt.actualCmPerSec = rt.predictedCmPerSec;
                  moveCmPerSec = rt.predictedCmPerSec;
                }

                physicsTracker.recordStep(train, {
                  dt,
                  throttlePct: effectiveSpeed,
                  predictedSpeedCmPerSec: rt.predictedCmPerSec,
                  targetSpeedCmPerSec: modelTargetCmPerSec,
                  voltage: rt.batteryVoltage || 3.9,
                  grade: segGrade,
                  isCurve: segCurve,
                  isBlocked: false,
                });

                const distanceCm = moveCmPerSec * dt;
                const prevPos = { ...rt.position };
                const WORLD_PX_PER_CM = TILE_SIZE / 21.6;
                const stepRes = isSim
                  ? advanceAlongTrackPx(tiles, rt.position, distanceCm * WORLD_PX_PER_CM, activeDir)
                  : advanceAlongTrack(tiles, rt.position, distanceCm, activeDir);

                // If the next tile is an open bridge, stop cleanly at the station checkpoint before it and honk!
                const reachedBridgeStop =
                  nextIsOpenBridge &&
                  ((activeDir > 0 && (stepRes.tileId !== prevPos.tileId || stepRes.progress >= 0.55)) ||
                    (activeDir < 0 && (stepRes.tileId !== prevPos.tileId || stepRes.progress <= 0.45)));

                if (reachedBridgeStop) {
                  const prevSpd = rt.speed;
                  rt.position.tileId = prevPos.tileId;
                  rt.position.entryPort = prevPos.entryPort;
                  rt.position.exitPort = prevPos.exitPort;
                  rt.position.progress = activeDir > 0 ? 0.55 : 0.45;
                  rt.speed = 0;
                  rt.direction = 0;
                  rt.actualCmPerSec = 0;
                  rt.predictedCmPerSec = 0;
                  rt.waitingForBridge = true;
                  rt.holdReason = 'bridge';
                  if (state.settings.autoMode) {
                    rt.resumeSpeedAfterHold = prevSpd;
                    rt.resumeDirAfterHold = activeDir;
                  }
                  if (!isSim) {
                    train._lastSentHaDir = 'stop';
                    hardware._dispatchOutgoing(train, 'set_speed', 0);
                    hardware._dispatchOutgoing(train, 'set_direction', 'stop');
                  } else if (preTile?.rfidUid) {
                    hardware.handleIncomingRfid(train.id, preTile.rfidUid);
                  }
                  hardware.trigger_horn(train.id);
                  hardware._log(
                    `📣 ${train.name} stoppt an „${preTile?.label || 'Station'}“ vor der offenen Brücke und hupt!`,
                    'warn'
                  );
                  telemetryDirty = true;
                  store.emit('trains_changed');
                } else if (!isSim && stepRes.crossedTileCenter && stepRes.crossedTileCenter.rfidUid) {
                  // Hardware Mode NFC Checkpoint Gate:
                  // Clamp right onto the NFC checkpoint center and WAIT for the real ESP32 NFC scan!
                  const crossed = stepRes.crossedTileCenter;
                  if (stepRes.tileId === crossed.id) {
                    rt.position.tileId = stepRes.tileId;
                    rt.position.entryPort = stepRes.entryPort;
                    rt.position.exitPort = stepRes.exitPort;
                    rt.position.progress = 0.5;
                  } else {
                    rt.position.tileId = crossed.id;
                    rt.position.progress = 0.5;
                  }
                  rt.actualCmPerSec = 0;
                  rt.predictedCmPerSec = 0;
                  rt.holdReason = 'rfid_wait';
                  rt.waitingForRfidTileId = crossed.id;
                  rt.waitingForRfidLabel = crossed.label || crossed.id;
                  rt.waitingForRfidSinceMs = nowMs;
                  rt._rfidOverdueLogged = false;
                  hardware._log(
                    `📡 ${train.name} wartet auf NFC-Scan an „${rt.waitingForRfidLabel}“…`,
                    'info'
                  );
                  telemetryDirty = true;
                } else {
                  rt.position.tileId = stepRes.tileId;
                  rt.position.entryPort = stepRes.entryPort;
                  rt.position.exitPort = stepRes.exitPort;
                  rt.position.progress = stepRes.progress;

                  if (train.features?.sound && rt.soundOn) {
                    anyTrainChugging = true;
                    fastestChugSpeed = Math.max(fastestChugSpeed, effectiveSpeed);
                    loudestChugVol = Math.max(loudestChugVol, rt.soundVolume ?? 60);
                  }

                  if (stepRes.hitBumper) {
                    rt.speed = 0;
                    rt.direction = 0;
                    rt.actualCmPerSec = 0;
                    rt.predictedCmPerSec = 0;
                    if (!isSim && !isHubMode) {
                      train._lastSentHaDir = 'stop';
                      hardware._dispatchOutgoing(train, 'set_speed', 0);
                      hardware._dispatchOutgoing(train, 'set_direction', 'stop');
                    }
                    telemetryDirty = true;
                    hardware._log(`🚧 ${train.name} hat das Streckenende / die Baustelle erreicht und gestoppt.`, 'warn');
                  }

                  // In Simulation Mode: fire real RFID events when crossing center of an RFID tile!
                  if (isSim && stepRes.crossedTileCenter) {
                    const crossed = stepRes.crossedTileCenter;
                    if (crossed.rfidUid) {
                      hardware.handleIncomingRfid(train.id, crossed.rfidUid);
                    }

                    // Check "Zur Tankstelle fahren" automatic stop!
                    if (rt.returnToCharge && crossed.type === 'charger') {
                      rt.speed = 0;
                      rt.direction = 0;
                      rt.actualCmPerSec = 0;
                      rt.predictedCmPerSec = 0;
                      rt.returnToCharge = false;
                      rt.isCharging = true;
                      rt.position.progress = 0.5;
                      hardware._log(`⚡ ${train.name} hat die Lade-Tankstelle erreicht und lädt jetzt!`, 'ok');
                      telemetryDirty = true;
                      store.emit('trains_changed');
                    } else if (rt.targetTileId && crossed.id === rt.targetTileId) {
                      // Arrived at user-assigned destination station!
                      rt.speed = 0;
                      rt.direction = 0;
                      rt.actualCmPerSec = 0;
                      rt.predictedCmPerSec = 0;
                      rt.targetTileId = '';
                      rt.position.progress = 0.5;
                      hardware._log(`🎯 ${train.name} hat das Ziel „${crossed.label}“ erreicht!`, 'ok');
                      telemetryDirty = true;
                      store.emit('trains_changed');
                    }
                  }
                }
              }
            }
          }
        }
      } else {
        rt.actualCmPerSec = 0;
        rt.predictedCmPerSec = 0;
        physicsTracker.recordStep(train, {
          dt,
          throttlePct: 0,
          predictedSpeedCmPerSec: 0,
          targetSpeedCmPerSec: 0,
          voltage: rt.batteryVoltage || 3.9,
          grade: segGrade,
          isCurve: segCurve,
          isBlocked: false,
        });
        if (rt.holdReason === 'train' || rt.holdReason === 'switch' || rt.holdReason === 'crossing') {
          rt.holdReason = null;
          rt.blockedByTrainName = '';
          rt.waitingForSwitchTileId = '';
          rt.waitingForSwitchLabel = '';
          rt.waitingForCrossingTileId = '';
          rt.waitingForCrossingLabel = '';
        }
      }

      const currentTile = tiles.find((t) => t.id === rt.position?.tileId);
      if (currentTile) {
        occupiedTileIds.add(currentTile.id);

        // 4. Simulation Battery Physics (Discharge & Automatic Charging)
        if (isSim && train.features?.battery) {
          const onChargerStopped = currentTile.type === 'charger' && rt.speed === 0;
          if (onChargerStopped) {
            rt.isCharging = true;
            chargingTileIds.add(currentTile.id);
            if (rt.batteryVoltage < 4.2) {
              // Fast demo recharge rate (~4% per second so user can clearly watch it charge!)
              rt.batteryVoltage = Math.min(4.2, rt.batteryVoltage + 0.042 * dt);
              rt.batteryPct = voltageToBatteryPct(rt.batteryVoltage);
              if (rt.batteryVoltage >= 4.2) {
                hardware._log(`🔋 ${train.name} ist vollständig aufgeladen (100% / 4.20V)!`, 'ok');
              }
            }
          } else {
            rt.isCharging = false;

            // Battery drain: idle XIAO ESP32-C6 + HW-627 (DRV8833) motor load + AK-204 ultrasonic steam atomizer load
            const idleDrainV = 0.0004;
            const motorDrainV = (effectiveSpeed / 100) * 0.0085;
            const steamDrainV = rt.steamPuffing ? 0.014 : 0; // Ultrasonic atomizer uses noticeably more current!
            const lightDrainV = train.features?.light && rt.lightOn ? 0.0012 : 0;
            const totalDrainV = (idleDrainV + motorDrainV + steamDrainV + lightDrainV) * dt;

            rt.batteryVoltage = Math.max(3.2, rt.batteryVoltage - totalDrainV);
            rt.batteryPct = voltageToBatteryPct(rt.batteryVoltage);

            // Auto-stop if 18650 reaches 3.20V cutoff
            if (rt.batteryVoltage <= 3.21 && rt.speed > 0) {
              rt.speed = 0;
              rt.direction = 0;
              hardware._log(`🪫 ${train.name}: Akku leer (3.20V) – bitte an die Tankstelle stellen!`, 'danger');
              telemetryDirty = true;
            }
          }
          // Evaluate low-battery auto-return-to-charge & post-charge auto-resume!
          hardware.evaluateBatteryAutonomy(train);
        } else if (!isSim && train.features?.battery && currentTile.type === 'charger' && rt.isCharging) {
          chargingTileIds.add(currentTile.id);
        }
      }
    }

    // 4b. Speed-synchronized chug sound in Simulation Mode (physical train plays it on MAX98357A in hardware mode!)
    if (isSim && anyTrainChugging) {
      const chugIntervalSec = Math.max(0.18, 0.72 - (fastestChugSpeed / 100) * 0.52);
      this._chugAccum += dt;
      if (this._chugAccum >= chugIntervalSec) {
        this._chugAccum = 0;
        trainAudio.playChug(fastestChugSpeed, loudestChugVol, this._chugBeat);
        this._chugBeat = (this._chugBeat + 1) % 4;
      }
    } else {
      this._chugAccum = 0;
    }

    // 5. Update Track-Closing Gate (Gleisschranke) & Charger Visual/Hardware States on Track Tiles
    // When `autoOpen === true` (Werkstor-Automatik), pre-compute upcoming tiles (2 tiles ahead)
    // so the ESP8266 Gleisschranke opens cleanly BEFORE a train reaches it and closes behind it!
    const crossingApproachIds = new Set();
    for (const train of state.trains) {
      const rt = train.runtimeState;
      const pos = rt.position;
      if (!pos?.tileId) continue;
      const startTile = tiles.find((t) => t.id === pos.tileId);
      if (!startTile) continue;
      if (isGateTile(startTile)) {
        crossingApproachIds.add(startTile.id);
      }
      if (rt.speed > 0 && rt.direction !== 0) {
        let walkTile = startTile;
        let walkOut =
          rt.direction > 0 ? resolveExitPort(startTile, pos.entryPort) : pos.entryPort;
        for (let step = 0; step < 2; step++) {
          if (walkOut === null || walkOut === undefined) break;
          const nxt = getNeighborTile(tiles, walkTile, walkOut);
          if (!nxt) break;
          if (isGateTile(nxt.tile)) {
            crossingApproachIds.add(nxt.tile.id);
          }
          walkTile = nxt.tile;
          walkOut = resolveExitPort(walkTile, nxt.entryPort);
        }
      }
    }

    for (const tile of tiles) {
      if (!tile.state) tile.state = {};
      if (isGateTile(tile)) {
        if (isHubMode || tile.state.manualOverride || tile.state.autoOpen !== true) {
          this._lastCrossingState.set(tile.id, Boolean(tile.state.active));
          continue;
        }
        // Werkstor-Automatik: opens when a train is on/approaching it, closes 1.6s after train clears!
        let near = occupiedTileIds.has(tile.id) || crossingApproachIds.has(tile.id);
        if (!near) {
          for (const train of state.trains) {
            const tTile = tiles.find((t) => t.id === train.runtimeState.position?.tileId);
            if (
              tTile &&
              Math.abs(tTile.x - tile.x) + Math.abs(tTile.y - tile.y) <= 1 &&
              train.runtimeState.speed > 0
            ) {
              near = true;
              break;
            }
          }
        }
        if (near) {
          this._crossingReleaseAt.set(tile.id, nowMs + 1600);
        }
        const shouldClose = !(near || (this._crossingReleaseAt.get(tile.id) || 0) > nowMs);
        if (this._lastCrossingState.get(tile.id) !== shouldClose) {
          this._lastCrossingState.set(tile.id, shouldClose);
          hardware.set_crossing_active(tile.id, shouldClose);
          trackVisualDirty = true;
        }
      } else if (tile.type === 'charger') {
        const active = chargingTileIds.has(tile.id);
        if (this._lastChargerActive.get(tile.id) !== active) {
          this._lastChargerActive.set(tile.id, active);
          tile.state.chargingActive = active;
          trackVisualDirty = true;
        }
      }
    }

    // Throttled UI telemetry refresh (~3 times per second)
    this._telemetryEmitAccum += dt;
    if (telemetryDirty || this._telemetryEmitAccum >= 0.35) {
      this._telemetryEmitAccum = 0;
      store.emit('telemetry_changed');
    }

    if (trackVisualDirty) {
      store.emit('track_changed');
    }
  }

  /**
   * Generates a realistic random 7-byte NTAG213 UID and feeds it into the live scanner
   * (used in Modul D RFID Learning tab during Simulation Mode).
   */
  simulateUnknownRfidScan() {
    const hex = () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0').toUpperCase();
    const uid = `04:${hex()}:${hex()}:${hex()}`;
    const train = store.getSelectedTrain();
    hardware.handleIncomingRfid(train?.id, uid);
    return uid;
  }
}

export const simulator = new RailwaySimulator();
