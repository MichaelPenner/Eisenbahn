/**
 * Track Graph & Analytical SVG Path Geometry
 * Grid coordinates: each cell is TILE_SIZE x TILE_SIZE (100 x 100 SVG units).
 * 8-direction octilinear world ports (45° steps):
 *   0 = N, 1 = NE, 2 = E, 3 = SE, 4 = S, 5 = SW, 6 = W, 7 = NW.
 */

export const TILE_SIZE = 100;

export const PORT = {
  N: 0,
  NE: 1,
  E: 2,
  SE: 3,
  S: 4,
  SW: 5,
  W: 6,
  NW: 7,
};

export const PORT_NAMES = ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest'];

export const PORT_DELTA = {
  0: { dx: 0, dy: -1 },
  1: { dx: 1, dy: -1 },
  2: { dx: 1, dy: 0 },
  3: { dx: 1, dy: 1 },
  4: { dx: 0, dy: 1 },
  5: { dx: -1, dy: 1 },
  6: { dx: -1, dy: 0 },
  7: { dx: -1, dy: -1 },
};

export const PORT_LOCAL_POINT = {
  0: { x: 50, y: 0 },
  1: { x: 100, y: 0 },
  2: { x: 100, y: 50 },
  3: { x: 100, y: 100 },
  4: { x: 50, y: 100 },
  5: { x: 0, y: 100 },
  6: { x: 0, y: 50 },
  7: { x: 0, y: 0 },
};

