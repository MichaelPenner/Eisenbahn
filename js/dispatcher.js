/**
 * Intelligent Railway Dispatcher & Block Protection System (Stellwerk-Logik)
 *
 * Responsibilities:
 *  1. Block & Collision Protection: Prevents trains from driving through each other
 *     on the same tile or entering an occupied tile ahead.
 *  2. Smart Rerouting (routingMode === 'auto'): Automatically throws facing-point
 *     switches to route around open bridges, dead-end construction stubs, or
 *     occupied track segments whenever a clear alternate branch exists.
 *  3. Target / Destination Routing (BFS): Guides a train to a user-selected
 *     station (`targetTileId`) or charging station (`returnToCharge`) across
 *     arbitrary multi-switch track layouts.
 */

import {
  TILE_CATALOG,
  getNeighborTile,
  getSwitchWorldPorts,
  isGateTile,
  isOverpassUpperPort,
  oppositePort,
  resolveExitPort,
} from './track-graph.js?v=2.29';

/**
 * Checks whether a tile is currently occupied by any train other than `selfTrainId`.
 * For a grade-separated `overpass` tile, optionally filters by `entryPort` axis so trains
 * on the upper bridge and lower underpass can cross simultaneously without blocking each other!
 */
export function getOccupyingTrain(trains, tileId, selfTrainId, requiredAxisEntryPort = null, tiles = null) {
  const tile = tiles ? tiles.find((t) => t.id === tileId) : null;
  const isOverpass = tile && TILE_CATALOG[tile.type]?.isOverpass;
  for (const other of trains) {
    if (other.id === selfTrainId) continue;
    const oPos = other.runtimeState.position;
    if (oPos?.tileId === tileId) {
      if (isOverpass && requiredAxisEntryPort !== null && requiredAxisEntryPort !== undefined) {
        if (isOverpassUpperPort(tile, oPos.entryPort) !== isOverpassUpperPort(tile, requiredAxisEntryPort)) {
          continue; // Different level on grade-separated overpass!
        }
      }
      return other;
    }
  }
  return null;
}

/**
 * Checks if `train` is blocked by another train immediately ahead on the same tile
 * or on the next tile in its current travel direction.
 * Returns { blocked: boolean, blocker: Train | null }.
 */
export function checkCollisionAhead(tiles, trains, train, direction) {
  const pos = train.runtimeState.position;
  if (!pos?.tileId || !direction) return { blocked: false, blocker: null };

  const currentTile = tiles.find((t) => t.id === pos.tileId);
  if (!currentTile) return { blocked: false, blocker: null };

  // 1. Check same tile: is another train right in front of us on the SAME track level?
  for (const other of trains) {
    if (other.id === train.id) continue;
    const oPos = other.runtimeState.position;
    if (oPos?.tileId !== pos.tileId) continue;

    // On an overpass tile, perpendicular axes are at different heights (bridge vs underpass)
    if (
      TILE_CATALOG[currentTile.type]?.isOverpass &&
      isOverpassUpperPort(currentTile, oPos.entryPort) !== isOverpassUpperPort(currentTile, pos.entryPort)
    ) {
      continue;
    }

    // Compare progress in the same coordinate frame
    const sameOrientation = oPos.entryPort === pos.entryPort;
    const otherProj = sameOrientation ? oPos.progress : 1 - oPos.progress;
    const delta = direction > 0 ? otherProj - pos.progress : pos.progress - otherProj;
    if (delta > 0.01 && delta < 0.72) {
      return { blocked: true, blocker: other };
    }
    // Head-on or overlapping: train with higher ID yields to prevent deadlock
    if (Math.abs(delta) <= 0.01 && train.id > other.id) {
      return { blocked: true, blocker: other };
    }
  }

  // 2. Check next tile along current exit port (once past midpoint / approaching boundary)
  const nearExit = direction > 0 ? pos.progress >= 0.42 : pos.progress <= 0.58;
  if (!nearExit) return { blocked: false, blocker: null };

  const outPort = direction > 0 ? resolveExitPort(currentTile, pos.entryPort) : pos.entryPort;
  if (outPort === null || outPort === undefined) return { blocked: false, blocker: null };

  const next = getNeighborTile(tiles, currentTile, outPort);
  if (!next) return { blocked: false, blocker: null };

  const occupant = getOccupyingTrain(trains, next.tile.id, train.id, next.entryPort, tiles);
  if (occupant) {
    return { blocked: true, blocker: occupant };
  }

  return { blocked: false, blocker: null };
}

/**
 * Evaluates a candidate branch of a facing-point switch for free-cruising lookahead.
 * Walks up to `maxDepth` tiles along that branch and scores obstacles:
 *  - open bridge: heavy penalty (blocked)
 *  - dead-end / construction stub: heavy penalty (blocked)
 *  - occupied by another train: medium penalty (congested)
 */
function scoreBranchLookahead(tiles, trains, switchTile, branchPort, selfTrainId, bridgeOpen, maxDepth = 5) {
  let score = 0;
  let hasHardBlock = false;
  let hasTrain = false;

  const first = getNeighborTile(tiles, switchTile, branchPort);
  if (!first) {
    return { score: 1000, hasHardBlock: true, hasTrain: false };
  }

  let tile = first.tile;
  let entryPort = first.entryPort;
  const visited = new Set([switchTile.id]);

  for (let depth = 0; depth < maxDepth; depth++) {
    if (!tile || visited.has(tile.id)) break;
    visited.add(tile.id);

    if (tile.type === 'bridge' && (tile.state?.open || bridgeOpen)) {
      score += 500 - depth * 10;
      hasHardBlock = true;
    }

    if (isGateTile(tile) && tile.state?.active && !tile.state?.autoOpen) {
      score += 500 - depth * 10;
      hasHardBlock = true;
    }

    if (TILE_CATALOG[tile.type]?.isStub) {
      score += 400 - depth * 10;
      hasHardBlock = true;
      break;
    }

    if (getOccupyingTrain(trains, tile.id, selfTrainId)) {
      score += 120 - depth * 12;
      hasTrain = true;
    }

    // Stop lookahead once we hit another switch (rejoin point)
    if (TILE_CATALOG[tile.type]?.isSwitch) {
      break;
    }

    const exitPort = resolveExitPort(tile, entryPort);
    if (exitPort === null || exitPort === undefined) {
      score += 400;
      hasHardBlock = true;
      break;
    }
    const next = getNeighborTile(tiles, tile, exitPort);
    if (!next) {
      score += 400;
      hasHardBlock = true;
      break;
    }
    tile = next.tile;
    entryPort = next.entryPort;
  }

  return { score, hasHardBlock, hasTrain };
}

/**
 * Runs Dijkstra/BFS over directed track states `(tileId, entryPort)` to find
 * the best branch (`'straight'` or `'diverge'`) at `switchTile` to reach `goalPredicate(tile)`.
 */