export const TILE_CATALOG = {
  straight: {
    name: 'Gerade Lang',
    defaultLengthCm: 21.6,
    realDimLabel: '21,6 cm',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'basic',
  },
  straight_short: {
    name: 'Gerade Halb',
    defaultLengthCm: 10.8,
    realDimLabel: '10,8 cm',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'basic',
  },
  curve_45_left: {
    name: 'Kurve 45° L',
    defaultLengthCm: 14.3,
    realDimLabel: 'R182 · 45°',
    localPorts: [PORT.W, PORT.NE],
    isSwitch: false,
    isCurve: true,
    category: 'basic',
  },
  curve_45_right: {
    name: 'Kurve 45° R',
    defaultLengthCm: 14.3,
    realDimLabel: 'R182 · 45°',
    localPorts: [PORT.W, PORT.SE],
    isSwitch: false,
    isCurve: true,
    category: 'basic',
  },
  curve_short_left: {
    name: 'Enge Kurve L',
    defaultLengthCm: 14.1,
    realDimLabel: 'R90 · Eng 90°',
    localPorts: [PORT.W, PORT.N],
    isSwitch: false,
    isCurve: true,
    isTightCurve: true,
    curveTension: 0.55228475,
    category: 'basic',
  },
  curve_short_right: {
    name: 'Enge Kurve R',
    defaultLengthCm: 14.1,
    realDimLabel: 'R90 · Eng 90°',
    localPorts: [PORT.W, PORT.S],
    isSwitch: false,
    isCurve: true,
    isTightCurve: true,
    curveTension: 0.55228475,
    category: 'basic',
  },
  criss_cross: {
    name: 'Criss-Cross 45°',
    defaultLengthCm: 16.2,
    defaultElevationCm: 0,
    realDimLabel: '16,2 cm · 45°/135°',
    localPorts: [PORT.W, PORT.E, PORT.SW, PORT.NE],
    crossingPairs: [[PORT.W, PORT.E], [PORT.SW, PORT.NE]],
    isSwitch: false,
    isFlatCrossing: true,
    category: 'basic',
  },
  crossing_90: {
    name: 'Kreuzung 90°',
    defaultLengthCm: 14.4,
    defaultElevationCm: 0,
    realDimLabel: '14,4 cm · 90° +',
    localPorts: [PORT.W, PORT.E, PORT.N, PORT.S],
    crossingPairs: [[PORT.W, PORT.E], [PORT.N, PORT.S]],
    isSwitch: false,
    isFlatCrossing: true,
    category: 'basic',
  },
  wobbly_straight: {
    name: 'Wackel-Gleis',
    defaultLengthCm: 21.6,
    realDimLabel: '21,6 cm · Welle',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'basic',
  },
  construction: {
    name: 'Prellbock',
    defaultLengthCm: 10.8,
    realDimLabel: '10,8 cm · Ende',
    localPorts: [PORT.W],
    isSwitch: false,
    isStub: true,
    category: 'basic',
  },
  switch_45_left: {
    name: 'Weiche 45° L',
    defaultLengthCm: 14.4,
    realDimLabel: '14,4 cm · 45° L',
    localPorts: [PORT.W, PORT.E, PORT.NE],
    trunk: PORT.W,
    straight: PORT.E,
    diverge: PORT.NE,
    isSwitch: true,
    category: 'switches',
  },
  switch_45_right: {
    name: 'Weiche 45° R',
    defaultLengthCm: 14.4,
    realDimLabel: '14,4 cm · 45° R',
    localPorts: [PORT.W, PORT.E, PORT.SE],
    trunk: PORT.W,
    straight: PORT.E,
    diverge: PORT.SE,
    isSwitch: true,
    category: 'switches',
  },
  switch_y_45: {
    name: 'Y-Weiche 45°',
    defaultLengthCm: 14.4,
    realDimLabel: '14,4 cm · Y 45°',
    localPorts: [PORT.W, PORT.NE, PORT.SE],
    trunk: PORT.W,
    straight: PORT.NE,
    diverge: PORT.SE,
    isSwitch: true,
    isYSwitch: true,
    isCurve: true,
    category: 'switches',
  },
  charger: {
    name: 'Lade-Tankstelle',
    defaultLengthCm: 21.6,
    realDimLabel: '21,6 cm · NFC',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'smart',
  },
  station: {
    name: 'Bahnhof',
    defaultLengthCm: 14.4,
    defaultElevationCm: 0,
    realDimLabel: '14,4 cm · Bahnsteig',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'smart',
  },
  crossing: {
    name: 'Gleisschranke',
    defaultLengthCm: 14.4,
    defaultElevationCm: 0,
    realDimLabel: '14,4 cm · SG90',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    isGate: true,
    category: 'smart',
  },
  burgtor: {
    name: 'Burgtor',
    defaultLengthCm: 14.4,
    defaultElevationCm: 0,
    realDimLabel: '14,4 cm · SG90',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    isGate: true,
    category: 'smart',
  },
  bridge: {
    name: 'Klappbrücke',
    defaultLengthCm: 21.6,
    defaultElevationCm: 7.7,
    realDimLabel: '21,6 cm · +7,7 cm',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'smart',
  },
  ramp: {
    name: 'Rampe / Steigung',
    defaultLengthCm: 15.8,
    defaultElevationCm: 3.7,
    realDimLabel: '15,8 cm · +3,7 cm',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'elevated',
  },
  ramp_curve_left: {
    name: 'Steigungskurve 45° L',
    defaultLengthCm: 14.3,
    defaultElevationCm: 2.6,
    realDimLabel: 'R182 · 45°',
    localPorts: [PORT.W, PORT.NE],
    isSwitch: false,
    isCurve: true,
    category: 'elevated',
  },
  ramp_curve_right: {
    name: 'Steigungskurve 45° R',
    defaultLengthCm: 14.3,
    defaultElevationCm: 2.6,
    realDimLabel: 'R182 · 45°',
    localPorts: [PORT.W, PORT.SE],
    isSwitch: false,
    isCurve: true,
    category: 'elevated',
  },
  elevated: {
    name: 'Holz-Viadukt',
    defaultLengthCm: 21.6,
    defaultElevationCm: 7.7,
    realDimLabel: '21,6 cm · +7,7 cm',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'elevated',
  },
  stone_viaduct: {
    name: 'Stein-Viadukt',
    defaultLengthCm: 21.0,
    defaultElevationCm: 7.7,
    realDimLabel: '21,0 cm · +7,7 cm',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'elevated',
  },
  steel_bridge: {
    name: 'Stahlbrücke',
    defaultLengthCm: 21.6,
    defaultElevationCm: 7.7,
    realDimLabel: '21,6 cm · +7,7 cm',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'elevated',
  },
  overpass: {
    name: 'Überführung',
    defaultLengthCm: 21.6,
    defaultElevationCm: 7.7,
    realDimLabel: '21,6 cm · 2-Eben.',
    localPorts: [PORT.W, PORT.E, PORT.N, PORT.S],
    isSwitch: false,
    isOverpass: true,
    category: 'elevated',
  },
  tunnel: {
    name: 'Berg-Tunnel',
    defaultLengthCm: 21.6,
    defaultElevationCm: 0,
    realDimLabel: '21,6 cm · Berg',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'themed',
  },
  rocky_pass: {
    name: 'Felsen-Pass',
    defaultLengthCm: 18.0,
    defaultElevationCm: 0,
    realDimLabel: '18,0 cm · Fels',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'themed',
  },
  rocky_curve_left: {
    name: 'Felsen-Kurve 45° L',
    defaultLengthCm: 14.3,
    realDimLabel: 'R182 · 45°',
    localPorts: [PORT.W, PORT.NE],
    isSwitch: false,
    isCurve: true,
    category: 'themed',
  },
  rocky_curve_right: {
    name: 'Felsen-Kurve 45° R',
    defaultLengthCm: 14.3,
    realDimLabel: 'R182 · 45°',
    localPorts: [PORT.W, PORT.SE],
    isSwitch: false,
    isCurve: true,
    category: 'themed',
  },
  quarry_tunnel: {
    name: 'Minen-Stollen',
    defaultLengthCm: 21.6,
    defaultElevationCm: -3,
    realDimLabel: '21,6 cm · -3 cm',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    isUnderground: true,
    category: 'themed',
  },
  pirate_bridge: {
    name: 'Piraten-Plankenbrücke',
    defaultLengthCm: 21.6,
    defaultElevationCm: 4,
    realDimLabel: '21,6 cm · +4 cm',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'themed',
  },
  pirate_cave: {
    name: 'Piraten-Schädelhöhle',
    defaultLengthCm: 21.6,
    defaultElevationCm: 0,
    realDimLabel: '21,6 cm · Höhle',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'themed',
  },
  castle_bridge: {
    name: 'Burg-Zugbrücke',
    defaultLengthCm: 21.6,
    defaultElevationCm: 4,
    realDimLabel: '21,6 cm · +4 cm',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'themed',
  },
  castle_wall_track: {
    name: 'Burgmauer-Gleis',
    defaultLengthCm: 21.6,
    defaultElevationCm: 0,
    realDimLabel: '21,6 cm · Mauer',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'themed',
  },
  alpine_pass: {
    name: 'Alm-Hügelpass',
    defaultLengthCm: 21.6,
    defaultElevationCm: 2,
    realDimLabel: '21,6 cm · Alm',
    localPorts: [PORT.W, PORT.E],
    isSwitch: false,
    category: 'themed',
  },
};

export function isGateTile(tile) {
  return Boolean(tile && TILE_CATALOG[tile.type]?.isGate);
}

export function hasBridgeOnTrack(tiles) {
  return Array.isArray(tiles) && tiles.some((t) => t.type === 'bridge');
}

export function oppositePort(p) {
  return (p + 4) % 8;
}

export function rotatePort(port, rotationDeg) {
  const steps = (((Math.round(rotationDeg / 45) % 8) + 8) % 8);
  return (port + steps) % 8;
}

/**
 * For an overpass tile, the upper bridge axis is local W <-> E (rotated by tile.rotation),
 * and the lower underpass axis is local N <-> S.
 */
export function isOverpassUpperPort(tile, worldPort) {
  if (!tile || !TILE_CATALOG[tile.type]?.isOverpass) return false;
  const rot = tile.rotation || 0;
  const upA = rotatePort(PORT.W, rot);
  const upB = rotatePort(PORT.E, rot);
  return worldPort === upA || worldPort === upB;
}

/**
 * Returns the effective elevation (cm) of a tile along the axis matching `worldPort`.
 * On an `overpass`, the upper deck is at `tile.elevationCm` (default 6 cm) and the lower pass
 * is at `tile.lowerElevationCm` (default 0 cm, may be negative for underground mine passes).
 */
export function getTileElevationForPort(tile, worldPort = null) {
  if (!tile) return 0;
  if (TILE_CATALOG[tile.type]?.isOverpass && worldPort !== null && worldPort !== undefined) {
    if (isOverpassUpperPort(tile, worldPort)) {
      const up = Number(tile.elevationCm);
      return Number.isFinite(up) ? Math.max(3, up) : 6;
    }
    const low = Number(tile.lowerElevationCm);
    return Number.isFinite(low) ? low : 0;
  }
  const elev = Number(tile.elevationCm);
  return Number.isFinite(elev) ? elev : 0;
}

export function getTileWorldPorts(tile) {
  const def = TILE_CATALOG[tile.type];
  if (!def) return [];
  return def.localPorts.map((p) => rotatePort(p, tile.rotation || 0));
}