function findBestBranchToGoal(tiles, trains, switchTile, swPorts, selfTrainId, bridgeOpen, goalPredicate) {
  const evaluateStartBranch = (branchName, outPort) => {
    const first = getNeighborTile(tiles, switchTile, outPort);
    if (!first) return Infinity;

    // Dijkstra over state key `${tile.id}:${entryPort}`
    const dist = new Map();
    const queue = [{ tile: first.tile, entryPort: first.entryPort, cost: 0 }];
    dist.set(`${first.tile.id}:${first.entryPort}`, 0);

    let bestGoalCost = Infinity;

    while (queue.length > 0) {
      // Pop lowest cost
      queue.sort((a, b) => a.cost - b.cost);
      const cur = queue.shift();
      if (cur.cost >= bestGoalCost) continue;

      const t = cur.tile;
      let stepCost = Math.max(5, Number(t.lengthCm) || 20);

      // Avoid open bridges strongly
      if (t.type === 'bridge' && (t.state?.open || bridgeOpen)) {
        stepCost += 10000;
      }
      // Avoid closed track gates strongly (unless autoOpen opens on approach)
      if (isGateTile(t) && t.state?.active && !t.state?.autoOpen) {
        stepCost += 10000;
      }
      // Mild penalty for occupied tiles so dispatcher prefers free bypasses
      if (getOccupyingTrain(trains, t.id, selfTrainId)) {
        stepCost += 120;
      }

      const newCost = cur.cost + stepCost;

      if (goalPredicate(t)) {
        if (newCost < bestGoalCost) bestGoalCost = newCost;
        continue;
      }

      // Expand outgoing edges from (t, cur.entryPort)
      const def = TILE_CATALOG[t.type];
      if (!def || def.isStub) continue;

      let outPorts = [];
      if (def.isSwitch) {
        const p = getSwitchWorldPorts(t);
        if (cur.entryPort === p.trunk) {
          outPorts = [p.straight, p.diverge];
        } else {
          outPorts = [p.trunk];
        }
      } else {
        const exit = resolveExitPort(t, cur.entryPort);
        if (exit !== null && exit !== undefined) outPorts = [exit];
      }

      for (const op of outPorts) {
        const nxt = getNeighborTile(tiles, t, op);
        if (!nxt) continue;
        const key = `${nxt.tile.id}:${nxt.entryPort}`;
        if (newCost < (dist.get(key) ?? Infinity)) {
          dist.set(key, newCost);
          queue.push({ tile: nxt.tile, entryPort: nxt.entryPort, cost: newCost });
        }
      }
    }

    return bestGoalCost;
  };

  const straightCost = evaluateStartBranch('straight', swPorts.straight);
  const divergeCost = evaluateStartBranch('diverge', swPorts.diverge);

  if (straightCost === Infinity && divergeCost === Infinity) return null;
  // Slight preference for straight on exact ties to avoid unnecessary switch flipping
  return divergeCost + 5 < straightCost ? 'diverge' : 'straight';
}

/**
 * Evaluates whether the Stellwerk should automatically throw an upcoming facing-point switch
 * for `train`. Looks up to `maxLookahead` tiles ahead so physical SG90 servo switches have
 * enough time to move and confirm BEFORE the locomotive reaches the switch blades!
 * Returns `{ switchTile, newBranch, reason, distanceTiles } | null`.
 */