export function getSwitchWorldPorts(tile) {
  const def = TILE_CATALOG[tile.type];
  if (!def || !def.isSwitch) return null;
  const rot = tile.rotation || 0;
  return {
    trunk: rotatePort(def.trunk, rot),
    straight: rotatePort(def.straight, rot),
    diverge: rotatePort(def.diverge, rot),
  };
}

/**
 * Given a tile and the world port from which a train enters,
 * returns the world port it exits through (or null for a dead-end stub).
 */
export function resolveExitPort(tile, entryPort) {
  const def = TILE_CATALOG[tile.type];
  if (!def) return null;

  if (def.isStub) {
    return null;
  }

  if (def.isOverpass || def.isFlatCrossing) {
    const ports = getTileWorldPorts(tile);
    if (!ports.includes(entryPort)) return null;
    return oppositePort(entryPort);
  }

  if (def.isSwitch) {
    const sw = getSwitchWorldPorts(tile);
    const branch = tile.state?.branch === 'diverge' ? 'diverge' : 'straight';
    if (entryPort === sw.trunk) {
      return branch === 'diverge' ? sw.diverge : sw.straight;
    }
    // Trailing-point convergence (coming from straight or diverge always joins trunk)
    if (entryPort === sw.straight || entryPort === sw.diverge) {
      return sw.trunk;
    }
    return null;
  }

  const ports = getTileWorldPorts(tile);
  if (!ports.includes(entryPort)) return null;
  return ports.find((p) => p !== entryPort) ?? null;
}

/**
 * Find tile at grid (x, y)
 */
export function getTileAt(tiles, x, y) {
  return tiles.find((t) => t.x === x && t.y === y) || null;
}

/**
 * Find connected neighbor tile reachable via world `port` of `tile`.
 */
export function getNeighborTile(tiles, tile, port) {
  const delta = PORT_DELTA[port];
  if (!delta) return null;
  const nx = tile.x + delta.dx;
  const ny = tile.y + delta.dy;
  const neighbor = getTileAt(tiles, nx, ny);
  if (!neighbor) return null;
  const neededEntry = oppositePort(port);
  const neighborPorts = getTileWorldPorts(neighbor);
  if (!neighborPorts.includes(neededEntry)) return null;
  return { tile: neighbor, entryPort: neededEntry };
}

/**
 * Validate all tiles in the track layout and return unconnected port markers.
 * Note: construction stubs have 1 port that connects to the network; if that
 * port is connected, it is valid (the dead-end bumper itself is intentional).
 */
export function validateTrack(tiles) {
  const unconnected = [];
  for (const tile of tiles) {
    const ports = getTileWorldPorts(tile);
    for (const port of ports) {
      const neighbor = getNeighborTile(tiles, tile, port);
      if (!neighbor) {
        const pt = PORT_LOCAL_POINT[port];
        unconnected.push({
          tileId: tile.id,
          tileLabel: tile.label,
          port,
          worldX: tile.x * TILE_SIZE + pt.x,
          worldY: tile.y * TILE_SIZE + pt.y,
        });
      }
    }
  }
  return {
    isValid: unconnected.length === 0,
    unconnected,
  };
}

/**
 * Analytical point & tangent heading along a tile segment from entryPort -> exitPort
 * for progress u in [0, 1].
 * Returns { x, y, angleDeg } in world SVG coordinates.
 */