export function evaluateSmartSwitch(state, train, direction, maxLookahead = 3) {
  const rt = train.runtimeState;
  const hasGoal = Boolean(rt.returnToCharge || rt.targetTileId);
  const isAuto = rt.routingMode === 'auto';

  // In manual mode without an assigned destination/returnToCharge, never flip switches automatically
  if (!isAuto && !hasGoal) return null;
  if (!direction || !rt.position?.tileId) return null;

  const tiles = state.track.tiles;
  const trains = state.trains;
  const currentTile = tiles.find((t) => t.id === rt.position.tileId);
  if (!currentTile) return null;

  // Walk ahead along the train's current path (distance 0..maxLookahead) to find the NEXT facing-point switch
  let switchTile = null;
  let swPorts = null;
  let distanceTiles = 0;

  if (TILE_CATALOG[currentTile.type]?.isSwitch) {
    const p = getSwitchWorldPorts(currentTile);
    const enteredAtTrunk =
      (direction > 0 && rt.position.entryPort === p.trunk && rt.position.progress < 0.28) ||
      (direction < 0 && rt.position.exitPort === p.trunk && rt.position.progress > 0.72);
    if (enteredAtTrunk) {
      switchTile = currentTile;
      swPorts = p;
      distanceTiles = 0;
    }
  }

  if (!switchTile) {
    let walkTile = currentTile;
    let walkOutPort =
      direction > 0 ? resolveExitPort(currentTile, rt.position.entryPort) : rt.position.entryPort;
    const visited = new Set([currentTile.id]);

    for (let step = 1; step <= maxLookahead; step++) {
      if (walkOutPort === null || walkOutPort === undefined) break;
      const next = getNeighborTile(tiles, walkTile, walkOutPort);
      if (!next || visited.has(next.tile.id)) break;
      visited.add(next.tile.id);

      if (TILE_CATALOG[next.tile.type]?.isSwitch) {
        const p = getSwitchWorldPorts(next.tile);
        if (next.entryPort === p.trunk) {
          switchTile = next.tile;
          swPorts = p;
          distanceTiles = step;
          break;
        }
        // Trailing-point switch: keep walking through its trunk to look further ahead
        walkTile = next.tile;
        walkOutPort = p.trunk;
        continue;
      }

      walkTile = next.tile;
      walkOutPort = resolveExitPort(walkTile, next.entryPort);
    }
  }

  if (!switchTile || !swPorts) return null;

  // Interlocking safety: never throw a switch if ANOTHER train is currently on it!
  if (getOccupyingTrain(trains, switchTile.id, train.id)) {
    return null;
  }

  const currentBranch = switchTile.state?.branch === 'diverge' ? 'diverge' : 'straight';
  const confirmedBranch =
    switchTile.state?.confirmedBranch === 'diverge'
      ? 'diverge'
      : switchTile.state?.confirmedBranch === 'straight'
      ? 'straight'
      : currentBranch;
  let desiredBranch = null;
  let reason = '';

  // Case 1: Active Destination or Return-to-Charge BFS Routing
  if (hasGoal) {
    const goalPredicate = rt.returnToCharge
      ? (t) => t.type === 'charger'
      : (t) => t.id === rt.targetTileId;

    desiredBranch = findBestBranchToGoal(
      tiles,
      trains,
      switchTile,
      swPorts,
      train.id,
      state.bridgeOpen,
      goalPredicate
    );
    if (desiredBranch && (desiredBranch !== currentBranch || desiredBranch !== confirmedBranch)) {
      reason = rt.returnToCharge ? 'Weg zur Tankstelle' : 'Ziel-Route';
    }
  }

  // Case 2: Free Intelligent Cruising – avoid open bridge, dead-end, or occupied branch!
  if (!desiredBranch && isAuto) {
    const straightEval = scoreBranchLookahead(
      tiles,
      trains,
      switchTile,
      swPorts.straight,
      train.id,
      state.bridgeOpen
    );
    const divergeEval = scoreBranchLookahead(
      tiles,
      trains,
      switchTile,
      swPorts.diverge,
      train.id,
      state.bridgeOpen
    );

    const curEval = currentBranch === 'diverge' ? divergeEval : straightEval;
    const altBranch = currentBranch === 'diverge' ? 'straight' : 'diverge';
    const altEval = altBranch === 'diverge' ? divergeEval : straightEval;

    if (curEval.score > altEval.score + 10) {
      desiredBranch = altBranch;
      if (curEval.hasHardBlock) {
        reason = state.bridgeOpen ? 'Umleitung (Brücke offen)' : 'Umleitung (Sackgasse vermieden)';
      } else if (curEval.hasTrain) {
        reason = 'Umleitung (Strecke belegt)';
      } else {
        reason = 'Freie Strecke gewählt';
      }
    }
  }

  if (!desiredBranch) {
    return null;
  }

  // Only emit a command if either the live branch or confirmed hardware branch doesn't match desiredBranch
  if (desiredBranch === currentBranch && desiredBranch === confirmedBranch && !switchTile.state?.pendingBranch) {
    return null;
  }

  return { switchTile, newBranch: desiredBranch, reason, distanceTiles };
}

/**
 * Checks whether the IMMEDIATELY upcoming tile (or current switch trunk entry) is a
 * hardware-backed switch that has a pending unconfirmed switch command (still moving SG90 servo
 * or waiting for hub/HA confirmation).
 * Returns `{ blocked: boolean, switchTile: Tile | null }`.
 */