export function evaluateTilePosition(tile, entryPort, exitPort, u) {
  const clampedU = Math.max(0, Math.min(1, u));
  const originX = tile.x * TILE_SIZE;
  const originY = tile.y * TILE_SIZE;

  const p1 = PORT_LOCAL_POINT[entryPort] || { x: 50, y: 50 };

  // Dead-end stub (construction tile): entryPort -> center (50, 50)
  if (exitPort === null || exitPort === undefined) {
    const p2 = { x: 50, y: 50 };
    // Map u in [0, 1] onto entry -> stop point near center
    const lx = p1.x + (p2.x - p1.x) * clampedU;
    const ly = p1.y + (p2.y - p1.y) * clampedU;
    const angleDeg = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
    return { x: originX + lx, y: originY + ly, angleDeg };
  }

  const p2 = PORT_LOCAL_POINT[exitPort];

  // Straight segment across opposite ports
  if (oppositePort(entryPort) === exitPort) {
    const lx = p1.x + (p2.x - p1.x) * clampedU;
    const ly = p1.y + (p2.y - p1.y) * clampedU;
    const angleDeg = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
    return { x: originX + lx, y: originY + ly, angleDeg };
  }

  // Unified G1-continuous Cubic Bezier for all 8-port curves (45°, 90°, diagonal & tight R90!)
  const k = TILE_CATALOG[tile.type]?.curveTension ?? 0.55228475;
  const p1c = { x: p1.x + k * (50 - p1.x), y: p1.y + k * (50 - p1.y) };
  const p2c = { x: p2.x + k * (50 - p2.x), y: p2.y + k * (50 - p2.y) };

  const t = clampedU;
  const inv = 1 - t;
  const b0 = inv * inv * inv;
  const b1 = 3 * inv * inv * t;
  const b2 = 3 * inv * t * t;
  const b3 = t * t * t;

  const lx = b0 * p1.x + b1 * p1c.x + b2 * p2c.x + b3 * p2.x;
  const ly = b0 * p1.y + b1 * p1c.y + b2 * p2c.y + b3 * p2.y;

  const d0 = 3 * inv * inv;
  const d1 = 6 * inv * t;
  const d2 = 3 * t * t;
  let dx = d0 * (p1c.x - p1.x) + d1 * (p2c.x - p1c.x) + d2 * (p2.x - p2c.x);
  let dy = d0 * (p1c.y - p1.y) + d1 * (p2c.y - p1c.y) + d2 * (p2.y - p2c.y);
  if (Math.hypot(dx, dy) < 1e-4) {
    dx = p2.x - p1.x;
    dy = p2.y - p1.y;
  }
  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;

  return { x: originX + lx, y: originY + ly, angleDeg };
}

/**
 * Advances a train position along the track graph by `distanceCm` in `direction` (+1 or -1).
 * Handles forward & reverse traversal, switches, curves, dead-end bumpers, and open tracks.
 * Returns {
 *   tileId, entryPort, exitPort, progress,
 *   crossedTileCenter: Tile | null,   // non-null when train crossed u=0.5 of a tile
 *   hitBumper: boolean,
 *   enteredNewTile: Tile | null
 * }
 */
export function advanceAlongTrack(tiles, pos, distanceCm, direction) {
  const result = {
    tileId: pos.tileId,
    entryPort: pos.entryPort,
    exitPort: pos.exitPort,
    progress: pos.progress,
    crossedTileCenter: null,
    hitBumper: false,
    enteredNewTile: null,
  };

  if (!direction || distanceCm <= 0) return result;

  let currentTile = tiles.find((t) => t.id === result.tileId);
  if (!currentTile) return result;

  // Ensure entry/exit ports stay valid if a switch under/ahead was toggled
  if (result.entryPort === null || result.entryPort === undefined) {
    const ports = getTileWorldPorts(currentTile);
    result.entryPort = ports[0] ?? PORT.W;
    result.exitPort = resolveExitPort(currentTile, result.entryPort);
  }

  let remainingCm = distanceCm;
  let guard = 0;

  while (remainingCm > 0.0001 && guard < 8) {
    guard++;
    const tileLen = Math.max(5, Number(currentTile.lengthCm) || 20);
    const oldProgress = result.progress;
    const isStub = Boolean(TILE_CATALOG[currentTile.type]?.isStub);

    if (direction > 0) {
      // Moving forward: progress 0 -> 1
      const maxProgress = isStub ? 0.62 : 1.0;
      const availCm = (maxProgress - oldProgress) * tileLen;

      if (remainingCm < availCm) {
        result.progress = oldProgress + remainingCm / tileLen;
        if (oldProgress < 0.5 && result.progress >= 0.5) {
          result.crossedTileCenter = currentTile;
        }
        remainingCm = 0;
      } else {
        // Reached end of tile
        if (oldProgress < 0.5 && maxProgress >= 0.5) {
          result.crossedTileCenter = currentTile;
        }
        remainingCm -= Math.max(0, availCm);

        if (isStub) {
          result.progress = maxProgress;
          result.hitBumper = true;
          break;
        }

        // Resolve exit port freshly in case switch was toggled before reaching end
        const exitPort = resolveExitPort(currentTile, result.entryPort);
        result.exitPort = exitPort;
        const next = exitPort !== null ? getNeighborTile(tiles, currentTile, exitPort) : null;

        if (!next) {
          result.progress = 0.98;
          result.hitBumper = true;
          break;
        }

        currentTile = next.tile;
        result.tileId = currentTile.id;
        result.entryPort = next.entryPort;
        result.exitPort = resolveExitPort(currentTile, next.entryPort);
        result.progress = 0;
        result.enteredNewTile = currentTile;
      }
    } else {
      // Moving in reverse: progress 1 -> 0
      const availCm = oldProgress * tileLen;

      if (remainingCm < availCm) {
        result.progress = oldProgress - remainingCm / tileLen;
        if (oldProgress > 0.5 && result.progress <= 0.5) {
          result.crossedTileCenter = currentTile;
        }
        remainingCm = 0;
      } else {
        if (oldProgress > 0.5) {
          result.crossedTileCenter = currentTile;
        }
        remainingCm -= Math.max(0, availCm);

        const prev = getNeighborTile(tiles, currentTile, result.entryPort);
        if (!prev) {
          result.progress = 0.02;
          result.hitBumper = true;
          break;
        }

        // Entering previous tile backwards: its `exitPort` is the port facing our old tile!
        currentTile = prev.tile;
        result.tileId = currentTile.id;
        const backExit = prev.entryPort;
        const backEntry = resolveExitPort(currentTile, backExit);

        if (TILE_CATALOG[currentTile.type]?.isStub) {
          result.entryPort = backExit;
          result.exitPort = null;
          result.progress = 0.05;
          result.hitBumper = true;
          break;
        }

        result.entryPort = backEntry ?? oppositePort(backExit);
        result.exitPort = backExit;
        result.progress = 1.0;
        result.enteredNewTile = currentTile;
      }
    }
  }

  return result;
}

/**
 * Predicts the next RFID-equipped tile along the current route (useful for hardware-mode interpolation).
 */
export function findNextRfidTile(tiles, startPos, direction = 1, maxHops = 14) {
  let tile = tiles.find((t) => t.id === startPos.tileId);
  if (!tile) return null;

  let entryPort = startPos.entryPort;
  let exitPort = startPos.exitPort;
  let totalCm = (direction >= 0 ? 1 - startPos.progress : startPos.progress) * (tile.lengthCm || 20);

  for (let i = 0; i < maxHops; i++) {
    const outPort = direction >= 0 ? resolveExitPort(tile, entryPort) : entryPort;
    if (outPort === null || outPort === undefined) return null;
    const next = getNeighborTile(tiles, tile, outPort);
    if (!next) return null;

    tile = next.tile;
    if (direction >= 0) {
      entryPort = next.entryPort;
      exitPort = resolveExitPort(tile, entryPort);
    } else {
      exitPort = next.entryPort;
      entryPort = resolveExitPort(tile, exitPort) ?? oppositePort(exitPort);
    }

    if (tile.rfidUid) {
      return {
        tile,
        distanceCm: totalCm + (tile.lengthCm || 20) * 0.5,
      };
    }
    totalCm += tile.lengthCm || 20;
  }
  return null;
}

function buildTileArcTable(tile, entryPort, exitPort, steps = 8) {
  if (exitPort === null || exitPort === undefined || oppositePort(entryPort) === exitPort) {
    const p0 = evaluateTilePosition(tile, entryPort, exitPort, 0);
    const p1 = evaluateTilePosition(tile, entryPort, exitPort, 1);
    return [0, Math.hypot(p1.x - p0.x, p1.y - p0.y)];
  }
  const cum = [0];
  let prev = evaluateTilePosition(tile, entryPort, exitPort, 0);
  for (let i = 1; i <= steps; i++) {
    const cur = evaluateTilePosition(tile, entryPort, exitPort, i / steps);
    cum.push(cum[i - 1] + Math.hypot(cur.x - prev.x, cur.y - prev.y));
    prev = cur;
  }
  return cum;
}

function progressToArcLen(cum, u) {
  const n = cum.length - 1;
  if (n <= 0) return 0;
  const f = Math.max(0, Math.min(1, u)) * n;
  const i = Math.min(n - 1, Math.floor(f));
  return cum[i] + (cum[i + 1] - cum[i]) * (f - i);
}

function arcLenToProgress(cum, s) {
  const n = cum.length - 1;
  if (n <= 0 || s <= 0) return 0;
  const total = cum[n];
  if (s >= total || total < 1e-6) return 1;
  for (let i = 0; i < n; i++) {
    if (s <= cum[i + 1]) {
      const segLen = cum[i + 1] - cum[i];
      const frac = segLen > 1e-6 ? (s - cum[i]) / segLen : 0;
      return (i + frac) / n;
    }
  }
  return 1;
}