export function checkUnconfirmedSwitchAhead(state, train, direction) {
  if (state.settings?.mode === 'simulation' || !direction) {
    return { blocked: false, switchTile: null };
  }
  const pos = train.runtimeState.position;
  if (!pos?.tileId) return { blocked: false, switchTile: null };

  const tiles = state.track.tiles;
  const currentTile = tiles.find((t) => t.id === pos.tileId);
  if (!currentTile) return { blocked: false, switchTile: null };

  const isUnconfirmedHwSwitch = (tile) => {
    if (!tile || !TILE_CATALOG[tile.type]?.isSwitch) return false;
    const hasHw = Boolean((tile.haEntityId || '').trim() || (tile.esphomeUrl || '').trim());
    if (!hasHw) return false;
    return Boolean(
      tile.state?.pendingBranch && tile.state.pendingBranch !== tile.state.confirmedBranch
    );
  };

  // Case A: Approaching boundary of tile right before the facing-point switch
  const nearExit = direction > 0 ? pos.progress >= 0.48 : pos.progress <= 0.52;
  if (nearExit) {
    const outPort =
      direction > 0 ? resolveExitPort(currentTile, pos.entryPort) : pos.entryPort;
    if (outPort !== null && outPort !== undefined) {
      const next = getNeighborTile(tiles, currentTile, outPort);
      if (next && isUnconfirmedHwSwitch(next.tile)) {
        const p = getSwitchWorldPorts(next.tile);
        if (next.entryPort === p.trunk) {
          return { blocked: true, switchTile: next.tile };
        }
      }
    }
  }

  // Case B: Just entered the switch trunk itself while still unconfirmed
  if (isUnconfirmedHwSwitch(currentTile)) {
    const p = getSwitchWorldPorts(currentTile);
    const atTrunkEntry =
      (direction > 0 && pos.entryPort === p.trunk && pos.progress < 0.35) ||
      (direction < 0 && pos.exitPort === p.trunk && pos.progress > 0.65);
    if (atTrunkEntry) {
      return { blocked: true, switchTile: currentTile };
    }
  }

  return { blocked: false, switchTile: null };
}

/**
 * Checks whether the train is immediately approaching (or entering the edge of) a closed
 * track-closing railway gate (`Gleisschranke`, `tile.type === 'crossing' && tile.state?.active`).
 * Returns `{ blocked: boolean, crossingTile: Tile | null }`.
 */
export function checkClosedCrossingAhead(tiles, train, direction) {
  const pos = train.runtimeState.position;
  if (!direction || !pos?.tileId) {
    return { blocked: false, crossingTile: null };
  }

  const currentTile = tiles.find((t) => t.id === pos.tileId);
  if (!currentTile) {
    return { blocked: false, crossingTile: null };
  }

  const isClosedCrossing = (tile) => Boolean(isGateTile(tile) && tile.state?.active);

  // Case A: Approaching boundary of tile right before the closed crossing
  const nearExit = direction > 0 ? pos.progress >= 0.45 : pos.progress <= 0.55;
  if (nearExit) {
    const outPort =
      direction > 0 ? resolveExitPort(currentTile, pos.entryPort) : pos.entryPort;
    if (outPort !== null && outPort !== undefined) {
      const next = getNeighborTile(tiles, currentTile, outPort);
      if (next && isClosedCrossing(next.tile)) {
        return { blocked: true, crossingTile: next.tile };
      }
    }
  }

  // Case B: Just entered the crossing tile edge before the center barrier boom
  if (isClosedCrossing(currentTile)) {
    const beforeCenterBoom = direction > 0 ? pos.progress < 0.36 : pos.progress > 0.64;
    if (beforeCenterBoom) {
      return { blocked: true, crossingTile: currentTile };
    }
  }

  return { blocked: false, crossingTile: null };
}