/**
 * Advances a train position along the track graph by exact SVG arc-length `distancePx`
 * in `direction` (+1 or -1), keeping visual speed constant across straights and curves.
 */
export function advanceAlongTrackPx(tiles, pos, distancePx, direction) {
  const result = {
    tileId: pos.tileId,
    entryPort: pos.entryPort,
    exitPort: pos.exitPort,
    progress: pos.progress,
    crossedTileCenter: null,
    hitBumper: false,
    enteredNewTile: null,
  };

  if (!direction || distancePx <= 0) return result;

  let currentTile = tiles.find((t) => t.id === result.tileId);
  if (!currentTile) return result;

  if (result.entryPort === null || result.entryPort === undefined) {
    const ports = getTileWorldPorts(currentTile);
    result.entryPort = ports[0] ?? PORT.W;
    result.exitPort = resolveExitPort(currentTile, result.entryPort);
  }

  let remainingPx = distancePx;
  let guard = 0;

  while (remainingPx > 0.0001 && guard < 12) {
    guard++;
    const oldProgress = result.progress;
    const isStub = Boolean(TILE_CATALOG[currentTile.type]?.isStub);
    const cum = buildTileArcTable(currentTile, result.entryPort, result.exitPort, 12);
    const curS = progressToArcLen(cum, oldProgress);

    if (direction > 0) {
      const maxProgress = isStub ? 0.62 : 1.0;
      const maxS = progressToArcLen(cum, maxProgress);
      const availPx = Math.max(0, maxS - curS);

      if (remainingPx < availPx) {
        result.progress = arcLenToProgress(cum, curS + remainingPx);
        if (oldProgress < 0.5 && result.progress >= 0.5) {
          result.crossedTileCenter = currentTile;
        }
        remainingPx = 0;
      } else {
        if (oldProgress < 0.5 && maxProgress >= 0.5) {
          result.crossedTileCenter = currentTile;
        }
        remainingPx -= availPx;

        if (isStub) {
          result.progress = maxProgress;
          result.hitBumper = true;
          break;
        }

        const exitPort = resolveExitPort(currentTile, result.entryPort);
        result.exitPort = exitPort;
        const next = exitPort !== null ? getNeighborTile(tiles, currentTile, exitPort) : null;

        if (!next) {
          result.progress = 0.98;
          result.hitBumper = true;
          break;
        }

        currentTile = next.tile;
        result.tileId = currentTile.id;
        result.entryPort = next.entryPort;
        result.exitPort = resolveExitPort(currentTile, next.entryPort);
        result.progress = 0;
        result.enteredNewTile = currentTile;
      }
    } else {
      const availPx = Math.max(0, curS);

      if (remainingPx < availPx) {
        result.progress = arcLenToProgress(cum, curS - remainingPx);
        if (oldProgress > 0.5 && result.progress <= 0.5) {
          result.crossedTileCenter = currentTile;
        }
        remainingPx = 0;
      } else {
        if (oldProgress > 0.5) {
          result.crossedTileCenter = currentTile;
        }
        remainingPx -= availPx;

        const prev = getNeighborTile(tiles, currentTile, result.entryPort);
        if (!prev) {
          result.progress = 0.02;
          result.hitBumper = true;
          break;
        }

        currentTile = prev.tile;
        result.tileId = currentTile.id;
        const backExit = prev.entryPort;
        const backEntry = resolveExitPort(currentTile, backExit);

        if (TILE_CATALOG[currentTile.type]?.isStub) {
          result.entryPort = backExit;
          result.exitPort = null;
          result.progress = 0.05;
          result.hitBumper = true;
          break;
        }

        result.entryPort = backEntry ?? oppositePort(backExit);
        result.exitPort = backExit;
        result.progress = 1.0;
        result.enteredNewTile = currentTile;
      }
    }
  }

  return result;
}

/**
 * Traces a point `offsetPx` SVG pixels behind (offsetPx < 0) or ahead (offsetPx > 0) of `pos`
 * along the exact track arc-length (independent of each tile's real-world `lengthCm`).
 */
export function traceTrackOffsetPx(tiles, pos, offsetPx) {
  if (!pos || !pos.tileId || Math.abs(offsetPx) < 0.05) {
    return pos ? { ...pos, hitBumper: false } : null;
  }
  const result = {
    tileId: pos.tileId,
    entryPort: pos.entryPort,
    exitPort: pos.exitPort,
    progress: pos.progress,
    hitBumper: false,
  };
  let currentTile = tiles.find((t) => t.id === result.tileId);
  if (!currentTile) return result;

  if (result.entryPort === null || result.entryPort === undefined) {
    const ports = getTileWorldPorts(currentTile);
    result.entryPort = ports[0] ?? PORT.W;
    result.exitPort = resolveExitPort(currentTile, result.entryPort);
  }

  const dir = offsetPx >= 0 ? 1 : -1;
  let remainingPx = Math.abs(offsetPx);
  let guard = 0;

  while (remainingPx > 0.01 && guard < 12) {
    guard++;
    const isStub = Boolean(TILE_CATALOG[currentTile.type]?.isStub);
    const cum = buildTileArcTable(currentTile, result.entryPort, result.exitPort, 8);
    const totalPx = cum[cum.length - 1];
    const curS = progressToArcLen(cum, result.progress);

    if (dir > 0) {
      const maxProgress = isStub ? 0.62 : 1.0;
      const maxS = progressToArcLen(cum, maxProgress);
      const availPx = Math.max(0, maxS - curS);

      if (remainingPx < availPx) {
        result.progress = arcLenToProgress(cum, curS + remainingPx);
        remainingPx = 0;
      } else {
        remainingPx -= availPx;
        if (isStub) {
          result.progress = maxProgress;
          result.hitBumper = true;
          break;
        }
        const exitPort = resolveExitPort(currentTile, result.entryPort);
        result.exitPort = exitPort;
        const next = exitPort !== null ? getNeighborTile(tiles, currentTile, exitPort) : null;
        if (!next) {
          result.progress = 0.98;
          result.hitBumper = true;
          break;
        }
        currentTile = next.tile;
        result.tileId = currentTile.id;
        result.entryPort = next.entryPort;
        result.exitPort = resolveExitPort(currentTile, next.entryPort);
        result.progress = 0;
      }
    } else {
      const availPx = Math.max(0, curS);
      if (remainingPx < availPx) {
        result.progress = arcLenToProgress(cum, curS - remainingPx);
        remainingPx = 0;
      } else {
        remainingPx -= availPx;
        const prev = getNeighborTile(tiles, currentTile, result.entryPort);
        if (!prev) {
          result.progress = 0.02;
          result.hitBumper = true;
          break;
        }
        currentTile = prev.tile;
        result.tileId = currentTile.id;
        const backExit = prev.entryPort;
        const backEntry = resolveExitPort(currentTile, backExit);
        if (TILE_CATALOG[currentTile.type]?.isStub) {
          result.entryPort = backExit;
          result.exitPort = null;
          result.progress = 0.05;
          result.hitBumper = true;
          break;
        }
        result.entryPort = backEntry ?? oppositePort(backExit);
        result.exitPort = backExit;
        result.progress = 1.0;
      }
    }
  }

  return result;
}

/**
 * Traces a point `offsetCm` behind (offsetCm < 0) or ahead (offsetCm > 0) of `pos`
 * along the track graph without mutating `pos`. Used to articulate trailing wagons
 * (e.g., the 2-wagon Coal Tender) accurately around curves, switches, and grades.
 */
export function traceTrackOffset(tiles, pos, offsetCm) {
  if (!pos || !pos.tileId || Math.abs(offsetCm) < 0.01) {
    return pos ? { ...pos } : null;
  }
  const dir = offsetCm >= 0 ? 1 : -1;
  const res = advanceAlongTrack(tiles, pos, Math.abs(offsetCm), dir);
  return {
    tileId: res.tileId,
    entryPort: res.entryPort,
    exitPort: res.exitPort,
    progress: res.progress,
    hitBumper: res.hitBumper,
  };
}

/**
 * Find any valid initial placement on the track for a train.
 */
export function getDefaultPlacement(tiles, preferredTileId = null) {
  const tile =
    (preferredTileId && tiles.find((t) => t.id === preferredTileId)) ||
    tiles.find((t) => t.type === 'charger') ||
    tiles[0];

  if (!tile) {
    return { tileId: null, entryPort: PORT.W, exitPort: PORT.E, progress: 0.5 };
  }

  const ports = getTileWorldPorts(tile);
  const entryPort = ports[0] ?? PORT.W;
  const exitPort = resolveExitPort(tile, entryPort);
  return {
    tileId: tile.id,
    entryPort,
    exitPort,
    progress: 0.5,
  };
}
