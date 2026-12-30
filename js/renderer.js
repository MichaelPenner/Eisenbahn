/**
 * Interactive 2.5D SVG Track Map Renderer
 * - Unified C1-continuous 2.5D elevation engine (supports -8 cm deep underground mines to +12 cm sky viaducts!)
 * - Globally layered wood / tie-grain / carved-groove / satin-rail passes for 100% seam-free rail joints
 * - Smooth 60fps 2.5D bascule Klappbrücke (drawbridge) animation with flanking towers & beacons
 * - Smooth 60fps 2.5D Schranke (level crossing) animation with unmistakable closed-gate indicators
 * - Articulated 2-wagon Coal Train (Steam Locomotive + Wired Drawbar + Coal Tender following track spline!)
 * - Single unified 3D diorama camera with ambient sway, subtle pointer parallax & train-follow dynamics
 */

import {
  TILE_SIZE,
  TILE_CATALOG,
  PORT,
  PORT_LOCAL_POINT,
  evaluateTilePosition,
  getNeighborTile,
  getTileElevationForPort,
  getTileWorldPorts,
  isGateTile,
  isOverpassUpperPort,
  oppositePort,
  rotatePort,
  traceTrackOffsetPx,
  validateTrack,
  PORT_DELTA,
  getTileAt,
} from './track-graph.js?v=2.21';
import {
  SCENERY_CATALOG,
  renderTrainBodySVG,
  renderCoalTenderSVG,
  renderSceneryBaseSVG,
  renderUprightScenerySVG,
} from './scenery.js?v=2.21';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ELEV_LIFT_PX_PER_CM = 4.2; // Dramatic yet crisp 2.5D vertical lift (-4cm -> +7cm = 46.2px travel!)
const ELEV_LIFT_PX_PER_CM_TERRAIN = 5.8; // Extra height contrast for Pirate, Knight & Alpine dioramas
function getLiftPerCmForTheme(theme, mode = 'dashboard') {
  if (mode !== 'dashboard') return 0;
  if (theme === 'pirate_island' || theme === 'knight_castle' || theme === 'alpine_hills') {
    return ELEV_LIFT_PX_PER_CM_TERRAIN;
  }
  return ELEV_LIFT_PX_PER_CM;
}

function lerpHexColor(hexA, hexB, t) {
  const f = Math.max(0, Math.min(1, t));
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * f);
  const g = Math.round(((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * f);
  const bl = Math.round((a & 255) + ((b & 255) - (a & 255)) * f);
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}

function getTileSegmentPortPairs(tile, includeOverpassUpper = false) {
  const def = TILE_CATALOG[tile.type];
  if (!def) return [[PORT.W, PORT.E]];
  const rot = tile.rotation || 0;
  if (def.isStub) return [[rotatePort(PORT.W, rot), null]];
  if (def.isOverpass) {
    return includeOverpassUpper
      ? [[rotatePort(PORT.W, rot), rotatePort(PORT.E, rot)]]
      : [[rotatePort(PORT.N, rot), rotatePort(PORT.S, rot)]];
  }
  if (def.isFlatCrossing) {
    const pairs = def.crossingPairs || [
      [PORT.W, PORT.E],
      [PORT.N, PORT.S],
    ];
    return pairs.map(([a, b]) => [rotatePort(a, rot), rotatePort(b, rot)]);
  }
  if (def.isDoubleCurve) {
    return [
      [rotatePort(PORT.W, rot), rotatePort(PORT.N, rot)],
      [rotatePort(PORT.E, rot), rotatePort(PORT.S, rot)],
    ];
  }
  if (def.isSwitch) {
    const trunk = rotatePort(def.trunk, rot);
    return [
      [trunk, rotatePort(def.straight, rot)],
      [trunk, rotatePort(def.diverge, rot)],
    ];
  }
  const ports = getTileWorldPorts(tile);
  return ports.length >= 2 ? [[ports[0], ports[1]]] : [[PORT.W, PORT.E]];
}

function getSharedPortElevation(tiles, tile, port) {
  if (port === null || port === undefined) return getTileElevationForPort(tile, null);
  const own = getTileElevationForPort(tile, port);
  const nb = getNeighborTile(tiles, tile, port);
  if (!nb) return own;
  const other = getTileElevationForPort(nb.tile, nb.entryPort);
  return (own + other) / 2;
}

/**
 * Quadratic Bezier elevation blend with control points (eA, eMid, eB).
 * Guarantees:
 *  - Exact endpoint match: e(0) = eA, e(1) = eB
 *  - C1 slope continuity across every tile boundary where ePort = (e1 + e2) / 2
 *  - Zero overshoot / ripples, and full support for negative underground elevations (-8..+12 cm)
 */
function sampleSmoothElevation(u, eA, eMid, eB) {
  const t = Math.max(0, Math.min(1, u));
  const inv = 1 - t;
  const val = inv * inv * eA + 2 * inv * t * eMid + t * t * eB;
  return Math.max(-8, Math.min(12, val));
}

function isUndergroundTile(tile) {
  if (!tile) return false;
  if (tile.type === 'quarry_tunnel') return true;
  if (tile.state?.underground) return true;
  if (tile.type === 'overpass' && tile.state?.undergroundLower) return true;
  return false;
}

/**
 * Evaluates a point in true 2.5D lifted/sunken space along a tile segment (pA -> pB at u in [0,1]).
 */
function evaluateLiftedTilePoint(tiles, tile, pA, pB, u, liftPerCm) {
  const pos = evaluateTilePosition(tile, pA, pB, u);
  const eMid = getTileElevationForPort(tile, pA);
  const eA = getSharedPortElevation(tiles, tile, pA);
  const eB = pB === null || pB === undefined ? eMid : getSharedPortElevation(tiles, tile, pB);
  const e = sampleSmoothElevation(u, eA, eMid, eB);
  const liftY = e * liftPerCm;

  let angleDeg25D = pos.angleDeg;
  if (liftPerCm > 0.01 && (Math.abs(eB - eA) > 0.05 || Math.abs(eMid - eA) > 0.05)) {
    const eps = 0.025;
    const u0 = Math.max(0, u - eps);
    const u1 = Math.min(1, u + eps);
    const p0 = evaluateTilePosition(tile, pA, pB, u0);
    const p1 = evaluateTilePosition(tile, pA, pB, u1);
    const l0 = sampleSmoothElevation(u0, eA, eMid, eB) * liftPerCm;
    const l1 = sampleSmoothElevation(u1, eA, eMid, eB) * liftPerCm;
    const dx = p1.x - p0.x;
    const dy = (p1.y - l1) - (p0.y - l0);
    if (Math.hypot(dx, dy) > 0.01) {
      angleDeg25D = (Math.atan2(dy, dx) * 180) / Math.PI;
    }
  }

  return {
    gx: pos.x,
    gy: pos.y,
    x: pos.x,
    y: pos.y - liftY,
    e,
    liftY,
    angleDeg: pos.angleDeg,
    angleDeg25D,
  };
}

/**
 * Samples a tile segment into lifted 2.5D polylines with a tiny 0.65px tangent bleed at connected ends
 * so butt-capped segments weld together with 0.0px hairline gaps and 0.0px groove overdraw!
 */
function sampleSegmentGeometry(tiles, tile, pA, pB, liftPerCm, steps = 12, bleedPx = 0.65) {
  const eMid = getTileElevationForPort(tile, pA);
  const eA = getSharedPortElevation(tiles, tile, pA);
  const eB = pB === null || pB === undefined ? eMid : getSharedPortElevation(tiles, tile, pB);

  const def = TILE_CATALOG[tile.type];
  const effSteps = (def?.isCurve || def?.isSwitch) ? Math.max(steps, 18) : steps;

  const center = [];
  const leftG = [];
  const rightG = [];
  const leftRail = [];
  const rightRail = [];
  const samples = [];

  for (let i = 0; i <= effSteps; i++) {
    const u = i / effSteps;
    const pos = evaluateTilePosition(tile, pA, pB, u);
    const e = sampleSmoothElevation(u, eA, eMid, eB);
    const ly = pos.y - e * liftPerCm;
    const rad = (pos.angleDeg * Math.PI) / 180;
    const nx = -Math.sin(rad);
    const ny = Math.cos(rad);

    center.push({ x: pos.x, y: ly });
    leftG.push({ x: pos.x + nx * 8, y: ly + ny * 8 });
    rightG.push({ x: pos.x - nx * 8, y: ly - ny * 8 });
    leftRail.push({ x: pos.x + nx * 21.5, y: ly + ny * 21.5 });
    rightRail.push({ x: pos.x - nx * 21.5, y: ly - ny * 21.5 });
    samples.push({ gx: pos.x, gy: pos.y, x: pos.x, y: ly, e, nx, ny, angleDeg: pos.angleDeg });
  }

  // Compute exact analytical lifted 2.5D endpoint tangents so butt-capped bleeds weld with 0.00° kink!
  const evalLifted = (u) => {
    const p = evaluateTilePosition(tile, pA, pB, u);
    return { x: p.x, y: p.y - sampleSmoothElevation(u, eA, eMid, eB) * liftPerCm };
  };
  const s0 = evalLifted(0);
  const s0d = evalLifted(0.002);
  const len0 = Math.hypot(s0d.x - s0.x, s0d.y - s0.y) || 1;
  const t0x = (s0d.x - s0.x) / len0;
  const t0y = (s0d.y - s0.y) / len0;

  const s1d = evalLifted(0.998);
  const s1 = evalLifted(1);
  const len1 = Math.hypot(s1.x - s1d.x, s1.y - s1d.y) || 1;
  const t1x = (s1.x - s1d.x) / len1;
  const t1y = (s1.y - s1d.y) / len1;

  // Add subtle tangent bleed at start/end along exact endpoint tangents to eliminate subpixel seams
  const bleedPolyline = (pts, bleedStart, bleedEnd) => {
    if (pts.length < 2) return pts;
    const out = pts.map((p) => ({ x: p.x, y: p.y }));
    if (bleedStart > 0) {
      out[0].x -= t0x * bleedStart;
      out[0].y -= t0y * bleedStart;
    }
    if (bleedEnd > 0) {
      const n = out.length - 1;
      out[n].x += t1x * bleedEnd;
      out[n].y += t1y * bleedEnd;
    }
    return out;
  };

  const bStart = pA !== null && pA !== undefined ? bleedPx : 0;
  const bEnd = pB !== null && pB !== undefined ? bleedPx : 0;

  return {
    eA,
    eMid,
    eB,
    samples,
    center: bleedPolyline(center, bStart, bEnd),
    centerRaw: center,
    leftG: bleedPolyline(leftG, bStart, bEnd),
    rightG: bleedPolyline(rightG, bStart, bEnd),
    leftRail,
    rightRail,
  };
}

function buildPolylinePath(pts) {
  return pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

function getWoodPaletteForElevation(elevCm) {
  if (elevCm < -0.5) {
    // Underground mine: warm moody lantern-lit weathered timber
    const mineT = Math.max(0, Math.min(1, (-elevCm) / 4));
    return {
      woodBody: lerpHexColor('#DFBA82', '#C59A63', mineT),
      woodCrown: lerpHexColor('#EDD09E', '#DFBA82', mineT),
      woodEdge: lerpHexColor('#6F4A28', '#4A2F18', mineT),
      grooveOuter: lerpHexColor('#8A5C31', '#694221', mineT),
      grooveDeep: lerpHexColor('#5A381C', '#38210E', mineT),
      railGleam: lerpHexColor('#C4CED8', '#F6D992', mineT), // warm lantern glint on underground rails!
      grainTick: lerpHexColor('#B48650', '#8F6235', mineT),
      railSheenOp: (0.68 + mineT * 0.16).toFixed(2),
    };
  }
  const elevT = Math.max(0, Math.min(1, elevCm / 7));
  return {
    woodBody: lerpHexColor('#DFBA82', '#F7DDA8', elevT),
    woodCrown: lerpHexColor('#EDD09E', '#FFF0CA', elevT),
    woodEdge: lerpHexColor('#6F4A28', '#8D6138', elevT),
    grooveOuter: lerpHexColor('#8A5C31', '#A67240', elevT),
    grooveDeep: lerpHexColor('#5A381C', '#6E4624', elevT),
    railGleam: lerpHexColor('#C4CED8', '#EEF4FA', elevT),
    grainTick: lerpHexColor('#B48650', '#CCA068', elevT),
    railSheenOp: (0.74 + elevT * 0.24).toFixed(2),
  };
}

function detectTileTerrainBiome(tile, state, theme) {
  const scenery = state.track.scenery || [];
  if (scenery.some((s) => s.type === 'river' && s.x === tile.x && s.y === tile.y)) {
    return 'water_river';
  }
  if (theme === 'ferris_mine') {
    // Sparkling Ferris Island River under Klappbrücke (x = 3..4, y = 1) AND Ocean Strait viaduct (x = 5, y = 1)
    if (tile.y === 1 && tile.x >= 3 && tile.x <= 5) {
      return 'water_river';
    }
    // Ocean Strait low mine sea-causeway (x = 5, y = 3)
    if (tile.x === 5 && tile.y === 3) {
      return 'water_ocean';
    }
    // Mountain Rock Island & Deep Cut-Away Mine (x >= 6)
    if (isUndergroundTile(tile) || tile.x >= 6) {
      return 'mine';
    }
    // Ferris Island sandy beaches & outer coast
    if (tile.y >= 5 || tile.x <= 1) {
      return 'beach';
    }
    return 'land';
  }
  if (theme === 'christmas_living_room') {
    return 'living_room';
  }
  if (theme === 'pirate_island') {
    if (tile.type === 'pirate_bridge' || (tile.y === 1 && tile.x === 7) || (tile.y === 5 && tile.x === 5)) return 'water_ocean';
    if (tile.y >= 5 || tile.x <= 1) return 'beach';
    return 'land';
  }
  if (theme === 'knight_castle') {
    if (tile.type === 'castle_bridge' || (tile.y === 1 && tile.x >= 6 && tile.x <= 7)) return 'water_river';
    return 'land';
  }
  if (theme === 'alpine_hills' || theme === 'meadow') {
    if (theme === 'alpine_hills' && ((tile.y === 1 && (tile.x === 6 || tile.x === 7)) || (tile.y === 5 && tile.x === 6))) {
      return 'water_river';
    }
    return isUndergroundTile(tile) ? 'mine' : 'land';
  }
  return isUndergroundTile(tile) ? 'mine' : 'land';
}

const BIOME_BED_PALETTE = {
  land: {
    blend: '#4B7D44',
    blendOpacity: 0.24,
    edge: '#4A4334',
    edgeOpacity: 0.28,
    shoulder: '#857B62',
    shoulderOpacity: 0.68,
  },
  living_room: {
    blend: '#78350F',
    blendOpacity: 0.22,
    edge: '#451A03',
    edgeOpacity: 0.30,
    shoulder: '#92400E',
    shoulderOpacity: 0.34,
  },
  beach: {
    blend: '#D6AE66',
    blendOpacity: 0.38,
    edge: '#9C7B47',
    edgeOpacity: 0.28,
    shoulder: '#C9A970',
    shoulderOpacity: 0.74,
  },
  mine: {
    blend: '#4A3423',
    blendOpacity: 0.45,
    edge: '#24170E',
    edgeOpacity: 0.48,
    shoulder: '#6E5038',
    shoulderOpacity: 0.85,
  },
  water_river: {
    blend: '#2484A8',
    blendOpacity: 0,
    edge: '#3D4852',
    edgeOpacity: 0.35,
    shoulder: '#7C776E',
    shoulderOpacity: 0.85,
  },
  water_ocean: {
    blend: '#1F80A8',
    blendOpacity: 0,
    edge: '#292524',
    edgeOpacity: 0.65,
    shoulder: '#6B5A4E',
    shoulderOpacity: 0.94,
  },
};

/**
 * Generates wooden trestle bents, X-bracing, 3D beam side-fascia, or ocean causeway piers
 * for a sampled segment in 2.5D space.
 */
function renderSegmentSubstructure(tile, geom, liftPerCm, biome, theme = 'ferris_mine') {
  let html = '';
  const { samples, eA, eMid, eB } = geom;
  const maxE = Math.max(eA, eMid, eB);
  const minE = Math.min(eA, eMid, eB);
  const isWater = biome === 'water_river' || biome === 'water_ocean';

  // 0. Ocean Strait Stone-and-Timber Sea Causeway (connects Mountain Mine Portal to Ferris Island across x=5!)
  if (biome === 'water_ocean' && tile.state?.seaCauseway) {
    const dCenter = buildPolylinePath(geom.center);
    const sMid = samples[6];
    const footY = sMid.y + 24;
    html += `
      <ellipse cx="${(sMid.x - 20).toFixed(1)}" cy="${(footY + 2).toFixed(1)}" rx="14" ry="4.5" fill="#0F4C75" opacity="0.45"/>
      <ellipse cx="${(sMid.x - 20).toFixed(1)}" cy="${(footY + 1).toFixed(1)}" rx="12" ry="3.5" fill="none" stroke="#E0F7FA" stroke-width="1.6" opacity="0.88"/>
      <ellipse cx="${(sMid.x + 18).toFixed(1)}" cy="${(footY + 2).toFixed(1)}" rx="14" ry="4.5" fill="#0F4C75" opacity="0.45"/>
      <ellipse cx="${(sMid.x + 18).toFixed(1)}" cy="${(footY + 1).toFixed(1)}" rx="12" ry="3.5" fill="none" stroke="#E0F7FA" stroke-width="1.6" opacity="0.88"/>
      <rect x="${(sMid.x - 26).toFixed(1)}" y="${(sMid.y + 14).toFixed(1)}" width="12" height="14" rx="2" fill="#57534E" stroke="#1B314C" stroke-width="1.5"/>
      <rect x="${(sMid.x + 12).toFixed(1)}" y="${(sMid.y + 14).toFixed(1)}" width="12" height="14" rx="2" fill="#57534E" stroke="#1B314C" stroke-width="1.5"/>
      <path d="${dCenter}" fill="none" stroke="#E0F7FA" stroke-width="52" stroke-linecap="butt" opacity="0.22"/>
      <path d="${dCenter}" fill="none" stroke="#292524" stroke-width="46" stroke-linecap="butt"/>
      <path d="${dCenter}" fill="none" stroke="#78716C" stroke-width="42" stroke-linecap="butt"/>
    `;
    return html;
  }

  // 1. Sunken Mine Approach Trench / Retaining Walls (for ramps plunging underground e < -0.4 cm!)
  if (minE < -0.4 && !isUndergroundTile(tile)) {
    const wallPtsL = [];
    const wallPtsR = [];
    for (const s of samples) {
      const depth = Math.max(0, -s.e);
      const w = 23 + depth * 1.4;
      wallPtsL.push(`${(s.x + s.nx * w).toFixed(1)},${(s.y + s.ny * w).toFixed(1)}`);
      wallPtsR.push(`${(s.x - s.nx * w).toFixed(1)},${(s.y - s.ny * w).toFixed(1)}`);
    }
    html += `
      <path d="M ${wallPtsL.join(' L ')} L ${wallPtsR.reverse().join(' L ')} Z" fill="#2A1C13" opacity="0.72"/>
      <path d="${buildPolylinePath(geom.center)}" fill="none" stroke="#5E402B" stroke-width="48" stroke-linecap="butt" opacity="0.52"/>
    `;
  }

  // 2. Elevated Wooden / Stone Viaduct / Steel Truss / Pirate Bamboo Scaffolding / Castle Wall Trestle Bents & Side-Fascia
  if (liftPerCm > 0 && maxE >= 0.7) {
    const isStoneViaduct = tile.type === 'stone_viaduct';
    const isSteelBridge = tile.type === 'steel_bridge';
    const isCastleBridge = tile.type === 'castle_bridge';
    const isCastleWall = tile.type === 'castle_wall_track';
    const isPirateBridge = tile.type === 'pirate_bridge';
    const isBambooScaffolding = theme === 'pirate_island' && !isSteelBridge && !isStoneViaduct;
    const isKnightWallSupport = theme === 'knight_castle' && !isCastleBridge && !isSteelBridge && maxE >= 0.7;
    const isAlpineStoneSupport = theme === 'alpine_hills' && !isSteelBridge && !isStoneViaduct && maxE >= 1.2;
    const isStoneFamily = isStoneViaduct || isCastleBridge || isCastleWall || isAlpineStoneSupport;
    const pierFill = isSteelBridge ? '#475569' : isBambooScaffolding ? '#A39B43' : (isCastleWall || isKnightWallSupport) ? '#7C8A9B' : isAlpineStoneSupport ? '#8E9AA8' : isStoneFamily ? '#94A3B8' : isPirateBridge ? '#6B4226' : '#7D4E32';
    const pierHi = isSteelBridge ? '#94A3B8' : isBambooScaffolding ? '#DDD382' : (isCastleWall || isKnightWallSupport) ? '#CBD5E1' : isStoneFamily ? '#CBD5E1' : '#C48B56';
    const footFill = isSteelBridge ? '#334155' : isBambooScaffolding ? '#5C4A22' : (isCastleWall || isKnightWallSupport) ? '#475569' : isStoneFamily ? '#475569' : '#4A2D19';
    const fasciaFill = isSteelBridge ? '#3B506B' : isBambooScaffolding ? '#8F8238' : (isCastleWall || isKnightWallSupport) ? '#64748B' : isStoneFamily ? '#64748B' : isPirateBridge ? '#7D4E32' : '#8C5633';
    const sLast = samples.length - 1;
    const bentIndices = [Math.round(sLast / 6), Math.round(sLast * 0.5), Math.round((sLast * 5) / 6)];
    const bents = [];
    for (const bi of bentIndices) {
      const s = samples[bi];
      if (!s || s.e < 0.65) continue;
      const dropH = Math.max(7, s.e * liftPerCm);
      const isVertSeg = Math.abs(Math.sin((s.angleDeg * Math.PI) / 180)) > 0.62;
      bents.push({ ...s, dropH, isVertSeg });
    }

    const drawBambooNodes = (x, topY, legLen, w) => {
      let nodes = '';
      for (let ny = topY + 9; ny < topY + legLen - 4; ny += 11) {
        nodes += `<line x1="${(x - w * 0.52).toFixed(1)}" y1="${ny.toFixed(1)}" x2="${(x + w * 0.52).toFixed(1)}" y2="${ny.toFixed(1)}" stroke="#4B3E1B" stroke-width="1.35"/>`;
      }
      return nodes;
    };

    for (let k = 0; k < bents.length; k++) {
      const b = bents[k];
      if (b.isVertSeg) {
        const spreadX = 18;
        const legLen = Math.round(b.dropH + 7);
        if (isCastleWall || isKnightWallSupport) {
          // Solid gray-bricked vertical castle rampart wall filling between buttresses
          const wTop = b.y + 3;
          const wBot = wTop + legLen;
          html += `<rect x="${(b.x - spreadX).toFixed(1)}" y="${wTop.toFixed(1)}" width="${(spreadX * 2).toFixed(1)}" height="${legLen}" fill="#7C8A9B" stroke="#1B314C" stroke-width="1.35" opacity="0.96"/>`;
          for (let my = wTop + 10; my < wBot - 3; my += 10) {
            const rowIdx = Math.round((my - wTop) / 10);
            const vx = rowIdx % 2 === 0 ? b.x - 4 : b.x + 6;
            html += `<line x1="${(b.x - spreadX + 1).toFixed(1)}" y1="${my.toFixed(1)}" x2="${(b.x + spreadX - 1).toFixed(1)}" y2="${my.toFixed(1)}" stroke="#475569" stroke-width="1.15"/>`;
            if (my + 10 <= wBot) {
              html += `<line x1="${vx.toFixed(1)}" y1="${my.toFixed(1)}" x2="${vx.toFixed(1)}" y2="${(my + 10).toFixed(1)}" stroke="#475569" stroke-width="1.05"/>`;
            }
          }
          if (legLen > 18) {
            html += `<rect x="${(b.x - 1.8).toFixed(1)}" y="${(wTop + legLen * 0.32).toFixed(1)}" width="3.6" height="9" rx="1" fill="#1E293B" opacity="0.82"/>`;
          }
        }
        for (const side of [-1, 1]) {
          const lx = b.x + side * spreadX;
          const topY = b.y + 3;
          const footY = topY + legLen;
          if (isWater) {
            html += `<ellipse cx="${lx.toFixed(1)}" cy="${(footY + 1).toFixed(1)}" rx="7" ry="2.6" fill="none" stroke="#E0F7FA" stroke-width="1.4" opacity="0.85"/>`;
          } else {
            html += `<ellipse cx="${(lx + 2).toFixed(1)}" cy="${(footY + 1.5).toFixed(1)}" rx="6.2" ry="2.2" fill="#132338" opacity="0.28"/>`;
          }
          html += `
            <rect x="${(lx - 3.5).toFixed(1)}" y="${topY.toFixed(1)}" width="7" height="${legLen}" rx="1.6" fill="${pierFill}" stroke="#1B314C" stroke-width="1.4"/>
            <rect x="${(lx - 3.5).toFixed(1)}" y="${topY.toFixed(1)}" width="2.3" height="${legLen}" fill="${pierHi}" opacity="0.68"/>
            ${isBambooScaffolding ? drawBambooNodes(lx, topY, legLen, 7) : ''}
          `;
        }
        if (isBambooScaffolding) {
          for (let byOff = 14; byOff < legLen - 4; byOff += 16) {
            const ty = b.y + 3 + byOff;
            const prevY = Math.max(b.y + 3, ty - 16);
            html += `
              <line x1="${(b.x - spreadX).toFixed(1)}" y1="${ty.toFixed(1)}" x2="${(b.x + spreadX).toFixed(1)}" y2="${ty.toFixed(1)}" stroke="${footFill}" stroke-width="2.4"/>
              <line x1="${(b.x - spreadX).toFixed(1)}" y1="${prevY.toFixed(1)}" x2="${(b.x + spreadX).toFixed(1)}" y2="${ty.toFixed(1)}" stroke="#C8B968" stroke-width="1.9" stroke-linecap="round"/>
              <line x1="${(b.x + spreadX).toFixed(1)}" y1="${prevY.toFixed(1)}" x2="${(b.x - spreadX).toFixed(1)}" y2="${ty.toFixed(1)}" stroke="#C8B968" stroke-width="1.9" stroke-linecap="round"/>
              <circle cx="${(b.x - spreadX).toFixed(1)}" cy="${ty.toFixed(1)}" r="2" fill="#5C3A21"/>
              <circle cx="${(b.x + spreadX).toFixed(1)}" cy="${ty.toFixed(1)}" r="2" fill="#5C3A21"/>
            `;
          }
        } else {
          const midBraceY = b.y + 3 + legLen * 0.56;
          html += `<line x1="${(b.x - spreadX).toFixed(1)}" y1="${midBraceY.toFixed(1)}" x2="${(b.x + spreadX).toFixed(1)}" y2="${midBraceY.toFixed(1)}" stroke="${footFill}" stroke-width="2.4"/>`;
        }
      } else {
        const topY = b.y + 17;
        const footY = b.gy + 15;
        const legLen = Math.max(7, footY - topY);
        if (isWater) {
          html += `
            <ellipse cx="${b.x.toFixed(1)}" cy="${(footY + 2).toFixed(1)}" rx="12" ry="4" fill="#175B80" opacity="0.44"/>
            <ellipse cx="${b.x.toFixed(1)}" cy="${(footY + 1).toFixed(1)}" rx="10.5" ry="3.2" fill="none" stroke="#E8FAFF" stroke-width="1.6" opacity="0.9"/>
          `;
        } else {
          html += `
            <ellipse cx="${(b.x + 2.2).toFixed(1)}" cy="${(footY + 2).toFixed(1)}" rx="9.5" ry="3.2" fill="#0D1824" opacity="0.28"/>
            <rect x="${(b.x - 6.5).toFixed(1)}" y="${(footY - 2.5).toFixed(1)}" width="13" height="4.5" rx="1.4" fill="${footFill}" stroke="#1B314C" stroke-width="1.2"/>
          `;
        }
        html += `
          <rect x="${(b.x - 4.8).toFixed(1)}" y="${topY.toFixed(1)}" width="9.6" height="${legLen.toFixed(1)}" rx="1.6" fill="${pierFill}" stroke="#1B314C" stroke-width="1.5"/>
          <rect x="${(b.x - 4.8).toFixed(1)}" y="${topY.toFixed(1)}" width="3.0" height="${legLen.toFixed(1)}" rx="1" fill="${pierHi}" opacity="0.72"/>
          ${isBambooScaffolding ? drawBambooNodes(b.x, topY, legLen, 9.6) : ''}
        `;
        if (k + 1 < bents.length && !bents[k + 1].isVertSeg) {
          const nb = bents[k + 1];
          const nbTop = nb.y + 17;
          const nbFoot = nb.gy + 15;
          const x1 = b.x + 4;
          const x2 = nb.x - 4;
          if (Math.abs(x2 - x1) > 6 && legLen > 10) {
            if (isStoneViaduct || isCastleBridge || (isAlpineStoneSupport && legLen > 16)) {
              // Sculpted semicircular stone masonry arch span (Bogenviadukt) with keystone!
              const mx = (x1 + x2) / 2;
              const archDrop = Math.min(legLen - 3, 21);
              html += `
                <path d="M ${(x1 - 2).toFixed(1)},${topY.toFixed(1)} L ${(x2 + 2).toFixed(1)},${nbTop.toFixed(1)} L ${(x2 + 2).toFixed(1)},${(nbTop + archDrop).toFixed(1)} Q ${mx.toFixed(1)},${(topY + 1).toFixed(1)} ${(x1 - 2).toFixed(1)},${(topY + archDrop).toFixed(1)} Z"
                      fill="${isCastleBridge ? '#94A3B8' : isAlpineStoneSupport ? '#9AA6B4' : '#A8B5C4'}" stroke="#1B314C" stroke-width="1.4" opacity="0.96"/>
                <rect x="${(mx - 2.6).toFixed(1)}" y="${(topY + 1).toFixed(1)}" width="5.2" height="6.2" rx="1" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.1"/>
              `;
            } else if (isSteelBridge) {
              const bot1 = topY + Math.min(legLen - 3, 24);
              const bot2 = nbTop + Math.min(Math.max(7, nbFoot - nbTop) - 3, 24);
              html += `
                <line x1="${x1.toFixed(1)}" y1="${(topY + 2.5).toFixed(1)}" x2="${x2.toFixed(1)}" y2="${bot2.toFixed(1)}" stroke="#64748B" stroke-width="2.6" stroke-linecap="round"/>
                <line x1="${x2.toFixed(1)}" y1="${(nbTop + 2.5).toFixed(1)}" x2="${x1.toFixed(1)}" y2="${bot1.toFixed(1)}" stroke="#64748B" stroke-width="2.6" stroke-linecap="round"/>
                <line x1="${x1.toFixed(1)}" y1="${((topY + bot1) / 2).toFixed(1)}" x2="${x2.toFixed(1)}" y2="${((nbTop + bot2) / 2).toFixed(1)}" stroke="#334155" stroke-width="2.2"/>
              `;
            } else if (isBambooScaffolding) {
              // Multi-tier lashed bamboo scaffolding X-bracing & cross-ledges!
              const tiers = legLen > 46 ? 3 : legLen > 26 ? 2 : 1;
              const nbLen = Math.max(7, nbFoot - nbTop);
              for (let ti = 0; ti < tiers; ti++) {
                const f0 = ti / tiers;
                const f1 = (ti + 1) / tiers;
                const ya0 = topY + 2 + f0 * (legLen - 4);
                const ya1 = topY + 2 + f1 * (legLen - 4);
                const yb0 = nbTop + 2 + f0 * (nbLen - 4);
                const yb1 = nbTop + 2 + f1 * (nbLen - 4);
                const mx = (x1 + x2) * 0.5;
                const my = (ya0 + ya1 + yb0 + yb1) * 0.25;
                html += `
                  <line x1="${x1.toFixed(1)}" y1="${ya0.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${yb1.toFixed(1)}" stroke="#C8B968" stroke-width="2.4" stroke-linecap="round"/>
                  <line x1="${x2.toFixed(1)}" y1="${yb0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${ya1.toFixed(1)}" stroke="#C8B968" stroke-width="2.4" stroke-linecap="round"/>
                  <line x1="${x1.toFixed(1)}" y1="${ya1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${yb1.toFixed(1)}" stroke="#5C4A22" stroke-width="2.2" stroke-linecap="round"/>
                  <circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="2.1" fill="#5C3A21"/>
                  <circle cx="${x1.toFixed(1)}" cy="${ya1.toFixed(1)}" r="1.9" fill="#5C3A21"/>
                  <circle cx="${x2.toFixed(1)}" cy="${yb1.toFixed(1)}" r="1.9" fill="#5C3A21"/>
                `;
              }
            } else if (isCastleWall || isKnightWallSupport) {
              // Solid staggered gray-bricked curtain wall panel between buttresses
              const botY = Math.max(footY, nbFoot) - 2;
              const mx = (x1 + x2) * 0.5;
              const wallH = botY - topY;
              const r1 = topY + wallH * 0.25, r1n = nbTop + (botY - nbTop) * 0.25;
              const r2 = topY + wallH * 0.50, r2n = nbTop + (botY - nbTop) * 0.50;
              const r3 = topY + wallH * 0.75, r3n = nbTop + (botY - nbTop) * 0.75;
              html += `
                <path d="M ${x1.toFixed(1)},${topY.toFixed(1)} L ${x2.toFixed(1)},${nbTop.toFixed(1)} L ${x2.toFixed(1)},${botY.toFixed(1)} L ${x1.toFixed(1)},${botY.toFixed(1)} Z"
                      fill="#7C8A9B" stroke="#1B314C" stroke-width="1.4"/>
                <line x1="${x1.toFixed(1)}" y1="${r1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${r1n.toFixed(1)}" stroke="#475569" stroke-width="1.2"/>
                <line x1="${x1.toFixed(1)}" y1="${r2.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${r2n.toFixed(1)}" stroke="#475569" stroke-width="1.2"/>
                <line x1="${x1.toFixed(1)}" y1="${r3.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${r3n.toFixed(1)}" stroke="#475569" stroke-width="1.2"/>
                <line x1="${(x1 + (x2 - x1) * 0.34).toFixed(1)}" y1="${topY.toFixed(1)}" x2="${(x1 + (x2 - x1) * 0.34).toFixed(1)}" y2="${r1.toFixed(1)}" stroke="#475569" stroke-width="1.05"/>
                <line x1="${(x1 + (x2 - x1) * 0.68).toFixed(1)}" y1="${r1.toFixed(1)}" x2="${(x1 + (x2 - x1) * 0.68).toFixed(1)}" y2="${r2.toFixed(1)}" stroke="#475569" stroke-width="1.05"/>
                <line x1="${(x1 + (x2 - x1) * 0.42).toFixed(1)}" y1="${r2.toFixed(1)}" x2="${(x1 + (x2 - x1) * 0.42).toFixed(1)}" y2="${r3.toFixed(1)}" stroke="#475569" stroke-width="1.05"/>
                <rect x="${(x1 - 2).toFixed(1)}" y="${(topY + 2).toFixed(1)}" width="5.5" height="${Math.max(4, wallH - 2).toFixed(1)}" fill="#94A3B8" stroke="#1B314C" stroke-width="1.1"/>
                <rect x="${(x1 - 1.5).toFixed(1)}" y="${(topY + 2).toFixed(1)}" width="2.2" height="${Math.max(4, wallH - 2).toFixed(1)}" fill="#CBD5E1" opacity="0.65"/>
                ${wallH > 16 ? `<rect x="${(mx - 1.6).toFixed(1)}" y="${(topY + 5).toFixed(1)}" width="3.2" height="10" rx="1" fill="#1E293B" opacity="0.82"/>` : ''}
                ${wallH > 26 ? `<path d="M ${(mx - 4.5).toFixed(1)},${(topY + 19).toFixed(1)} L ${(mx + 4.5).toFixed(1)},${(topY + 19).toFixed(1)} L ${(mx + 4.5).toFixed(1)},${(topY + 25).toFixed(1)} Q ${mx.toFixed(1)},${(topY + 29).toFixed(1)} ${(mx - 4.5).toFixed(1)},${(topY + 25).toFixed(1)} Z" fill="#DC2626" stroke="#FACC15" stroke-width="1"/>` : ''}
              `;
            } else {
              const bot1 = topY + Math.min(legLen - 3, 22);
              const bot2 = nbTop + Math.min(Math.max(7, nbFoot - nbTop) - 3, 22);
              html += `
                <line x1="${x1.toFixed(1)}" y1="${(topY + 2.5).toFixed(1)}" x2="${x2.toFixed(1)}" y2="${bot2.toFixed(1)}" stroke="#A86E44" stroke-width="2.4" stroke-linecap="round"/>
                <line x1="${x2.toFixed(1)}" y1="${(nbTop + 2.5).toFixed(1)}" x2="${x1.toFixed(1)}" y2="${bot1.toFixed(1)}" stroke="#A86E44" stroke-width="2.4" stroke-linecap="round"/>
                <line x1="${x1.toFixed(1)}" y1="${((topY + bot1) / 2).toFixed(1)}" x2="${x2.toFixed(1)}" y2="${((nbTop + bot2) / 2).toFixed(1)}" stroke="#6B3F25" stroke-width="2"/>
              `;
            }
          }
        }
      }
    }

    // 3D wooden / stone beam fascia ONLY on predominantly horizontal segments (never sticking sideways off curves!)
    const isHorizontalSeg = samples.every((s) => Math.abs(Math.sin((s.angleDeg * Math.PI) / 180)) < 0.35);
    if (isHorizontalSeg) {
      const topPts = samples.map((s) => `${s.x.toFixed(1)},${(s.y + 17).toFixed(1)}`);
      const botPts = [...samples]
        .reverse()
        .map((s) => `${s.x.toFixed(1)},${(s.y + 17 + Math.min(9.5, 3.2 + Math.max(0, s.e) * 0.95)).toFixed(1)}`);
      html += `<path d="M ${topPts.join(' L ')} L ${botPts.join(' L ')} Z" fill="${fasciaFill}" stroke="#1B314C" stroke-width="1.4" stroke-linejoin="round"/>`;
    }
  }

  return html;
}

/**
 * Generates crisp 2.5D Track-Closing Gleisschranke (barrier lowers directly across the railway tracks!)
 * with SG90 trackside control box, catch rest fork, WLED signal lights, and status pill.
 */
function buildCrossingParts(tile, liftY, crossingProgress = 0, isDashboard = true) {
  const tx = tile.x * TILE_SIZE;
  const ty = tile.y * TILE_SIZE - liftY;
  const rot = tile.rotation || 0;
  const isActive = Boolean(tile.state?.active);
  const p = crossingProgress !== undefined ? crossingProgress : isActive ? 1 : 0;
  const eased = p * p * (3 - 2 * p);
  const tileIdAttr = tile.id ? `data-crossing-tile="${tile.id}"` : '';

  // Single 2.5D track-closing boom endpoints:
  // eased = 0 (OPEN) -> lifted upright clear of tracks; eased = 1 (CLOSED) -> flat across rails (50,25)->(50,77)
  const theta = ((1 - eased) * 78 * Math.PI) / 180;
  const tipX = 50 + 18 * Math.sin(theta);
  const tipY = 25 + 52 * Math.cos(theta) - 24 * Math.sin(theta);
  const shadowY2 = 28 + (tipY - 25) * (0.25 + 0.75 * eased);

  const roadHtml = '';

  const lampsActive = isActive || p > 0.05;
  const lampAColor = lampsActive ? '#FF2E3B' : '#334155';
  const lampBColor = lampsActive ? '#7A1A22' : '#22C55E';
  const glowAColor = '#FF2E3B';
  const glowBColor = lampsActive ? '#FF2E3B' : '#22C55E';
  const glowAOp = lampsActive ? '0.48' : '0';
  const glowBOp = lampsActive ? '0' : '0.38';
  const showClosedBadge = isActive || p > 0.35;

  const gatesHtml = `
    <g transform="translate(${tx}, ${ty.toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
      <!-- Track-Blocking Crimson Stop Zone Overlay across the rails -->
      <rect ${tileIdAttr} data-crossing-stop="track" x="41" y="31" width="18" height="38" rx="3" fill="#EF4444" opacity="${(0.48 * eased).toFixed(2)}"/>

      <!-- Cast Shadow of Barrier Boom across Tracks -->
      <line ${tileIdAttr} data-barrier-shadow="main" x1="53" y1="28" x2="${(tipX + 3).toFixed(1)}" y2="${shadowY2.toFixed(1)}"
            stroke="#0B1624" stroke-width="6" stroke-linecap="round" opacity="${(0.32 * eased + 0.06).toFixed(2)}"/>

      <!-- Trackside ESP8266 + SG90 Control Box & Signal Bar (top side clear of train gauge) -->
      <rect x="33" y="6" width="34" height="21" rx="4" fill="#243447" stroke="#1B314C" stroke-width="1.8"/>
      <rect x="44" y="19" width="12" height="10" rx="2.5" fill="#F2B705" stroke="#1B314C" stroke-width="1.8"/>

      <!-- Opposite-side Catch Rest Fork Post (receives closed boom tip across the tracks) -->
      <rect x="45" y="72" width="10" height="10" rx="2.5" fill="#F2B705" stroke="#1B314C" stroke-width="1.8"/>
      <circle cx="50" cy="76" r="2.2" fill="#1B314C"/>

      <!-- Single 2.5D Track-Closing Schranke Boom (Pivot at 50,25) -->
      <g ${tileIdAttr} data-barrier-boom="main">
        <line x1="50" y1="25" x2="${tipX.toFixed(1)}" y2="${tipY.toFixed(1)}" stroke="#1B314C" stroke-width="9.2" stroke-linecap="round"/>
        <line x1="50" y1="25" x2="${tipX.toFixed(1)}" y2="${tipY.toFixed(1)}" stroke="#E11D48" stroke-width="6" stroke-linecap="round"/>
        <line x1="50" y1="25" x2="${tipX.toFixed(1)}" y2="${tipY.toFixed(1)}" stroke="#FFFFFF" stroke-width="5.6" stroke-dasharray="7 7" stroke-linecap="butt"/>
        <circle ${tileIdAttr} data-barrier-tip="main" cx="${((50 + tipX) / 2).toFixed(1)}" cy="${((25 + tipY) / 2).toFixed(1)}" r="4.8" fill="${showClosedBadge ? '#FF2E3B' : '#FFFDF8'}" stroke="#1B314C" stroke-width="1.5"/>
      </g>
      <circle cx="50" cy="25" r="2.3" fill="#1B314C"/>

      <!-- 2× WLED Signal Lights (Green = Open / Alternating Red = Track Closed) -->
      <g transform="translate(39, 14)">
        <circle ${tileIdAttr} data-crossing-glow="a" cx="0" cy="0" r="11" fill="${glowAColor}" opacity="${glowAOp}"/>
        <circle ${tileIdAttr} data-crossing-lamp="a" cx="0" cy="0" r="4.4" fill="${lampAColor}" stroke="#0F172A" stroke-width="1.5"/>
      </g>
      <g transform="translate(61, 14)">
        <circle ${tileIdAttr} data-crossing-glow="b" cx="0" cy="0" r="11" fill="${glowBColor}" opacity="${glowBOp}"/>
        <circle ${tileIdAttr} data-crossing-lamp="b" cx="0" cy="0" r="4.4" fill="${lampBColor}" stroke="#0F172A" stroke-width="1.5"/>
      </g>
    </g>
    ${
      isDashboard
        ? `
      <!-- Live Unmistakable Closed/Open Status Pill (placed cleanly clear of arms & lights!) -->
      <g ${tileIdAttr} data-crossing-badge="pill" transform="translate(${tx + 50}, ${(ty + 99).toFixed(1)})" pointer-events="none">
        <rect ${tileIdAttr} data-crossing-badge-bg="1" x="-44" y="-9" width="88" height="17" rx="8.5"
              fill="${showClosedBadge ? '#DC2626' : '#FFFDF8'}" stroke="#1B314C" stroke-width="1.8"/>
        <text ${tileIdAttr} data-crossing-badge-txt="1" x="0" y="3" text-anchor="middle"
              font-family="Fredoka, sans-serif" font-size="9.5" font-weight="700"
              fill="${showClosedBadge ? '#FFFFFF' : '#1B314C'}">${showClosedBadge ? '🔴 GLEIS ZU' : '🟢 Schranke'}</text>
      </g>`
        : ''
    }
  `;

  return { roadHtml, gatesHtml };
}

/**
 * Generates crisp 2.5D Motorized Burgtor (twin stone castle towers flanking the rails,
 * vertically sliding iron spiked portcullis, warm torch LEDs & status pill).
 */
function buildBurgtorParts(tile, liftY, gateProgress = 0, isDashboard = true) {
  const tx = tile.x * TILE_SIZE;
  const ty = tile.y * TILE_SIZE - liftY;
  const rot = tile.rotation || 0;
  const isActive = Boolean(tile.state?.active);
  const p = gateProgress !== undefined ? gateProgress : isActive ? 1 : 0;
  const eased = p * p * (3 - 2 * p);
  const tileIdAttr = tile.id ? `data-crossing-tile="${tile.id}"` : '';

  // Vertical portcullis translation: eased=0 (OPEN -> tucked up near tower tops), eased=1 (CLOSED -> across rails)
  const gateOffsetY = -18 * (1 - eased);
  const gateOpacity = (0.35 + 0.65 * eased).toFixed(2);
  const lampsActive = isActive || p > 0.05;
  const lampAColor = lampsActive ? '#FF2E3B' : '#F59E0B';
  const lampBColor = lampsActive ? '#7A1A22' : '#22C55E';
  const glowAColor = lampsActive ? '#FF2E3B' : '#FDE047';
  const glowBColor = lampsActive ? '#FF2E3B' : '#22C55E';
  const glowAOp = lampsActive ? '0.50' : '0.32';
  const glowBOp = lampsActive ? '0' : '0.38';
  const showClosedBadge = isActive || p > 0.35;

  const gatesHtml = `
    <g transform="translate(${tx}, ${ty.toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
      <!-- Track-Blocking Crimson Stop Zone Overlay -->
      <rect ${tileIdAttr} data-crossing-stop="track" x="40" y="31" width="20" height="38" rx="3" fill="#EF4444" opacity="${(0.45 * eased).toFixed(2)}"/>

      <!-- Sliding Iron Spiked Portcullis Gate across rails -->
      <g ${tileIdAttr} data-burgtor-gate="main" transform="translate(0, ${gateOffsetY.toFixed(1)})" opacity="${gateOpacity}">
        <rect x="44" y="29" width="12" height="42" rx="2" fill="#334155" fill-opacity="0.45" stroke="#1E293B" stroke-width="2"/>
        <line x1="47" y1="29" x2="47" y2="71" stroke="#475569" stroke-width="2"/>
        <line x1="50" y1="29" x2="50" y2="71" stroke="#64748B" stroke-width="2"/>
        <line x1="53" y1="29" x2="53" y2="71" stroke="#475569" stroke-width="2"/>
        <line x1="44" y1="39" x2="56" y2="39" stroke="#1E293B" stroke-width="2.2"/>
        <line x1="44" y1="50" x2="56" y2="50" stroke="#1E293B" stroke-width="2.2"/>
        <line x1="44" y1="61" x2="56" y2="61" stroke="#1E293B" stroke-width="2.2"/>
      </g>

      <!-- Overhead Castle Stone Arch Lintels -->
      <rect x="39" y="24" width="22" height="7" rx="2" fill="#64748B" stroke="#1B314C" stroke-width="1.6"/>
      <rect x="39" y="69" width="22" height="7" rx="2" fill="#64748B" stroke="#1B314C" stroke-width="1.6"/>

      <!-- Top Castle Tower (North side) — Gray-Brick Masonry with Red Shingled Roof & Torch -->
      <rect x="33" y="-6" width="34" height="33" rx="3" fill="#94A3B8" stroke="#1B314C" stroke-width="2"/>
      <rect x="51" y="-6" width="16" height="33" fill="#64748B" opacity="0.62"/>
      <path d="M33,4 L67,4 M33,14 L67,14 M46,-6 L46,4 M58,4 L58,14 M42,14 L42,27" stroke="#475569" stroke-width="1.1" opacity="0.75"/>
      <rect x="31" y="-10" width="38" height="7" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="1.6"/>
      <polygon points="29,-9 50,-28 71,-9" fill="#D9483B" stroke="#1B314C" stroke-width="1.9" stroke-linejoin="round"/>
      <g transform="translate(50, 14)">
        <circle ${tileIdAttr} data-crossing-glow="a" cx="0" cy="0" r="10" fill="${glowAColor}" opacity="${glowAOp}"/>
        <circle ${tileIdAttr} data-crossing-lamp="a" cx="0" cy="0" r="3.8" fill="${lampAColor}" stroke="#0F172A" stroke-width="1.4"/>
      </g>

      <!-- Bottom Castle Tower (South side) — Gray-Brick Masonry with Red Shingled Roof & Torch -->
      <rect x="33" y="73" width="34" height="33" rx="3" fill="#94A3B8" stroke="#1B314C" stroke-width="2"/>
      <rect x="51" y="73" width="16" height="33" fill="#64748B" opacity="0.62"/>
      <path d="M33,83 L67,83 M33,94 L67,94 M46,73 L46,83 M58,83 L58,94" stroke="#475569" stroke-width="1.1" opacity="0.75"/>
      <rect x="31" y="71" width="38" height="7" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="1.6"/>
      <polygon points="29,105 50,86 71,105" fill="#D9483B" stroke="#1B314C" stroke-width="1.8" stroke-linejoin="round" opacity="0.92"/>
      <g transform="translate(50, 86)">
        <circle ${tileIdAttr} data-crossing-glow="b" cx="0" cy="0" r="10" fill="${glowBColor}" opacity="${glowBOp}"/>
        <circle ${tileIdAttr} data-crossing-lamp="b" cx="0" cy="0" r="3.8" fill="${lampBColor}" stroke="#0F172A" stroke-width="1.4"/>
      </g>
    </g>
    ${
      isDashboard
        ? `
      <g ${tileIdAttr} data-crossing-badge="pill" transform="translate(${tx + 50}, ${(ty + 99).toFixed(1)})" pointer-events="none">
        <rect ${tileIdAttr} data-crossing-badge-bg="1" x="-42" y="-9" width="84" height="17" rx="8.5"
              fill="${showClosedBadge ? '#DC2626' : '#FFFDF8'}" stroke="#1B314C" stroke-width="1.8"/>
        <text ${tileIdAttr} data-crossing-badge-txt="1" x="0" y="3" text-anchor="middle"
              font-family="Fredoka, sans-serif" font-size="9.5" font-weight="700"
              fill="${showClosedBadge ? '#FFFFFF' : '#1B314C'}">${showClosedBadge ? '🔴 TOR ZU' : '🟢 Burgtor'}</text>
      </g>`
        : ''
    }
  `;

  return { roadHtml: '', gatesHtml };
}

/**
 * Generates local SVG markup (0..100 x 0..100) for Editor Palette Previews!
 */
export function renderTrackPieceMarkup(tile, options = {}) {
  const { isPreview = false } = options;
  const type = tile.type;
  const state = tile.state || {};
  const pal = getWoodPaletteForElevation(isPreview ? 2 : Number(tile.elevationCm) || 0);

  const woodStraight = (x1 = 0, x2 = 100) => {
    const bx1 = x1 === 0 ? -0.4 : x1;
    const bx2 = x2 === 100 ? 100.4 : x2;
    return `
      <line x1="${bx1}" y1="50" x2="${bx2}" y2="50" stroke="#23170D" stroke-width="41.5" opacity="0.32"/>
      <line x1="${bx1}" y1="50" x2="${bx2}" y2="50" stroke="${pal.woodEdge}" stroke-width="39"/>
      <line x1="${bx1}" y1="50" x2="${bx2}" y2="50" stroke="${pal.woodBody}" stroke-width="34.5"/>
      <line x1="${bx1}" y1="50" x2="${bx2}" y2="50" stroke="${pal.woodCrown}" stroke-width="25" opacity="0.46"/>
      <line x1="${x1}" y1="50" x2="${x2}" y2="50" stroke="${pal.grainTick}" stroke-width="31" stroke-dasharray="3.2 8.8" stroke-dashoffset="-1.6" opacity="0.30"/>
      <line x1="${bx1}" y1="42" x2="${bx2}" y2="42" stroke="${pal.grooveOuter}" stroke-width="6.2"/>
      <line x1="${bx1}" y1="42" x2="${bx2}" y2="42" stroke="${pal.grooveDeep}" stroke-width="3.8" opacity="0.88"/>
      <line x1="${bx1}" y1="41.2" x2="${bx2}" y2="41.2" stroke="${pal.railGleam}" stroke-width="1.35" opacity="${pal.railSheenOp}"/>
      <line x1="${bx1}" y1="58" x2="${bx2}" y2="58" stroke="${pal.grooveOuter}" stroke-width="6.2"/>
      <line x1="${bx1}" y1="58" x2="${bx2}" y2="58" stroke="${pal.grooveDeep}" stroke-width="3.8" opacity="0.88"/>
      <line x1="${bx1}" y1="58.8" x2="${bx2}" y2="58.8" stroke="${pal.railGleam}" stroke-width="1.35" opacity="${pal.railSheenOp}"/>
    `;
  };

  const curveLeftPaths = {
    center: 'M 0 50 A 50 50 0 0 0 50 0',
    inner: 'M 0 42 A 42 42 0 0 0 42 0',
    outer: 'M 0 58 A 58 58 0 0 0 58 0',
  };
  const curveRightPaths = {
    center: 'M 0 50 A 50 50 0 0 1 50 100',
    outer: 'M 0 42 A 58 58 0 0 1 58 100',
    inner: 'M 0 58 A 42 42 0 0 1 42 100',
  };
  const renderBezierTrack = (pA, pB, k = 0.55228475, steps = 14) => {
    const p1 = PORT_LOCAL_POINT[pA];
    const p2 = PORT_LOCAL_POINT[pB];
    const p1c = { x: p1.x + k * (50 - p1.x), y: p1.y + k * (50 - p1.y) };
    const p2c = { x: p2.x + k * (50 - p2.x), y: p2.y + k * (50 - p2.y) };
    const center = [];
    const leftG = [];
    const rightG = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const inv = 1 - t;
      const b0 = inv * inv * inv;
      const b1 = 3 * inv * inv * t;
      const b2 = 3 * inv * t * t;
      const b3 = t * t * t;
      const x = b0 * p1.x + b1 * p1c.x + b2 * p2c.x + b3 * p2.x;
      const y = b0 * p1.y + b1 * p1c.y + b2 * p2c.y + b3 * p2.y;
      const d0 = 3 * inv * inv;
      const d1 = 6 * inv * t;
      const d2 = 3 * t * t;
      let dx = d0 * (p1c.x - p1.x) + d1 * (p2c.x - p1c.x) + d2 * (p2.x - p2c.x);
      let dy = d0 * (p1c.y - p1.y) + d1 * (p2c.y - p1c.y) + d2 * (p2.y - p2c.y);
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      const nx = -dy;
      const ny = dx;
      center.push({ x, y });
      leftG.push({ x: x + nx * 8, y: y + ny * 8 });
      rightG.push({ x: x - nx * 8, y: y - ny * 8 });
    }
    const dc = buildPolylinePath(center);
    const dl = buildPolylinePath(leftG);
    const dr = buildPolylinePath(rightG);
    return `
      <path d="${dc}" fill="none" stroke="#23170D" stroke-width="41.5" stroke-linejoin="round" opacity="0.32"/>
      <path d="${dc}" fill="none" stroke="${pal.woodEdge}" stroke-width="39" stroke-linejoin="round"/>
      <path d="${dc}" fill="none" stroke="${pal.woodBody}" stroke-width="34.5" stroke-linejoin="round"/>
      <path d="${dc}" fill="none" stroke="${pal.woodCrown}" stroke-width="25" stroke-linejoin="round" opacity="0.46"/>
      <path d="${dc}" fill="none" stroke="${pal.grainTick}" stroke-width="31" stroke-dasharray="3.2 8.2" opacity="0.30"/>
      <path d="${dl}" fill="none" stroke="${pal.grooveOuter}" stroke-width="6.2" stroke-linejoin="round"/>
      <path d="${dl}" fill="none" stroke="${pal.grooveDeep}" stroke-width="3.8" stroke-linejoin="round" opacity="0.88"/>
      <path d="${dl}" fill="none" stroke="${pal.railGleam}" stroke-width="1.35" stroke-linejoin="round" opacity="${pal.railSheenOp}"/>
      <path d="${dr}" fill="none" stroke="${pal.grooveOuter}" stroke-width="6.2" stroke-linejoin="round"/>
      <path d="${dr}" fill="none" stroke="${pal.grooveDeep}" stroke-width="3.8" stroke-linejoin="round" opacity="0.88"/>
      <path d="${dr}" fill="none" stroke="${pal.railGleam}" stroke-width="1.35" stroke-linejoin="round" opacity="${pal.railSheenOp}"/>
    `;
  };
  const renderBezierTrackBody = (pA, pB, k = 0.55228475, steps = 14) => {
    const p1 = PORT_LOCAL_POINT[pA];
    const p2 = PORT_LOCAL_POINT[pB];
    const p1c = { x: p1.x + k * (50 - p1.x), y: p1.y + k * (50 - p1.y) };
    const p2c = { x: p2.x + k * (50 - p2.x), y: p2.y + k * (50 - p2.y) };
    const center = [];
    const leftG = [];
    const rightG = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const inv = 1 - t;
      const b0 = inv * inv * inv;
      const b1 = 3 * inv * inv * t;
      const b2 = 3 * inv * t * t;
      const b3 = t * t * t;
      const x = b0 * p1.x + b1 * p1c.x + b2 * p2c.x + b3 * p2.x;
      const y = b0 * p1.y + b1 * p1c.y + b2 * p2c.y + b3 * p2.y;
      const d0 = 3 * inv * inv;
      const d1 = 6 * inv * t;
      const d2 = 3 * t * t;
      let dx = d0 * (p1c.x - p1.x) + d1 * (p2c.x - p1c.x) + d2 * (p2.x - p2c.x);
      let dy = d0 * (p1c.y - p1.y) + d1 * (p2c.y - p1c.y) + d2 * (p2.y - p2c.y);
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      const nx = -dy;
      const ny = dx;
      center.push({ x, y });
      leftG.push({ x: x + nx * 8, y: y + ny * 8 });
      rightG.push({ x: x - nx * 8, y: y - ny * 8 });
    }
    return { dc: buildPolylinePath(center), dl: buildPolylinePath(leftG), dr: buildPolylinePath(rightG) };
  };
  const renderCurve = (p) => `
    <path d="${p.center}" fill="none" stroke="#23170D" stroke-width="41.5" opacity="0.32"/>
    <path d="${p.center}" fill="none" stroke="${pal.woodEdge}" stroke-width="39"/>
    <path d="${p.center}" fill="none" stroke="${pal.woodBody}" stroke-width="34.5"/>
    <path d="${p.center}" fill="none" stroke="${pal.woodCrown}" stroke-width="25" opacity="0.46"/>
    <path d="${p.center}" fill="none" stroke="${pal.grainTick}" stroke-width="31" stroke-dasharray="3.2 8.02" opacity="0.30"/>
    <path d="${p.inner}" fill="none" stroke="${pal.grooveOuter}" stroke-width="6.2"/>
    <path d="${p.inner}" fill="none" stroke="${pal.grooveDeep}" stroke-width="3.8" opacity="0.88"/>
    <path d="${p.inner}" fill="none" stroke="${pal.railGleam}" stroke-width="1.35" opacity="${pal.railSheenOp}"/>
    <path d="${p.outer}" fill="none" stroke="${pal.grooveOuter}" stroke-width="6.2"/>
    <path d="${p.outer}" fill="none" stroke="${pal.grooveDeep}" stroke-width="3.8" opacity="0.88"/>
    <path d="${p.outer}" fill="none" stroke="${pal.railGleam}" stroke-width="1.35" opacity="${pal.railSheenOp}"/>
  `;

  const innerMarkup = (() => {
  switch (type) {
    case 'straight':
      return woodStraight(0, 100);
    case 'straight_short':
      return `
        ${woodStraight(0, 100)}
        <line x1="50" y1="30" x2="50" y2="70" stroke="#1B314C" stroke-width="2" stroke-dasharray="3 3" opacity="0.45"/>
      `;
    case 'curve_45_left':
      return `
        ${renderBezierTrack(PORT.W, PORT.NE, 0.5523)}
        <text x="70" y="82" text-anchor="middle" font-size="14" font-weight="800" fill="#2563EB" opacity="0.9">45°</text>
      `;
    case 'curve_45_right':
      return `
        ${renderBezierTrack(PORT.W, PORT.SE, 0.5523)}
        <text x="70" y="28" text-anchor="middle" font-size="14" font-weight="800" fill="#2563EB" opacity="0.9">45°</text>
      `;
    case 'curve_short_left':
      return `
        ${renderBezierTrack(PORT.W, PORT.N, 0.55228475)}
        <rect x="44" y="54" width="44" height="24" rx="8" fill="#F2B705" stroke="#1B314C" stroke-width="2"/>
        <text x="66" y="71" text-anchor="middle" font-size="12" font-weight="900" fill="#1B314C">R90</text>
      `;
    case 'curve_short_right':
      return `
        ${renderBezierTrack(PORT.W, PORT.S, 0.55228475)}
        <rect x="44" y="22" width="44" height="24" rx="8" fill="#F2B705" stroke="#1B314C" stroke-width="2"/>
        <text x="66" y="39" text-anchor="middle" font-size="12" font-weight="900" fill="#1B314C">R90</text>
      `;
    case 'ramp':
      return `
        <polygon points="8,72 92,46 92,72" fill="#7D4E32" stroke="#1B314C" stroke-width="1.8" stroke-linejoin="round"/>
        ${woodStraight(0, 100)}
        <path d="M38,50 L62,50 M55,44 L63,50 L55,56" fill="none" stroke="#FFFDF8" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      `;
    case 'ramp_curve_left':
      return `
        ${renderBezierTrack(PORT.W, PORT.NE, 0.5523)}
        <circle cx="72" cy="72" r="14" fill="#7D4E32" stroke="#1B314C" stroke-width="1.8"/>
        <path d="M66,76 L72,66 L78,76 M72,66 L72,79" fill="none" stroke="#FFFDF8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      `;
    case 'ramp_curve_right':
      return `
        ${renderBezierTrack(PORT.W, PORT.SE, 0.5523)}
        <circle cx="72" cy="28" r="14" fill="#7D4E32" stroke="#1B314C" stroke-width="1.8"/>
        <path d="M66,32 L72,22 L78,32 M72,22 L72,35" fill="none" stroke="#FFFDF8" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      `;
    case 'criss_cross':
      return `
        <g transform="rotate(-45, 50, 50)">${woodStraight(-21, 121)}</g>
        ${woodStraight(0, 100)}
        <polygon points="18,30 58,30 82,70 42,70" fill="#94A3B8" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
        <line x1="18" y1="42" x2="72" y2="42" stroke="#3B2310" stroke-width="4.8"/>
        <line x1="28" y1="58" x2="82" y2="58" stroke="#3B2310" stroke-width="4.8"/>
        <line x1="31" y1="70" x2="62" y2="30" stroke="#3B2310" stroke-width="4.8"/>
        <line x1="47" y1="70" x2="78" y2="30" stroke="#3B2310" stroke-width="4.8"/>
        <line x1="18" y1="42" x2="72" y2="42" stroke="#E2E8F0" stroke-width="1.4"/>
        <line x1="28" y1="58" x2="82" y2="58" stroke="#E2E8F0" stroke-width="1.4"/>
        <line x1="31" y1="70" x2="62" y2="30" stroke="#E2E8F0" stroke-width="1.4"/>
        <line x1="47" y1="70" x2="78" y2="30" stroke="#E2E8F0" stroke-width="1.4"/>
        <circle cx="50" cy="50" r="3.6" fill="#F2B705" stroke="#1B314C" stroke-width="1.4"/>
      `;
    case 'crossing_90':
      return `
        <g transform="rotate(90, 50, 50)">${woodStraight(0, 100)}</g>
        ${woodStraight(0, 100)}
        <rect x="30" y="30" width="40" height="40" rx="5" fill="#94A3B8" stroke="#1B314C" stroke-width="2"/>
        <line x1="33" y1="42" x2="67" y2="42" stroke="#3B2310" stroke-width="5"/>
        <line x1="33" y1="58" x2="67" y2="58" stroke="#3B2310" stroke-width="5"/>
        <line x1="42" y1="33" x2="42" y2="67" stroke="#3B2310" stroke-width="5"/>
        <line x1="58" y1="33" x2="58" y2="67" stroke="#3B2310" stroke-width="5"/>
        <line x1="33" y1="42" x2="67" y2="42" stroke="#E2E8F0" stroke-width="1.4"/>
        <line x1="33" y1="58" x2="67" y2="58" stroke="#E2E8F0" stroke-width="1.4"/>
        <line x1="42" y1="33" x2="42" y2="67" stroke="#E2E8F0" stroke-width="1.4"/>
        <line x1="58" y1="33" x2="58" y2="67" stroke="#E2E8F0" stroke-width="1.4"/>
        <circle cx="50" cy="50" r="3.6" fill="#F2B705" stroke="#1B314C" stroke-width="1.4"/>
      `;
    case 'wobbly_straight':
      return `
        ${woodStraight(0, 100)}
        <path d="M10,50 Q23,41 35,50 T60,50 T85,50" fill="none" stroke="#D84B55" stroke-width="4.2" stroke-linecap="round"/>
        <path d="M10,50 Q23,41 35,50 T60,50 T85,50" fill="none" stroke="#FFFDF8" stroke-width="1.8" stroke-linecap="round"/>
      `;
    case 'rocky_pass':
      return `
        ${woodStraight(0, 100)}
        <polygon points="10,27 22,10 38,27" fill="#64748B" stroke="#1B314C" stroke-width="1.8" stroke-linejoin="round"/>
        <polygon points="62,27 76,12 90,27" fill="#475569" stroke="#1B314C" stroke-width="1.8" stroke-linejoin="round"/>
        <polygon points="16,74 30,88 46,74" fill="#64748B" stroke="#1B314C" stroke-width="1.8" stroke-linejoin="round"/>
      `;
    case 'rocky_curve_left':
      return `
        ${renderBezierTrack(PORT.W, PORT.NE, 0.5523)}
        <polygon points="58,76 74,46 88,76" fill="#64748B" stroke="#1B314C" stroke-width="1.8" stroke-linejoin="round"/>
        <polygon points="66,58 76,34 86,58" fill="#2D6A4F" stroke="#1B314C" stroke-width="1.7" stroke-linejoin="round"/>
      `;
    case 'rocky_curve_right':
      return `
        ${renderBezierTrack(PORT.W, PORT.SE, 0.5523)}
        <polygon points="58,24 74,54 88,24" fill="#64748B" stroke="#1B314C" stroke-width="1.8" stroke-linejoin="round"/>
        <polygon points="66,42 76,66 86,42" fill="#2D6A4F" stroke="#1B314C" stroke-width="1.7" stroke-linejoin="round"/>
      `;
    case 'pirate_bridge':
      return `
        ${woodStraight(0, 100)}
        <line x1="0" y1="24" x2="100" y2="24" stroke="#78350F" stroke-width="5" stroke-dasharray="14 6"/>
        <line x1="0" y1="76" x2="100" y2="76" stroke="#78350F" stroke-width="5" stroke-dasharray="14 6"/>
        <line x1="0" y1="22" x2="100" y2="22" stroke="#D97706" stroke-width="2.4"/>
        <line x1="0" y1="78" x2="100" y2="78" stroke="#D97706" stroke-width="2.4"/>
        <circle cx="20" cy="22" r="4" fill="#FEF08A" stroke="#1B314C" stroke-width="1.3"/>
        <circle cx="80" cy="78" r="4" fill="#FEF08A" stroke="#1B314C" stroke-width="1.3"/>
      `;
    case 'pirate_cave':
      return `
        ${woodStraight(0, 100)}
        <path d="M12,18 Q50,2 88,18 L88,36 L12,36 Z" fill="#334155" stroke="#1B314C" stroke-width="2"/>
        <path d="M12,82 Q50,98 88,82 L88,64 L12,64 Z" fill="#334155" stroke="#1B314C" stroke-width="2"/>
        <circle cx="24" cy="28" r="4" fill="#FACC15" stroke="#1B314C" stroke-width="1.2"/>
        <circle cx="76" cy="72" r="4" fill="#FACC15" stroke="#1B314C" stroke-width="1.2"/>
      `;
    case 'castle_bridge':
      return `
        ${woodStraight(0, 100)}
        <rect x="0" y="22" width="100" height="7" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="1.8"/>
        <rect x="0" y="71" width="100" height="7" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="1.8"/>
        <line x1="12" y1="25" x2="88" y2="25" stroke="#CBD5E1" stroke-width="2" stroke-dasharray="5 4"/>
        <line x1="12" y1="74" x2="88" y2="74" stroke="#CBD5E1" stroke-width="2" stroke-dasharray="5 4"/>
        <polygon points="10,22 22,12 10,12" fill="#DC2626" stroke="#1B314C" stroke-width="1.2"/>
        <polygon points="90,78 78,88 90,88" fill="#DC2626" stroke="#1B314C" stroke-width="1.2"/>
      `;
    case 'castle_wall_track':
      return `
        ${woodStraight(0, 100)}
        <rect x="0" y="16" width="100" height="12" rx="2" fill="#7C8A9B" stroke="#1B314C" stroke-width="1.8"/>
        <path d="M0,22 L100,22 M25,16 L25,22 M55,22 L55,28 M80,16 L80,22" stroke="#475569" stroke-width="1"/>
        <rect x="8" y="11" width="16" height="8" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.4"/>
        <rect x="42" y="11" width="16" height="8" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.4"/>
        <rect x="76" y="11" width="16" height="8" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.4"/>
        <rect x="0" y="72" width="100" height="12" rx="2" fill="#7C8A9B" stroke="#1B314C" stroke-width="1.8"/>
        <path d="M0,78 L100,78 M32,72 L32,78 M68,78 L68,84" stroke="#475569" stroke-width="1"/>
      `;
    case 'alpine_pass':
      return `
        <rect x="0" y="16" width="100" height="68" rx="10" fill="#52B788" stroke="#2D6A4F" stroke-width="2"/>
        ${woodStraight(0, 100)}
        <circle cx="22" cy="22" r="3" fill="#FDE047"/><circle cx="76" cy="78" r="3" fill="#FFFDF8"/>
        <circle cx="62" cy="21" r="2.6" fill="#F87171"/><circle cx="34" cy="79" r="2.6" fill="#FDE047"/>
      `;
    case 'stone_viaduct':
      return `
        <path d="M8,66 L92,66 L92,90 L74,90 Q66,74 58,90 L42,90 Q34,74 26,90 L8,90 Z" fill="#94A3B8" stroke="#1B314C" stroke-width="1.8" stroke-linejoin="round"/>
        ${woodStraight(0, 100)}
        <rect x="0" y="25" width="100" height="6" rx="2" fill="#64748B" stroke="#1B314C" stroke-width="1.8"/>
        <rect x="0" y="69" width="100" height="6" rx="2" fill="#64748B" stroke="#1B314C" stroke-width="1.8"/>
      `;
    case 'steel_bridge':
      return `
        ${woodStraight(0, 100)}
        <rect x="0" y="22" width="100" height="8" rx="2" fill="#475569" stroke="#1B314C" stroke-width="1.8"/>
        <rect x="0" y="70" width="100" height="8" rx="2" fill="#475569" stroke="#1B314C" stroke-width="1.8"/>
        <path d="M4,26 L20,26 L36,22 M4,74 L20,74 L36,78 M20,22 L38,78 M40,78 L58,22 M60,22 L78,78" fill="none" stroke="#94A3B8" stroke-width="1.8" opacity="0.6"/>
        <line x1="0" y1="26" x2="100" y2="26" stroke="#CBD5E1" stroke-width="1.5" stroke-dasharray="10 6"/>
        <line x1="0" y1="74" x2="100" y2="74" stroke="#CBD5E1" stroke-width="1.5" stroke-dasharray="10 6"/>
      `;
    case 'switch_45_left':
    case 'switch_45_right': {
      const b = renderBezierTrackBody(PORT.W, type === 'switch_45_left' ? PORT.NE : PORT.SE, 0.5523);
      return `
        <line x1="0" y1="50" x2="100" y2="50" stroke="${pal.woodEdge}" stroke-width="39"/>
        <path d="${b.dc}" fill="none" stroke="${pal.woodEdge}" stroke-width="39" stroke-linejoin="round"/>
        <line x1="0" y1="50" x2="100" y2="50" stroke="${pal.woodBody}" stroke-width="34.5"/>
        <path d="${b.dc}" fill="none" stroke="${pal.woodBody}" stroke-width="34.5" stroke-linejoin="round"/>
        <line x1="0" y1="42" x2="100" y2="42" stroke="${pal.grooveDeep}" stroke-width="4.5"/>
        <line x1="0" y1="58" x2="100" y2="58" stroke="${pal.grooveDeep}" stroke-width="4.5"/>
        <path d="${b.dl}" fill="none" stroke="${pal.grooveDeep}" stroke-width="4.5" stroke-linejoin="round"/>
        <path d="${b.dr}" fill="none" stroke="${pal.grooveDeep}" stroke-width="4.5" stroke-linejoin="round"/>
      `;
    }
    case 'switch_y_45': {
      const bL = renderBezierTrackBody(PORT.W, PORT.NE, 0.5523);
      const bR = renderBezierTrackBody(PORT.W, PORT.SE, 0.5523);
      return `
        <path d="${bL.dc}" fill="none" stroke="${pal.woodEdge}" stroke-width="39" stroke-linejoin="round"/>
        <path d="${bR.dc}" fill="none" stroke="${pal.woodEdge}" stroke-width="39" stroke-linejoin="round"/>
        <path d="${bL.dc}" fill="none" stroke="${pal.woodBody}" stroke-width="34.5" stroke-linejoin="round"/>
        <path d="${bR.dc}" fill="none" stroke="${pal.woodBody}" stroke-width="34.5" stroke-linejoin="round"/>
        <path d="${bL.dl}" fill="none" stroke="${pal.grooveDeep}" stroke-width="4.5" stroke-linejoin="round"/>
        <path d="${bL.dr}" fill="none" stroke="${pal.grooveDeep}" stroke-width="4.5" stroke-linejoin="round"/>
        <path d="${bR.dl}" fill="none" stroke="${pal.grooveDeep}" stroke-width="4.5" stroke-linejoin="round"/>
        <path d="${bR.dr}" fill="none" stroke="${pal.grooveDeep}" stroke-width="4.5" stroke-linejoin="round"/>
      `;
    }
    case 'burgtor':
      return `
        ${woodStraight(0, 100)}
        <rect x="36" y="6" width="28" height="22" rx="3" fill="#94A3B8" stroke="#1B314C" stroke-width="2"/>
        <rect x="36" y="72" width="28" height="22" rx="3" fill="#94A3B8" stroke="#1B314C" stroke-width="2"/>
        <rect x="44" y="28" width="12" height="44" rx="2" fill="#334155" fill-opacity="0.55" stroke="#1E293B" stroke-width="2"/>
        <line x1="48" y1="28" x2="48" y2="72" stroke="#64748B" stroke-width="1.8"/>
        <line x1="52" y1="28" x2="52" y2="72" stroke="#64748B" stroke-width="1.8"/>
        <circle cx="50" cy="17" r="3.8" fill="#FDE047" stroke="#1B314C" stroke-width="1.3"/>
        <circle cx="50" cy="83" r="3.8" fill="#22C55E" stroke="#1B314C" stroke-width="1.3"/>
      `;
    case 'station':
      return `
        ${woodStraight(0, 100)}
        <rect x="14" y="26" width="72" height="7" rx="2" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.6"/>
        <rect x="18" y="6" width="64" height="21" rx="4" fill="#D84B55" stroke="#1B314C" stroke-width="2"/>
        <rect x="24" y="10" width="52" height="10" rx="2" fill="#FFFDF8" opacity="0.88"/>
        <circle cx="50" cy="15" r="4" fill="#F2B705" stroke="#1B314C" stroke-width="1.4"/>
      `;
    case 'charger':
      return `
        ${woodStraight(0, 100)}
        <rect x="16" y="37" width="68" height="7" rx="3" fill="#E38B2C" stroke="#1B314C" stroke-width="1.6"/>
        <rect x="16" y="56" width="68" height="7" rx="3" fill="#E38B2C" stroke="#1B314C" stroke-width="1.6"/>
        <circle cx="50" cy="18" r="12" fill="#2D8CE0" stroke="#1B314C" stroke-width="2.2"/>
        <polygon points="52,10 45,19 50,19 48,26 56,17 51,17" fill="#FFF59D"/>
      `;
    case 'bridge':
      return `
        <rect x="12" y="0" width="76" height="100" fill="#1F88B4" rx="8"/>
        ${woodStraight(0, 100)}
        <rect x="0" y="24" width="100" height="6.5" rx="2" fill="#B87A44" stroke="#1B314C" stroke-width="1.8"/>
        <rect x="0" y="69.5" width="100" height="6.5" rx="2" fill="#B87A44" stroke="#1B314C" stroke-width="1.8"/>
        <rect x="8" y="21" width="7" height="12" rx="2" fill="#F2B705" stroke="#1B314C" stroke-width="1.6"/>
        <rect x="85" y="21" width="7" height="12" rx="2" fill="#F2B705" stroke="#1B314C" stroke-width="1.6"/>
      `;
    case 'elevated':
      return `
        <rect x="12" y="68" width="9" height="22" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="1.6"/>
        <rect x="45.5" y="68" width="9" height="22" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="1.6"/>
        <rect x="79" y="68" width="9" height="22" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="1.6"/>
        ${woodStraight(0, 100)}
        <rect x="0" y="25" width="100" height="6" rx="2" fill="#B87A44" stroke="#1B314C" stroke-width="1.8"/>
        <rect x="0" y="69" width="100" height="6" rx="2" fill="#B87A44" stroke="#1B314C" stroke-width="1.8"/>
      `;
    case 'overpass':
      return `
        <g transform="rotate(90, 50, 50)">${woodStraight(0, 100)}</g>
        <rect x="24" y="22" width="52" height="56" fill="#0D1B2A" opacity="0.38"/>
        ${woodStraight(0, 100)}
        <rect x="0" y="24" width="100" height="6.5" rx="2" fill="#B87A44" stroke="#1B314C" stroke-width="1.8"/>
        <rect x="0" y="69.5" width="100" height="6.5" rx="2" fill="#B87A44" stroke="#1B314C" stroke-width="1.8"/>
      `;
    case 'tunnel':
      return `
        ${woodStraight(0, 100)}
        <path d="M12,78 Q18,22 50,10 Q82,22 88,78 Q50,90 12,78 Z" fill="#4C8B5C" stroke="#1B314C" stroke-width="2.4"/>
        <path d="M8,66 Q16,38 24,66 Z" fill="#132338"/>
      `;
    case 'quarry_tunnel':
      return `
        <rect x="0" y="22" width="100" height="56" fill="#1B130E"/>
        ${woodStraight(0, 100)}
        <path d="M4,10 L96,10 L96,90 L4,90 Z M18,30 L82,30 L82,70 L18,70 Z" fill="#8A613E" fill-rule="evenodd" stroke="#1B314C" stroke-width="2.2"/>
        <circle cx="50" cy="34" r="4" fill="#FDE047"/>
      `;
    case 'crossing':
      return `
        ${woodStraight(0, 100)}
        <rect x="33" y="6" width="34" height="21" rx="4" fill="#243447" stroke="#1B314C" stroke-width="1.8"/>
        <rect x="44" y="19" width="12" height="10" rx="2.5" fill="#F2B705" stroke="#1B314C" stroke-width="1.8"/>
        <rect x="45" y="72" width="10" height="10" rx="2.5" fill="#F2B705" stroke="#1B314C" stroke-width="1.8"/>
        <line x1="50" y1="25" x2="50" y2="77" stroke="#1B314C" stroke-width="8.5" stroke-linecap="round"/>
        <line x1="50" y1="25" x2="50" y2="77" stroke="#E11D48" stroke-width="5.6" stroke-linecap="round"/>
        <line x1="50" y1="25" x2="50" y2="77" stroke="#FFFFFF" stroke-width="5.2" stroke-dasharray="7 7"/>
        <circle cx="50" cy="51" r="4.8" fill="#FF2E3B" stroke="#1B314C" stroke-width="1.5"/>
        <circle cx="39" cy="14" r="4.2" fill="#FF2E3B" stroke="#0F172A" stroke-width="1.4"/>
        <circle cx="61" cy="14" r="4.2" fill="#22C55E" stroke="#0F172A" stroke-width="1.4"/>
      `;
    case 'construction':
      return `
        ${woodStraight(0, 62)}
        <rect x="58" y="27" width="14" height="46" rx="4" fill="#F2B705" stroke="#1B314C" stroke-width="2.4"/>
        <path d="M59,36 L71,44 M59,48 L71,56 M59,60 L71,68" stroke="#1B314C" stroke-width="3"/>
      `;
    default:
      return woodStraight(0, 100);
  }
  })();

  if (isPreview) {
    return `<g class="preview-rot-group" transform="rotate(${tile.rotation || 0}, 50, 50)">${innerMarkup}</g>`;
  }
  return innerMarkup;
}

export class TrackRenderer {
  constructor(svgElement, options = {}) {
    this.svg = svgElement;
    this.mode = options.mode || 'dashboard'; // 'dashboard' | 'editor' | 'rfid'
    this.onTileClick = options.onTileClick || null;
    this.onCellClick = options.onCellClick || null;
    this.onTrainClick = options.onTrainClick || null;
    this.onSceneryClick = options.onSceneryClick || null;
    this.onMapActionClick = options.onMapActionClick || null;

    this.selectedTileId = null;
    this.selectedSceneryId = null;
    this.highlightedTileId = null;

    this._trainNodeCache = new Map(); // trainId -> { g, shadowG, bodyG, tenderG, tenderShadowG, tenderBodyG, couplerLine, labelRoot, sig, onHighLayer, tenderOnHighLayer }
    this._crossingAnim = new Map();   // tileId -> { progress: 0..1 }
    this._bridgeAnim = new Map();     // runKey -> { progress: 0..1, meta }
    this._bridgeRunsMeta = [];
    this._lastFrameMs = performance.now();
    this._particles = [];
    this._particleAccum = { ambient: 0, mine: 0, steam: 0, sea: 0 };

    // Single unified 3D diorama camera state (ambient sway + pointer parallax + train follow!)
    this._camState = { rx: 6.0, ry: 0, tx: 0, ty: 0, scale: 1.01 };
    this._pointerTarget = { x: 0, y: 0, active: false };
    this._pointerBound = false;

    this._lastTheme = '';
    this._layerSigs = {
      grid: '',
      terrain: '',
      water: '',
      backLandmarks: '',
      scenery: '',
      landmarks: '',
      overpassDecks: '',
      tunnelRoofs: '',
    };

    this._uid = `${(svgElement?.id || this.mode || 'svg').replace(/[^a-zA-Z0-9_-]/g, '')}_`;
    this._initLayers();
    if (this.mode === 'dashboard') {
      this._bindCameraPointer();
    }
  }

  _bindCameraPointer() {
    if (this._pointerBound) return;
    const stage = document.getElementById('dashboard-map-stage');
    if (!stage) return;
    this._pointerBound = true;

    stage.addEventListener('pointermove', (e) => {
      // Hold camera steady while context menu is open so buttons are rock-solid to click
      const menu = document.getElementById('map-context-menu');
      if (menu && !menu.classList.contains('hidden')) {
        this._pointerTarget.active = false;
        return;
      }
      const rect = stage.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2; // -1..+1
      const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2; // -1..+1
      this._pointerTarget.x = Math.max(-1, Math.min(1, nx));
      this._pointerTarget.y = Math.max(-1, Math.min(1, ny));
      this._pointerTarget.active = true;
    });

    stage.addEventListener('pointerleave', () => {
      this._pointerTarget.active = false;
    });
  }

  _scopeDefs(html) {
    if (!html || !this._uid) return html;
    const p = this._uid;
    return html
      .replace(
        /(<(?:linearGradient|radialGradient|filter|pattern|mask|clipPath)\b[^>]*?\bid=")([a-z][a-z0-9_-]*)(")/gi,
        (m, pre, id, post) => (id.startsWith(p) || id === 'headlight-grad' ? m : `${pre}${p}${id}${post}`)
      )
      .replace(
        /url\(#([a-z][a-z0-9_-]*)\)/gi,
        (m, id) => (id.startsWith(p) || id === 'headlight-grad' ? m : `url(#${p}${id})`)
      );
  }

  _initLayers() {
    this.svg.innerHTML = this._scopeDefs(`
      <defs>
        <linearGradient id="headlight-grad" x1="0%" y1="50%" x2="100%" y2="50%">
          <stop offset="0%" stop-color="#FFF59D" stop-opacity="0.95"/>
          <stop offset="100%" stop-color="#FFF59D" stop-opacity="0"/>
        </linearGradient>
        <filter id="soft-blur" filterUnits="userSpaceOnUse" x="-60" y="-60" width="220" height="220"><feGaussianBlur stdDeviation="3"/></filter>
        <filter id="soft-blur-bb" x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur stdDeviation="3.5"/></filter>
        <filter id="track-shadow-blur" filterUnits="userSpaceOnUse" x="-80" y="-80" width="2400" height="1800"><feGaussianBlur stdDeviation="3.0"/></filter>
        <filter id="track-blend-blur" filterUnits="userSpaceOnUse" x="-80" y="-80" width="2400" height="1800"><feGaussianBlur stdDeviation="4.0"/></filter>

        <linearGradient id="mine-top" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#8B6849"/>
          <stop offset="0.55" stop-color="#6B513E"/>
          <stop offset="1" stop-color="#4A3A33"/>
        </linearGradient>
        <linearGradient id="mine-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#4E3B30"/>
          <stop offset="1" stop-color="#221916"/>
        </linearGradient>
        <linearGradient id="mine-shade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#05080F" stop-opacity="0.78"/>
          <stop offset="0.35" stop-color="#05080F" stop-opacity="0.22"/>
          <stop offset="1" stop-color="#05080F" stop-opacity="0.08"/>
        </linearGradient>
        <linearGradient id="mine-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#0E0A08"/>
          <stop offset="0.5" stop-color="#352922"/>
          <stop offset="1" stop-color="#0E0A08"/>
        </linearGradient>
        <radialGradient id="mine-glow">
          <stop offset="0" stop-color="#FFC857" stop-opacity="0.65"/>
          <stop offset="0.55" stop-color="#F59E0B" stop-opacity="0.22"/>
          <stop offset="1" stop-color="#FFC857" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="crystal-glow">
          <stop offset="0" stop-color="#34D399" stop-opacity="0.65"/>
          <stop offset="1" stop-color="#34D399" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="amethyst-glow">
          <stop offset="0" stop-color="#A78BFA" stop-opacity="0.62"/>
          <stop offset="1" stop-color="#A78BFA" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="gold-ore-glow">
          <stop offset="0" stop-color="#FBBF24" stop-opacity="0.62"/>
          <stop offset="1" stop-color="#FBBF24" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="sapphire-glow">
          <stop offset="0" stop-color="#38BDF8" stop-opacity="0.58"/>
          <stop offset="1" stop-color="#38BDF8" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="light-sheen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#FFF4D4" stop-opacity="0.16"/>
          <stop offset="0.52" stop-color="#FFF4D4" stop-opacity="0"/>
          <stop offset="1" stop-color="#0B1624" stop-opacity="0.18"/>
        </linearGradient>
        <radialGradient id="light-vignette" cx="50%" cy="50%" r="76%">
          <stop offset="0.62" stop-color="#0B1624" stop-opacity="0"/>
          <stop offset="1" stop-color="#0B1624" stop-opacity="0.22"/>
        </radialGradient>
        <pattern id="editor-dots" width="100" height="100" patternUnits="userSpaceOnUse">
          <rect width="100" height="100" fill="none" stroke="#97B3C6" stroke-width="1.4" stroke-dasharray="5 5" opacity="0.65"/>
        </pattern>
      </defs>
      <g class="world-rotator">
        <g class="layer-terrain" pointer-events="none"></g>
        <g class="layer-water" pointer-events="none"></g>
        <g class="layer-editor-grid" pointer-events="none"></g>
        <g class="layer-grid"></g>
        <g class="layer-back-landmarks"></g>
        <g class="layer-scenery"></g>
        <g class="layer-tracks"></g>
        <g class="layer-editor-ghost" pointer-events="none"></g>
        <g class="layer-effects" pointer-events="none"></g>
        <g class="layer-depth-bands"></g>
        <g class="layer-trains"></g>
        <g class="layer-overpass-decks" pointer-events="none"></g>
        <g class="layer-tunnel-roofs" pointer-events="none"></g>
        <g class="layer-trains-high"></g>
        <g class="layer-landmarks"></g>
        <g class="layer-trains-front"></g>
        <g class="layer-particles" pointer-events="none"></g>
        <g class="layer-light" pointer-events="none"></g>
        <g class="layer-train-labels" pointer-events="none"></g>
        <g class="layer-overlays"></g>
      </g>
    `);

    this.worldRotator = this.svg.querySelector('.world-rotator');
    this.layers = {
      grid: this.svg.querySelector('.layer-grid'),
      editorGrid: this.svg.querySelector('.layer-editor-grid'),
      editorGhost: this.svg.querySelector('.layer-editor-ghost'),
      terrain: this.svg.querySelector('.layer-terrain'),
      water: this.svg.querySelector('.layer-water'),
      backLandmarks: this.svg.querySelector('.layer-back-landmarks'),
      scenery: this.svg.querySelector('.layer-scenery'),
      tracks: this.svg.querySelector('.layer-tracks'),
      effects: this.svg.querySelector('.layer-effects'),
      depthBands: this.svg.querySelector('.layer-depth-bands'),
      trains: this.svg.querySelector('.layer-trains'),
      overpassDecks: this.svg.querySelector('.layer-overpass-decks'),
      tunnelRoofs: this.svg.querySelector('.layer-tunnel-roofs'),
      trainsHigh: this.svg.querySelector('.layer-trains-high'),
      trainsFront: this.svg.querySelector('.layer-trains-front'),
      landmarks: this.svg.querySelector('.layer-landmarks'),
      particles: this.svg.querySelector('.layer-particles'),
      light: this.svg.querySelector('.layer-light'),
      trainLabels: this.svg.querySelector('.layer-train-labels'),
      overlays: this.svg.querySelector('.layer-overlays'),
    };
  }

  renderStatic(state) {
    const { gridWidth, gridHeight, tiles, scenery } = state.track;
    const width = gridWidth * TILE_SIZE;
    const height = gridHeight * TILE_SIZE;
    const themeSig = state.track.theme || 'ferris_mine';

    if (themeSig === 'christmas_living_room' && this.mode === 'dashboard') {
      this.svg.setAttribute('viewBox', `0 -115 ${width} ${height + 115}`);
    } else if (
      this.mode === 'dashboard' &&
      (themeSig === 'pirate_island' || themeSig === 'knight_castle' || themeSig === 'alpine_hills')
    ) {
      this.svg.setAttribute('viewBox', `0 -130 ${width} ${height + 150}`);
    } else {
      this.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    }
    if (this.worldRotator) {
      this.worldRotator.removeAttribute('transform');
    }

    const stageEl = this.svg.closest('.svg-stage');
    if (stageEl) stageEl.dataset.theme = themeSig;

    // Keep SVG light layer clear so 3D camera sway NEVER shows rectangular edge/vignette corners!
    this.layers.light.innerHTML = '';

    // 1. Grid / Clickable Editor Cells (visible high-contrast lines ABOVE terrain/water!)
    const gridSig = `${this.mode}|${gridWidth}|${gridHeight}`;
    if (this._layerSigs.grid !== gridSig) {
      this._layerSigs.grid = gridSig;
      if (this.mode === 'editor') {
        let visGrid = '';
        for (let y = 0; y <= gridHeight; y++) {
          const yy = y * TILE_SIZE;
          visGrid += `<line x1="0" y1="${yy}" x2="${width}" y2="${yy}" stroke="rgba(255,255,255,0.42)" stroke-width="2.4"/>`;
          visGrid += `<line x1="0" y1="${yy}" x2="${width}" y2="${yy}" stroke="rgba(27,49,76,0.34)" stroke-width="1.2" stroke-dasharray="8 6"/>`;
        }
        for (let x = 0; x <= gridWidth; x++) {
          const xx = x * TILE_SIZE;
          visGrid += `<line x1="${xx}" y1="0" x2="${xx}" y2="${height}" stroke="rgba(255,255,255,0.42)" stroke-width="2.4"/>`;
          visGrid += `<line x1="${xx}" y1="0" x2="${xx}" y2="${height}" stroke="rgba(27,49,76,0.34)" stroke-width="1.2" stroke-dasharray="8 6"/>`;
        }
        // Subtle + snap crosshairs at intersections
        for (let y = 0; y <= gridHeight; y++) {
          for (let x = 0; x <= gridWidth; x++) {
            const cx = x * TILE_SIZE;
            const cy = y * TILE_SIZE;
            visGrid += `<path d="M${cx - 5},${cy} L${cx + 5},${cy} M${cx},${cy - 5} L${cx},${cy + 5}" stroke="#1B314C" stroke-width="1.5" opacity="0.52"/>`;
          }
        }
        // Row/column coordinate pills along top & left edges
        for (let x = 0; x < gridWidth; x++) {
          visGrid += `<rect x="${x * TILE_SIZE + 40}" y="4" width="20" height="14" rx="4" fill="rgba(255,253,248,0.75)"/><text x="${x * TILE_SIZE + 50}" y="14" text-anchor="middle" font-family="Fredoka, sans-serif" font-size="9.5" font-weight="700" fill="#1B314C" opacity="0.72">${x}</text>`;
        }
        for (let y = 0; y < gridHeight; y++) {
          visGrid += `<rect x="4" y="${y * TILE_SIZE + 43}" width="16" height="14" rx="4" fill="rgba(255,253,248,0.75)"/><text x="12" y="${y * TILE_SIZE + 53}" text-anchor="middle" font-family="Fredoka, sans-serif" font-size="9.5" font-weight="700" fill="#1B314C" opacity="0.72">${y}</text>`;
        }
        if (this.layers.editorGrid) this.layers.editorGrid.innerHTML = visGrid;

        let hitHtml = '';
        for (let y = 0; y < gridHeight; y++) {
          for (let x = 0; x < gridWidth; x++) {
            hitHtml += `<rect class="editor-cell" data-x="${x}" data-y="${y}" x="${x * TILE_SIZE}" y="${y * TILE_SIZE}" width="${TILE_SIZE}" height="${TILE_SIZE}" fill="transparent" style="cursor:pointer"/>`;
          }
        }
        this.layers.grid.innerHTML = hitHtml;
        this.layers.grid.querySelectorAll('.editor-cell').forEach((rect) => {
          rect.addEventListener('click', () => {
            if (this.onCellClick) {
              this.onCellClick(Number(rect.dataset.x), Number(rect.dataset.y));
            }
          });
        });
      } else {
        this.layers.grid.innerHTML = '';
        if (this.layers.editorGrid) this.layers.editorGrid.innerHTML = '';
        if (this.layers.editorGhost) this.layers.editorGhost.innerHTML = '';
      }
    }

    this._lastTheme = themeSig;
    const liftPerCm = getLiftPerCmForTheme(themeSig, this.mode);

    // 2. Terrain Backdrop Layer (cached so animations never reset)
    const scenerySig = JSON.stringify(
      (scenery || []).map(
        (s) =>
          `${s.id}:${s.type}:${s.x},${s.y}:${s.rotation || 0}:${s.scale || 1}:${s.offsetX || 0},${s.offsetY || 0}:${s.label || ''}`
      )
    );
    const terrainSig = `${themeSig}|${gridWidth}|${gridHeight}|${scenerySig}`;
    if (this._layerSigs.terrain !== terrainSig) {
      this._layerSigs.terrain = terrainSig;
      this.layers.terrain.innerHTML = this._scopeDefs(this._renderTerrainLayer(state, themeSig));
    }

    // 3. Water / Lagoon Layer
    const bridgePosSig = tiles
      .filter((t) => t.type === 'bridge')
      .map((t) => `${t.id}:${t.x},${t.y}`)
      .join('|');
    const waterSig = `${themeSig}|${gridWidth}|${gridHeight}|${scenerySig}|${bridgePosSig}`;
    if (this._layerSigs.water !== waterSig) {
      this._layerSigs.water = waterSig;
      this.layers.water.innerHTML = this._scopeDefs(this._renderWaterLayer(state, themeSig));
    }

    // 4. Back Landmarks (rendered ABOVE terrain/water, BELOW tracks & trains!)
    const backLmSig = `${this.mode}|${themeSig}|${gridWidth}|${gridHeight}`;
    if (this._layerSigs.backLandmarks !== backLmSig) {
      this._layerSigs.backLandmarks = backLmSig;
      if (themeSig === 'ferris_mine') {
        this.layers.backLandmarks.innerHTML = this._scopeDefs(this._renderFerrisMineBackLandmarks(state));
        this._bindLandmarkClicks(this.layers.backLandmarks);
      } else if (themeSig === 'christmas_living_room') {
        this.layers.backLandmarks.innerHTML = this._scopeDefs(this._renderChristmasLivingRoomBackLandmarks(state));
      } else if (themeSig === 'pirate_island' && this.mode === 'dashboard') {
        this.layers.backLandmarks.innerHTML = this._scopeDefs(this._renderPirateBackLandmarks(state));
      } else if (themeSig === 'knight_castle' && this.mode === 'dashboard') {
        this.layers.backLandmarks.innerHTML = this._scopeDefs(this._renderKnightBackLandmarks(state));
      } else if (themeSig === 'alpine_hills' && this.mode === 'dashboard') {
        this.layers.backLandmarks.innerHTML = this._scopeDefs(this._renderAlpineBackLandmarks(state));
      } else {
        this.layers.backLandmarks.innerHTML = '';
      }
    }

    // 5. Scenery Base Layer (below tracks) + Row-Banded 3D Scenery Prep
    const interactiveSceneryTypes = new Set(['ferris_wheel', 'carousel', 'drop_tower', 'water_ride', 'mine_headframe']);
    const groundOnlySceneryTypes = new Set(['lake_pond', 'quarry_pit']);
    const sortedScenery = [...(scenery || [])].sort((a, b) => {
      const ay = a.y * TILE_SIZE + 50 + (Number(a.offsetY) || 0);
      const by = b.y * TILE_SIZE + 50 + (Number(b.offsetY) || 0);
      return ay - by || a.x - b.x;
    });
    const useDepthBands = this.mode === 'dashboard' && themeSig !== 'ferris_mine';
    const fullScenerySig = `${this.mode}|${themeSig}|${this.selectedSceneryId || ''}|${scenerySig}`;
    if (this._layerSigs.scenery !== fullScenerySig) {
      this._layerSigs.scenery = fullScenerySig;
      let sceneryHtml = '';
      for (const item of sortedScenery) {
        const isSelScenery = this.mode === 'editor' && item.id === this.selectedSceneryId;
        const selFrame = isSelScenery
          ? `<rect x="4" y="4" width="92" height="92" rx="14" fill="#2FB36D" opacity="0.22" stroke="#1B314C" stroke-width="3" stroke-dasharray="6 4"/>`
          : '';
        if (item.type === 'river') {
          if (this.mode === 'editor') {
            sceneryHtml += `
              <g class="scenery-item" data-scenery-id="${item.id}" transform="translate(${item.x * TILE_SIZE}, ${item.y * TILE_SIZE})" style="cursor:pointer">
                ${selFrame}
                <rect x="10" y="10" width="80" height="80" rx="16" fill="#2D8CE0" opacity="0.16" stroke="#1B314C" stroke-width="1.5" stroke-dasharray="5 5"/>
                <text x="50" y="54" text-anchor="middle" font-family="Fredoka, sans-serif" font-size="10" fill="#1B314C">🌊 ${this._escape(item.label || 'Fluss')}</text>
              </g>
            `;
          }
          continue;
        }
        const def = SCENERY_CATALOG[item.type];
        if (!def) continue;
        const sx = item.x * TILE_SIZE;
        const sy = item.y * TILE_SIZE;
        const isInteractiveDash = this.mode === 'dashboard' && interactiveSceneryTypes.has(item.type);
        const baseMarkup = renderSceneryBaseSVG(item);
        const showFullInBaseLayer = !useDepthBands || groundOnlySceneryTypes.has(item.type);
        sceneryHtml += `
          <g class="scenery-item ${showFullInBaseLayer && isInteractiveDash ? 'svg-attraction-clickable' : ''}" data-scenery-id="${item.id}" data-scenery-type="${item.type}" transform="translate(${sx}, ${sy})" ${this.mode === 'editor' || (showFullInBaseLayer && isInteractiveDash) ? 'style="cursor:pointer"' : ''}>
            ${selFrame}
            ${this._sceneryGroundPatch(item.type)}
            ${baseMarkup}
            ${showFullInBaseLayer ? renderUprightScenerySVG(item) : ''}
          </g>
        `;
      }
      this.layers.scenery.innerHTML = this._scopeDefs(sceneryHtml);

      if (this.mode === 'editor') {
        this.layers.scenery.querySelectorAll('.scenery-item').forEach((g) => {
          g.addEventListener('click', (e) => {
            e.stopPropagation();
            const item = (state.track.scenery || []).find((s) => s.id === g.dataset.sceneryId);
            if (item && this.onCellClick) this.onCellClick(item.x, item.y, null, item);
          });
        });
      } else if (this.mode === 'dashboard') {
        this.layers.scenery.querySelectorAll('.svg-attraction-clickable').forEach((g) => {
          g.addEventListener('click', (e) => {
            e.stopPropagation();
            const item = (state.track.scenery || []).find((s) => s.id === g.dataset.sceneryId);
            if (item && this.onSceneryClick) this.onSceneryClick(item, e);
          });
        });
      }
    }

    // 6. UNIFIED SEAM-FREE 2.5D TRACK NETWORK (Globally ordered wood -> grain -> grooves -> details!)
    const { seamlessHtml, handledBridgeIds, runsMeta } = this._renderSeamlessWoodenBridges(tiles, liftPerCm, themeSig);
    this._bridgeRunsMeta = runsMeta;

    const shadowPolys = [];
    const biomeBeds = new Map();
    let mineFloorHtml = '';
    let crossingRoadsHtml = '';
    let trestlesHtml = '';
    let woodBaseHtml = '';
    let woodBodyHtml = '';
    let woodGrainHtml = '';
    let groovesOuterHtml = '';
    let groovesDeepHtml = '';
    let groovesGleamHtml = '';
    let detailsHtml = '';
    let controlsHtml = '';

    // Sort non-bridge tiles by elevation (low -> high) so elevated trestles never draw behind lower beds
    const sortedTiles = [...tiles].sort((a, b) => {
      const ea = a.type === 'overpass' ? (Number(a.lowerElevationCm) || 0) : (Number(a.elevationCm) || 0);
      const eb = b.type === 'overpass' ? (Number(b.lowerElevationCm) || 0) : (Number(b.elevationCm) || 0);
      return ea - eb;
    });

    for (const tile of sortedTiles) {
      const inSeamlessBridge = handledBridgeIds.has(tile.id);
      const tx = tile.x * TILE_SIZE;
      const ty = tile.y * TILE_SIZE;
      const rot = tile.rotation || 0;
      const isSelected = tile.id === this.selectedTileId;
      const isHighlighted = tile.id === this.highlightedTileId;
      const isSwitch = Boolean(TILE_CATALOG[tile.type]?.isSwitch);
      const isBridge = tile.type === 'bridge';
      const isGate = isGateTile(tile);
      const isCrossing = isGate;
      const isCharger = tile.type === 'charger';
      const isStation = tile.type === 'station';
      const isOverpass = tile.type === 'overpass';
      const isStub = Boolean(TILE_CATALOG[tile.type]?.isStub);

      const elevCenter = isOverpass
        ? (Number(tile.lowerElevationCm) || 0)
        : (Number(tile.elevationCm) || 0);
      const liftCenterY = elevCenter * liftPerCm;

      const clickableClass =
        this.mode === 'dashboard' && (isSwitch || isBridge || isCrossing || isCharger)
          ? 'svg-switch-clickable'
          : this.mode !== 'dashboard'
          ? 'svg-tile-interactive'
          : '';

      if (!inSeamlessBridge) {
        const biome = detectTileTerrainBiome(tile, state, themeSig);
        const segPairs = getTileSegmentPortPairs(tile, false);
        const pal = getWoodPaletteForElevation(elevCenter);
        const isDiverge = tile.state?.branch === 'diverge';

        // Subterranean mine floor for standalone quarry tunnels (not inside unified ferris_mine cutaway!)
        if (isUndergroundTile(tile) && themeSig !== 'ferris_mine') {
          const isVertTile = isOverpass ? (rot % 180 === 0) : (rot % 180 !== 0);
          mineFloorHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) ${isVertTile ? 'rotate(90, 50, 50)' : ''}" pointer-events="none">
              <rect x="-1" y="21" width="102" height="58" fill="#0D0907"/>
              <rect x="-1" y="26" width="102" height="48" fill="url(#mine-floor)"/>
              <ellipse cx="32" cy="50" rx="28" ry="22" fill="url(#mine-glow)" opacity="0.45"/>
              <ellipse cx="70" cy="50" rx="28" ry="22" fill="url(#mine-glow)" opacity="0.45"/>
            </g>
          `;
        }

        // Crossing road / Burgtor towers go UNDER/OVER the wooden track planks!
        if (isGate) {
          const animP = this._crossingAnim.get(tile.id)?.progress;
          const cp =
            tile.type === 'burgtor'
              ? buildBurgtorParts(tile, liftCenterY, animP, this.mode === 'dashboard')
              : buildCrossingParts(tile, liftCenterY, animP, this.mode === 'dashboard');
          crossingRoadsHtml += cp.roadHtml;
          detailsHtml += cp.gatesHtml;
        }

        segPairs.forEach(([pA, pB], segIdx) => {
          const geom = sampleSegmentGeometry(tiles, tile, pA, pB, liftPerCm, 12, 0.7);
          const dCenter = buildPolylinePath(geom.center);
          const dCenterRaw = buildPolylinePath(geom.centerRaw);
          const dLeftG = buildPolylinePath(geom.leftG);
          const dRightG = buildPolylinePath(geom.rightG);

          // Cast Shadow Polygon on Ground Plane (hugs tight at 0cm, detaches cleanly at +7cm!)
          if (!isUndergroundTile(tile)) {
            const shL = [];
            const shR = [];
            for (const s of geom.samples) {
              const ePos = Math.max(0, s.e);
              const wSh = 21 + ePos * 0.9;
              const shx = liftPerCm > 4.5 ? 2.0 + ePos * 2.7 : 1.8 + ePos * (liftPerCm > 0 ? 2.2 : 1.3);
              const shy = liftPerCm > 4.5 ? 3.0 + ePos * 2.9 : 2.8 + ePos * (liftPerCm > 0 ? 2.4 : 2.1);
              shL.push(`${(s.gx + s.nx * wSh + shx).toFixed(1)},${(s.gy + s.ny * wSh + shy).toFixed(1)}`);
              shR.push(`${(s.gx - s.nx * wSh + shx).toFixed(1)},${(s.gy - s.ny * wSh + shy).toFixed(1)}`);
            }
            shadowPolys.push(`M ${shL.join(' L ')} L ${shR.reverse().join(' L ')} Z`);
          }

          // Biome Ground Bedding for near-ground tracks
          if (!isUndergroundTile(tile) && !isOverpass && Math.max(geom.eA, geom.eMid, geom.eB) < 1.2 && Math.min(geom.eA, geom.eMid, geom.eB) > -0.6) {
            if (!biomeBeds.has(biome)) biomeBeds.set(biome, []);
            biomeBeds.get(biome).push(dCenter);
          }

          // Trestles / Retaining Walls
          trestlesHtml += renderSegmentSubstructure(tile, geom, liftPerCm, biome, themeSig);

          // Global Pass B: Wood Outer Shadow & Rim (butt-capped with C1-matched bleed = ZERO seam & ZERO groove erasure!)
          woodBaseHtml += `
            <path d="${dCenter}" fill="none" stroke="#23170D" stroke-width="41.5" stroke-linecap="butt" stroke-linejoin="round" opacity="0.30"/>
            <path d="${dCenter}" fill="none" stroke="${pal.woodEdge}" stroke-width="39" stroke-linecap="butt" stroke-linejoin="round"/>
          `;

          // Global Pass C: Beechwood Plank Body & Sunlit Crown
          woodBodyHtml += `
            <path d="${dCenter}" fill="none" stroke="${pal.woodBody}" stroke-width="34.5" stroke-linecap="butt" stroke-linejoin="round"/>
            <path d="${dCenter}" fill="none" stroke="${pal.woodCrown}" stroke-width="24.5" stroke-linecap="butt" stroke-linejoin="round" opacity="0.46"/>
          `;

          // Global Pass D: Subtle Timber Tie Grain
          woodGrainHtml += `
            <path d="${dCenterRaw}" fill="none" stroke="${pal.grainTick}" stroke-width="31" stroke-linecap="butt" stroke-dasharray="3.2 8.8" stroke-dashoffset="-1.6" opacity="0.28"/>
          `;

          // Global Passes E, F, G: Carved BRIO Wheel Grooves + Satin Rail Gleam (ALWAYS above ALL wood bodies!)
          groovesOuterHtml += `
            <path d="${dLeftG}" fill="none" stroke="${pal.grooveOuter}" stroke-width="6.2" stroke-linecap="butt" stroke-linejoin="round"/>
            <path d="${dRightG}" fill="none" stroke="${pal.grooveOuter}" stroke-width="6.2" stroke-linecap="butt" stroke-linejoin="round"/>
          `;
          groovesDeepHtml += `
            <path d="${dLeftG}" fill="none" stroke="${pal.grooveDeep}" stroke-width="3.8" stroke-linecap="butt" stroke-linejoin="round" opacity="0.88"/>
            <path d="${dRightG}" fill="none" stroke="${pal.grooveDeep}" stroke-width="3.8" stroke-linecap="butt" stroke-linejoin="round" opacity="0.88"/>
          `;
          groovesGleamHtml += `
            <path d="${dLeftG}" fill="none" stroke="${pal.railGleam}" stroke-width="1.35" stroke-linecap="butt" stroke-linejoin="round" opacity="${pal.railSheenOp}"/>
            <path d="${dRightG}" fill="none" stroke="${pal.railGleam}" stroke-width="1.35" stroke-linecap="butt" stroke-linejoin="round" opacity="${pal.railSheenOp}"/>
          `;

          // Guardrails & lashed bamboo handrails on high viaduct segments (e >= 3.0 cm, or >= 2.2 on pirate_island!)
          const maxSegE = Math.max(geom.eA, geom.eMid, geom.eB);
          const isPirateBambooRail = themeSig === 'pirate_island' && maxSegE >= 2.2;
          if ((tile.type === 'elevated' || tile.type === 'stone_viaduct' || tile.type === 'steel_bridge' || maxSegE >= 3.0 || isPirateBambooRail) && !isSwitch && !isOverpass && !isUndergroundTile(tile)) {
            const dRL = buildPolylinePath(geom.leftRail);
            const dRR = buildPolylinePath(geom.rightRail);
            const railCol = tile.type === 'steel_bridge' ? '#475569' : tile.type === 'stone_viaduct' ? '#94A3B8' : isPirateBambooRail ? '#B6AA4D' : '#B87A44';
            const postCol = tile.type === 'steel_bridge' ? '#CBD5E1' : tile.type === 'stone_viaduct' ? '#CBD5E1' : isPirateBambooRail ? '#5C3A21' : '#F2B705';
            detailsHtml += `
              <path d="${dRL}" fill="none" stroke="#1B314C" stroke-width="6.4" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="${dRL}" fill="none" stroke="${railCol}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="${dRR}" fill="none" stroke="#1B314C" stroke-width="6.4" stroke-linecap="round" stroke-linejoin="round"/>
              <path d="${dRR}" fill="none" stroke="${railCol}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>
            `;
            const rLast = geom.leftRail.length - 1;
            const postMid = Math.round(rLast * 0.5);
            for (const pi of [Math.round(rLast / 6), postMid, Math.round((rLast * 5) / 6)]) {
              const pl = geom.leftRail[pi];
              const pr = geom.rightRail[pi];
              detailsHtml += `
                <circle cx="${pl.x.toFixed(1)}" cy="${pl.y.toFixed(1)}" r="3.2" fill="${postCol}" stroke="#1B314C" stroke-width="1.3"/>
                <circle cx="${pr.x.toFixed(1)}" cy="${pr.y.toFixed(1)}" r="3.2" fill="${postCol}" stroke="#1B314C" stroke-width="1.3"/>
              `;
              if (pi === postMid && maxSegE >= 4.5) {
                detailsHtml += `
                  <circle cx="${pl.x.toFixed(1)}" cy="${pl.y.toFixed(1)}" r="6" fill="#FFE066" opacity="0.34" class="park-light-bulb fairy-twinkle-a"/>
                  <circle cx="${pr.x.toFixed(1)}" cy="${pr.y.toFixed(1)}" r="6" fill="#FFE066" opacity="0.34" class="park-light-bulb fairy-twinkle-b"/>
                `;
              }
            }
          }

          // Active route dashed indicator on switches
          if (isSwitch) {
            const isActiveSeg = (segIdx === 0 && !isDiverge) || (segIdx === 1 && isDiverge);
            if (isActiveSeg) {
              detailsHtml += `<path d="${dCenterRaw}" fill="none" stroke="${isDiverge ? '#D84B55' : '#2FB36D'}" stroke-width="5.2" stroke-dasharray="8 6" stroke-linecap="round" opacity="0.92"/>`;
            }
          }
        });

        // Tile-Specific Surface Accents (Charger copper strips, Switch knob, Construction bumper, Tunnel portals)
        if (isCharger) {
          const chargingNow = Boolean(tile.state?.chargingActive);
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              ${chargingNow ? `<rect x="6" y="20" width="88" height="60" rx="14" fill="#2D8CE0" opacity="0.22"/>` : ''}
              <rect x="16" y="37" width="68" height="6.5" rx="3" fill="#E38B2C" stroke="#1B314C" stroke-width="1.5"/>
              <rect x="16" y="56.5" width="68" height="6.5" rx="3" fill="#E38B2C" stroke="#1B314C" stroke-width="1.5"/>
              <line x1="20" y1="39.5" x2="80" y2="39.5" stroke="#FFD788" stroke-width="1.3"/>
              <line x1="20" y1="59" x2="80" y2="59" stroke="#FFD788" stroke-width="1.3"/>
              <g class="${chargingNow ? 'charger-bolt-pulse' : ''}">
                <circle cx="50" cy="18" r="11.5" fill="${chargingNow ? '#2D8CE0' : '#4E7996'}" stroke="#1B314C" stroke-width="2.1"/>
                <polygon points="52,10 45,19 50,19 48,26 56,17 51,17" fill="${chargingNow ? '#FFF59D' : '#FFFFFF'}"/>
              </g>
            </g>
          `;
        } else if (isSwitch && this.mode !== 'preview') {
          const isLeftSw = tile.type === 'switch_left' || tile.type === 'switch_45_left';
          const isYSw = tile.type === 'switch_y' || tile.type === 'switch_y_45';
          const knobY = isLeftSw ? 78 : isYSw ? 50 : 22;
          const arrowPath = isYSw
            ? (isDiverge ? 'M-4,-4 Q0,4 5,4' : 'M-4,4 Q0,-4 5,-4')
            : isDiverge
            ? (isLeftSw ? 'M-4,4 Q0,-4 5,-4' : 'M-4,-4 Q0,4 5,4')
            : 'M-5,0 L5,0';
          const tipY = isYSw
            ? (isDiverge ? '4' : '-4')
            : isDiverge
            ? (isLeftSw ? '-4' : '4')
            : '0';
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <g class="switch-knob" transform="translate(76, ${knobY})">
                <circle cx="0" cy="0" r="13" fill="${isDiverge ? '#D84B55' : '#2FB36D'}" stroke="#1B314C" stroke-width="2.4"/>
                <path d="${arrowPath}" fill="none" stroke="#FFFFFF" stroke-width="2.8" stroke-linecap="round"/>
                <circle cx="5" cy="${tipY}" r="2.2" fill="#FFFFFF"/>
              </g>
            </g>
          `;
        } else if (isStation) {
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <rect x="12" y="25" width="76" height="7" rx="2" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.6"/>
              <rect x="16" y="4" width="68" height="22" rx="4" fill="#D84B55" stroke="#1B314C" stroke-width="2"/>
              <rect x="22" y="8" width="56" height="10" rx="2" fill="#FFFDF8" opacity="0.9"/>
              <circle cx="50" cy="13" r="4.2" fill="#F2B705" stroke="#1B314C" stroke-width="1.4"/>
              <line x1="50" y1="13" x2="50" y2="10.5" stroke="#1B314C" stroke-width="1.2" stroke-linecap="round"/>
              <line x1="50" y1="13" x2="52.5" y2="13" stroke="#1B314C" stroke-width="1.2" stroke-linecap="round"/>
            </g>
          `;
        } else if (isStub) {
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <rect x="52" y="27" width="14" height="46" rx="4" fill="#F2B705" stroke="#1B314C" stroke-width="2.5"/>
              <path d="M53,36 L65,44 M53,48 L65,56 M53,60 L65,68" stroke="#1B314C" stroke-width="3"/>
            </g>
          `;
        } else if (tile.type === 'tunnel') {
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <ellipse cx="22" cy="50" rx="14" ry="24" fill="#132338" opacity="0.95"/>
              <ellipse cx="78" cy="50" rx="14" ry="24" fill="#132338" opacity="0.95"/>
              <rect x="20" y="26" width="60" height="48" fill="#132338" opacity="0.92"/>
              <rect x="11" y="23" width="7" height="54" rx="3" fill="#8C5A3C" stroke="#1B314C" stroke-width="2"/>
              <rect x="82" y="23" width="7" height="54" rx="3" fill="#8C5A3C" stroke="#1B314C" stroke-width="2"/>
            </g>
          `;
        } else if (tile.type === 'criss_cross') {
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <polygon points="18,30 58,30 82,70 42,70" fill="#94A3B8" opacity="0.90" stroke="#1B314C" stroke-width="1.8" stroke-linejoin="round"/>
              <line x1="18" y1="42" x2="72" y2="42" stroke="#3B2310" stroke-width="4.4"/>
              <line x1="28" y1="58" x2="82" y2="58" stroke="#3B2310" stroke-width="4.4"/>
              <line x1="31" y1="70" x2="62" y2="30" stroke="#3B2310" stroke-width="4.4"/>
              <line x1="47" y1="70" x2="78" y2="30" stroke="#3B2310" stroke-width="4.4"/>
              <line x1="18" y1="42" x2="72" y2="42" stroke="#E2E8F0" stroke-width="1.3"/>
              <line x1="28" y1="58" x2="82" y2="58" stroke="#E2E8F0" stroke-width="1.3"/>
              <line x1="31" y1="70" x2="62" y2="30" stroke="#E2E8F0" stroke-width="1.3"/>
              <line x1="47" y1="70" x2="78" y2="30" stroke="#E2E8F0" stroke-width="1.3"/>
              <circle cx="50" cy="50" r="3.2" fill="#F2B705" stroke="#1B314C" stroke-width="1.2"/>
            </g>
          `;
        } else if (tile.type === 'crossing_90') {
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <rect x="30" y="30" width="40" height="40" rx="5" fill="#94A3B8" opacity="0.88" stroke="#1B314C" stroke-width="1.8"/>
              <line x1="33" y1="42" x2="67" y2="42" stroke="#3B2310" stroke-width="4.4"/>
              <line x1="33" y1="58" x2="67" y2="58" stroke="#3B2310" stroke-width="4.4"/>
              <line x1="42" y1="33" x2="42" y2="67" stroke="#3B2310" stroke-width="4.4"/>
              <line x1="58" y1="33" x2="58" y2="67" stroke="#3B2310" stroke-width="4.4"/>
              <line x1="33" y1="42" x2="67" y2="42" stroke="#E2E8F0" stroke-width="1.3"/>
              <line x1="33" y1="58" x2="67" y2="58" stroke="#E2E8F0" stroke-width="1.3"/>
              <line x1="42" y1="33" x2="42" y2="67" stroke="#E2E8F0" stroke-width="1.3"/>
              <line x1="58" y1="33" x2="58" y2="67" stroke="#E2E8F0" stroke-width="1.3"/>
              <circle cx="50" cy="50" r="3.2" fill="#F2B705" stroke="#1B314C" stroke-width="1.2"/>
            </g>
          `;
        } else if ((tile.type === 'curve_short_left' || tile.type === 'curve_short_right') && this.mode === 'editor') {
          const isR = tile.type === 'curve_short_right';
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <circle cx="76" cy="${isR ? 24 : 76}" r="7.5" fill="#F2B705" stroke="#1B314C" stroke-width="1.4" opacity="0.92"/>
              <text x="76" y="${isR ? 27 : 79}" text-anchor="middle" font-size="6.8" font-weight="900" fill="#1B314C">R90</text>
            </g>
          `;
        } else if (tile.type === 'ramp_curve_left' || tile.type === 'ramp_curve_right') {
          const isR = tile.type === 'ramp_curve_right';
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <circle cx="72" cy="${isR ? 28 : 72}" r="11" fill="#7D4E32" stroke="#1B314C" stroke-width="1.5" opacity="0.9"/>
              <path d="M67,${isR ? 31 : 75} L72,${isR ? 23 : 67} L77,${isR ? 31 : 75}" fill="none" stroke="#FFFDF8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
            </g>
          `;
        } else if (tile.type === 'wobbly_straight') {
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <path d="M12,50 Q24,42 36,50 T60,50 T84,50" fill="none" stroke="#D84B55" stroke-width="3.8" stroke-linecap="round" opacity="0.82"/>
              <path d="M12,50 Q24,42 36,50 T60,50 T84,50" fill="none" stroke="#FFFDF8" stroke-width="1.5" stroke-linecap="round" opacity="0.88"/>
            </g>
          `;
        } else if (tile.type === 'rocky_pass') {
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <path d="M8,28 Q14,12 28,14 Q36,19 38,28 Z" fill="#64748B" stroke="#1B314C" stroke-width="1.7" stroke-linejoin="round"/>
              <path d="M14,20 Q20,14 28,16" fill="none" stroke="#CBD5E1" stroke-width="1.8" stroke-linecap="round" opacity="0.75"/>
              <path d="M60,28 Q66,13 80,15 Q88,20 90,28 Z" fill="#475569" stroke="#1B314C" stroke-width="1.7" stroke-linejoin="round"/>
              <path d="M66,20 Q72,15 79,17" fill="none" stroke="#94A3B8" stroke-width="1.6" stroke-linecap="round" opacity="0.7"/>
              <path d="M16,72 Q22,87 36,85 Q44,80 46,72 Z" fill="#64748B" stroke="#1B314C" stroke-width="1.7" stroke-linejoin="round"/>
              <path d="M54,72 Q62,86 76,84 Q84,79 86,72 Z" fill="#475569" stroke="#1B314C" stroke-width="1.7" stroke-linejoin="round"/>
              <circle cx="41" cy="24" r="3.4" fill="#40916C" stroke="#1B314C" stroke-width="1.1"/>
              <circle cx="51" cy="76" r="3.2" fill="#52B788" stroke="#1B314C" stroke-width="1.1"/>
            </g>
          `;
        } else if (tile.type === 'rocky_curve_left' || tile.type === 'rocky_curve_right') {
          const isR = tile.type === 'rocky_curve_right';
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <g transform="${isR ? 'translate(0, 100) scale(1, -1)' : ''}">
                <path d="M58,84 Q64,60 78,62 Q88,68 92,84 Z" fill="#64748B" stroke="#1B314C" stroke-width="1.7" stroke-linejoin="round"/>
                <path d="M65,70 Q71,63 79,65" fill="none" stroke="#CBD5E1" stroke-width="1.6" stroke-linecap="round" opacity="0.7"/>
                <polygon points="72,62 63,46 81,46" fill="#2D6A4F" stroke="#1B314C" stroke-width="1.4" stroke-linejoin="round"/>
                <polygon points="72,72 60,54 84,54" fill="#40916C" stroke="#1B314C" stroke-width="1.4" stroke-linejoin="round"/>
              </g>
            </g>
          `;
        } else if (tile.type === 'pirate_bridge') {
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <!-- Weathered boardwalk planks & heavy timber side rails -->
              <line x1="0" y1="22" x2="100" y2="22" stroke="#4A2D19" stroke-width="7.5" stroke-dasharray="14 6"/>
              <line x1="0" y1="78" x2="100" y2="78" stroke="#4A2D19" stroke-width="7.5" stroke-dasharray="14 6"/>
              <!-- Catenary hemp rope railings -->
              <path d="M0,18 Q25,25 50,18 Q75,25 100,18" fill="none" stroke="#D9A441" stroke-width="3" stroke-linecap="round"/>
              <path d="M0,82 Q25,75 50,82 Q75,75 100,82" fill="none" stroke="#D9A441" stroke-width="3" stroke-linecap="round"/>
              <rect x="6" y="13" width="9" height="14" rx="2" fill="#5C3A21" stroke="#1B314C" stroke-width="1.4"/>
              <rect x="85" y="13" width="9" height="14" rx="2" fill="#5C3A21" stroke="#1B314C" stroke-width="1.4"/>
              <rect x="6" y="73" width="9" height="14" rx="2" fill="#5C3A21" stroke="#1B314C" stroke-width="1.4"/>
              <rect x="85" y="73" width="9" height="14" rx="2" fill="#5C3A21" stroke="#1B314C" stroke-width="1.4"/>
              <circle cx="10.5" cy="17" r="4.5" fill="#FDE047" stroke="#1B314C" stroke-width="1.3" class="mine-lantern-glow"/>
              <circle cx="89.5" cy="83" r="4.5" fill="#FDE047" stroke="#1B314C" stroke-width="1.3" class="mine-lantern-glow"/>
            </g>
          `;
        } else if (tile.type === 'pirate_cave') {
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <rect x="14" y="25" width="72" height="50" rx="4" fill="#0F172A" opacity="0.82"/>
              <path d="M4,20 Q30,2 50,6 Q72,2 96,20 L96,34 L4,34 Z" fill="#334155" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
              <path d="M4,80 Q30,98 50,94 Q72,98 96,80 L96,66 L4,66 Z" fill="#334155" stroke="#1B314C" stroke-width="2" stroke-linejoin="round"/>
              <circle cx="22" cy="28" r="4.6" fill="#FACC15" stroke="#1B314C" stroke-width="1.2" class="fireplace-flame"/>
              <circle cx="78" cy="72" r="4.6" fill="#FACC15" stroke="#1B314C" stroke-width="1.2" class="fireplace-flame"/>
            </g>
          `;
        } else if (tile.type === 'castle_bridge') {
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <rect x="0" y="20" width="100" height="8" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="1.8"/>
              <rect x="0" y="72" width="100" height="8" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="1.8"/>
              <!-- Heavy Iron Drawbridge Chains -->
              <line x1="6" y1="24" x2="94" y2="24" stroke="#CBD5E1" stroke-width="2.6" stroke-dasharray="5 3"/>
              <line x1="6" y1="76" x2="94" y2="76" stroke="#CBD5E1" stroke-width="2.6" stroke-dasharray="5 3"/>
              <!-- Heraldic Crimson Shields & Pennants -->
              <path d="M44,12 L56,12 L56,22 Q50,27 44,22 Z" fill="#DC2626" stroke="#FACC15" stroke-width="1.4"/>
              <path d="M44,74 L56,74 L56,84 Q50,89 44,84 Z" fill="#DC2626" stroke="#FACC15" stroke-width="1.4"/>
              <polygon points="8,20 22,8 8,8" fill="#DC2626" stroke="#1B314C" stroke-width="1.2" class="pennant-wave"/>
              <polygon points="92,80 78,92 92,92" fill="#DC2626" stroke="#1B314C" stroke-width="1.2" class="pennant-wave"/>
            </g>
          `;
        } else if (tile.type === 'castle_wall_track') {
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <!-- Rear Gray-Brick Crenellated Castle Parapet -->
              <rect x="0" y="14" width="100" height="14" rx="2" fill="#7C8A9B" stroke="#1B314C" stroke-width="1.8"/>
              <path d="M0,21 L100,21 M22,14 L22,21 M50,21 L50,28 M78,14 L78,21" stroke="#475569" stroke-width="1.15" opacity="0.8"/>
              <rect x="6" y="8" width="17" height="10" rx="1" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.4"/>
              <rect x="41" y="8" width="18" height="10" rx="1" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.4"/>
              <rect x="77" y="8" width="17" height="10" rx="1" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.4"/>
              <rect x="0" y="72" width="100" height="12" rx="2" fill="#7C8A9B" stroke="#1B314C" stroke-width="1.7"/>
              <path d="M0,78 L100,78 M30,72 L30,78 M66,78 L66,84" stroke="#475569" stroke-width="1.1" opacity="0.8"/>
            </g>
          `;
        } else if (tile.type === 'alpine_pass') {
          detailsHtml += `
            <g transform="translate(${tx}, ${(ty - liftCenterY).toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
              <line x1="6" y1="22" x2="94" y2="22" stroke="#7D4E32" stroke-width="3.2" stroke-dasharray="14 6"/>
              <line x1="6" y1="78" x2="94" y2="78" stroke="#7D4E32" stroke-width="3.2" stroke-dasharray="14 6"/>
              <circle cx="20" cy="16" r="3.4" fill="#FDE047"/><circle cx="76" cy="84" r="3.4" fill="#FFFDF8"/>
              <circle cx="62" cy="15" r="2.8" fill="#F87171"/><circle cx="34" cy="85" r="2.8" fill="#FDE047"/>
            </g>
          `;
        }
      }

      // Clickable Tile Hitbox + Badges (NFC, Elevation in Editor, Charger/Overpass Label)
      const nfcBadge = tile.rfidUid
        ? `
          <g class="rfid-checkpoint-dot" data-rfid-tile="${tile.id}" transform="translate(50, 50)" pointer-events="none">
            <circle cx="0" cy="0" r="${this.mode === 'rfid' ? 11 : 6.2}" fill="#F2B705" stroke="#1B314C" stroke-width="2.1"/>
            ${
              this.mode === 'rfid'
                ? `<text x="0" y="3.5" text-anchor="middle" font-size="9" font-weight="800" fill="#1B314C">NFC</text>`
                : `<circle cx="0" cy="0" r="2.1" fill="#1B314C"/>`
            }
          </g>`
        : '';

      const elevBadge =
        this.mode === 'editor' && Math.abs(elevCenter) >= 0.1
          ? `
            <g transform="translate(80, 16)" pointer-events="none">
              <rect x="-17" y="-8" width="34" height="15" rx="6" fill="${elevCenter < 0 ? '#451A03' : '#1B314C'}" stroke="#FFFDF8" stroke-width="1.4"/>
              <text x="0" y="3" text-anchor="middle" font-family="Fredoka, sans-serif" font-size="8.5" font-weight="700" fill="${elevCenter < 0 ? '#FDBA74' : '#F2B705'}">${elevCenter > 0 ? '+' : ''}${elevCenter}cm</text>
            </g>`
          : '';

      const showTilePill = this.mode === 'dashboard' && (isCharger || isStation || isStub);
      const pillMarkup = showTilePill
        ? `
          <g transform="translate(50, 96)" pointer-events="none">
            <rect x="-46" y="-9" width="92" height="16" rx="8" fill="#FFFDF8" opacity="0.93" stroke="#1B314C" stroke-width="1.6"/>
            <text x="0" y="2.5" text-anchor="middle" font-family="Fredoka, sans-serif" font-size="9.2" font-weight="600" fill="#1B314C">${this._escape(
              tile.label.slice(0, 16)
            )}</text>
          </g>`
        : '';

      const hitY = ty - liftCenterY;
      controlsHtml += `
        <g class="track-tile ${clickableClass}" data-tile-id="${tile.id}" transform="translate(${tx}, ${hitY.toFixed(1)})">
          ${
            isSelected
              ? `<rect x="3" y="3" width="94" height="94" rx="14" fill="#F2B705" opacity="0.28" stroke="#1B314C" stroke-width="3" stroke-dasharray="6 4"/>`
              : ''
          }
          ${
            isHighlighted
              ? `<rect x="2" y="2" width="96" height="96" rx="16" fill="#D84B55" opacity="0.24" stroke="#D84B55" stroke-width="4" class="highlight-pulse"/>`
              : ''
          }
          <rect class="tile-hover-ring" x="4" y="4" width="92" height="92" rx="14" fill="#6E8CA0" opacity="0"/>
          ${nfcBadge}
          ${elevBadge}
          ${pillMarkup}
        </g>
      `;
    }

    // Build biome bedding pass
    let bedHtml = '';
    for (const [biome, bPaths] of biomeBeds.entries()) {
      const pal = BIOME_BED_PALETTE[biome] || BIOME_BED_PALETTE.land;
      const d = bPaths.join(' ');
      if (pal.blendOpacity > 0) {
        bedHtml += `<path d="${d}" fill="none" stroke="${pal.blend}" stroke-width="52" stroke-linecap="round" stroke-linejoin="round" opacity="${pal.blendOpacity}" filter="url(#track-blend-blur)"/>`;
      }
      bedHtml += `
        <path d="${d}" fill="none" stroke="${pal.edge}" stroke-width="44" stroke-linecap="round" stroke-linejoin="round" opacity="${pal.edgeOpacity}"/>
        <path d="${d}" fill="none" stroke="${pal.shoulder}" stroke-width="41" stroke-linecap="round" stroke-linejoin="round" opacity="${pal.shoulderOpacity}"/>
      `;
    }

    const globalShadowHtml =
      shadowPolys.length > 0
        ? `<path d="${shadowPolys.join(' ')}" fill="#0D1824" opacity="0.26" filter="url(#track-shadow-blur)"/>`
        : '';

    // For ferris_mine, add full wooden trestle piers, X-bracing, beam fascia & guardrails under BOTH
    // ground-level river crossings (t_3_4 <-> t_4_4 at y=450 and t_3_5 <-> t_4_5 at y=550), and mask
    // ground bedding cleanly out of the river channel so turquoise water shows beneath the wooden supports!
    let riverBridgeSupportsHtml = '';
    let riverBridgeRailsHtml = '';
    let bedMaskDef = '';
    let bedMaskAttr = '';
    if (themeSig === 'ferris_mine') {
      const rb = this._renderFerrisMineRiverBridgeSupports(gridWidth, gridHeight);
      riverBridgeSupportsHtml = rb.supportsHtml;
      riverBridgeRailsHtml = rb.railsHtml;
      const sx = ((gridWidth * TILE_SIZE) / 1000).toFixed(4);
      const sy = ((gridHeight * TILE_SIZE) / 700).toFixed(4);
      bedMaskDef = `
        <defs>
          <mask id="fm-river-bed-mask">
            <rect x="0" y="0" width="${gridWidth * TILE_SIZE}" height="${gridHeight * TILE_SIZE}" fill="#FFFFFF"/>
            <g transform="scale(${sx}, ${sy})">
              <path d="M 384,412 L 428,412 L 434,484 L 448,568 L 442,606 L 390,606 L 392,542 L 384,478 Z" fill="#000000"/>
            </g>
          </mask>
        </defs>
      `;
      bedMaskAttr = ' mask="url(#fm-river-bed-mask)"';
    }

    const gradeChevronsHtml = this._renderTrackGradeIndicators(tiles, liftPerCm);

    this.layers.tracks.innerHTML = this._scopeDefs(`
      ${bedMaskDef}
      <g class="tracks-shadows" pointer-events="none">${globalShadowHtml}</g>
      <g class="tracks-beds" pointer-events="none"${bedMaskAttr}>${bedHtml}${mineFloorHtml}${crossingRoadsHtml}</g>
      <g class="tracks-trestles" pointer-events="none">${trestlesHtml}${riverBridgeSupportsHtml}</g>
      <g class="tracks-wood-base" pointer-events="none">${woodBaseHtml}</g>
      <g class="tracks-wood-body" pointer-events="none">${woodBodyHtml}</g>
      <g class="tracks-wood-grain" pointer-events="none">${woodGrainHtml}</g>
      <g class="tracks-grooves-outer" pointer-events="none">${groovesOuterHtml}</g>
      <g class="tracks-grooves-deep" pointer-events="none">${groovesDeepHtml}</g>
      <g class="tracks-grooves-gleam" pointer-events="none">${groovesGleamHtml}</g>
      <g class="tracks-details" pointer-events="none">${detailsHtml}${riverBridgeRailsHtml}</g>
      ${seamlessHtml}
      <g class="tracks-grade-indicators" pointer-events="none">${gradeChevronsHtml}</g>
      <g class="tracks-controls">${controlsHtml}</g>
    `);

    // Bind tile click listeners
    this.layers.tracks.querySelectorAll('.track-tile').forEach((node) => {
      node.addEventListener('click', (e) => {
        e.stopPropagation();
        const tileId = node.dataset.tileId;
        const tile = state.track.tiles.find((t) => t.id === tileId);
        if (!tile) return;
        if (this.mode === 'editor' && this.onCellClick) {
          this.onCellClick(tile.x, tile.y, tile);
        } else if (this.onTileClick) {
          this.onTileClick(tile, e);
        }
      });
    });

    // 7, 8. Row-Banded 2.5D Z-Order Engine (dashboard) OR Classic Flat Layers (editor/rfid/ferris_mine)
    const overpassSig =
      `${this.mode}|${themeSig}|${liftPerCm}|` +
      tiles
        .filter((t) => t.type === 'overpass')
        .map((t) => {
          const [upA, upB] = getTileSegmentPortPairs(t, true)[0];
          const eA = getSharedPortElevation(tiles, t, upA);
          const eB = getSharedPortElevation(tiles, t, upB);
          return `${t.id}:${t.x},${t.y}:${t.rotation || 0}:${t.elevationCm || 6}:${eA.toFixed(2)}:${eB.toFixed(2)}`;
        })
        .join('|');
    const tunnelSig =
      `${this.mode}|${themeSig}|${gridWidth}|${gridHeight}|${liftPerCm}|` +
      tiles
        .filter((t) => t.type === 'tunnel' || t.type === 'pirate_cave' || t.type === 'burgtor' || t.type === 'castle_wall_track' || isUndergroundTile(t))
        .map((t) => `${t.id}:${t.type}:${t.x},${t.y}:${t.rotation || 0}:${t.elevationCm || 0}:${t.lowerElevationCm || 0}:${t.state?.style || ''}`)
        .join('|');

    if (useDepthBands) {
      // Clear flat global overpass/tunnel layers; everything interleaves by ground row in layer-depth-bands!
      this.layers.overpassDecks.innerHTML = '';
      this.layers.tunnelRoofs.innerHTML = '';
      this._layerSigs.overpassDecks = overpassSig;
      this._layerSigs.tunnelRoofs = tunnelSig;

      const depthSig = `${themeSig}|${gridWidth}|${gridHeight}|${scenerySig}|${overpassSig}|${tunnelSig}`;
      if (this._layerSigs.depthBands !== depthSig && this.layers.depthBands) {
        this._layerSigs.depthBands = depthSig;
        // Re-home any cached train nodes out of depthBands before rebuilding DOM so train references stay alive!
        for (const entry of this._trainNodeCache.values()) {
          if (entry.g && entry.g.parentNode) this.layers.trains.appendChild(entry.g);
          if (entry.tenderG && entry.tenderG.parentNode) this.layers.trains.appendChild(entry.tenderG);
          if (entry.couplerLine && entry.couplerLine.parentNode) this.layers.trains.appendChild(entry.couplerLine);
          entry.layerKey = 'base';
          entry.tenderLayerKey = 'base';
        }

        const maxRow = gridHeight + 1;
        const structByRow = Array.from({ length: maxRow + 1 }, () => []);
        const overpassByRow = Array.from({ length: maxRow + 1 }, () => []);
        const roofByRow = Array.from({ length: maxRow + 1 }, () => []);

        for (const item of sortedScenery) {
          if (item.type === 'river' || groundOnlySceneryTypes.has(item.type)) continue;
          if (!SCENERY_CATALOG[item.type]) continue;
          const anchorY = item.y * TILE_SIZE + 50 + (Number(item.offsetY) || 0);
          const r = Math.max(0, Math.min(maxRow, Math.floor(anchorY / TILE_SIZE)));
          const isInteractiveDash = interactiveSceneryTypes.has(item.type);
          structByRow[r].push(`
            <g class="scenery-item ${isInteractiveDash ? 'svg-attraction-clickable' : ''}" data-scenery-id="${item.id}" data-scenery-type="${item.type}" transform="translate(${item.x * TILE_SIZE}, ${item.y * TILE_SIZE})" ${isInteractiveDash ? 'style="cursor:pointer"' : ''}>
              ${renderUprightScenerySVG(item)}
            </g>
          `);
        }

        for (const tile of tiles) {
          const r = Math.max(0, Math.min(maxRow, tile.y));
          if (tile.type === 'overpass') {
            overpassByRow[r].push(this._renderOverpassUpperDecks([tile], liftPerCm));
          }
          const roofHtml = this._renderSingleTileRoof3D(tile, liftPerCm);
          if (roofHtml) roofByRow[r].push(roofHtml);
        }

        let bandsHtml = '';
        for (let r = 0; r <= maxRow; r++) {
          bandsHtml += `
            <g class="depth-row" data-row="${r}">
              <g class="row-structures" data-row-struct="${r}">${structByRow[r].join('')}</g>
              <g class="row-trains-low" data-row-trains-low="${r}"></g>
              <g class="row-overpass" data-row-overpass="${r}" pointer-events="none">${overpassByRow[r].join('')}</g>
              <g class="row-rooftops" data-row-roofs="${r}" pointer-events="none">${roofByRow[r].join('')}</g>
              <g class="row-trains-high" data-row-trains-high="${r}"></g>
            </g>
          `;
        }
        this.layers.depthBands.innerHTML = this._scopeDefs(bandsHtml);
        this.layers.depthBands.querySelectorAll('.svg-attraction-clickable').forEach((g) => {
          g.addEventListener('click', (e) => {
            e.stopPropagation();
            const item = (state.track.scenery || []).find((s) => s.id === g.dataset.sceneryId);
            if (item && this.onSceneryClick) this.onSceneryClick(item, e);
          });
        });
      }
    } else {
      if (this.layers.depthBands && this._layerSigs.depthBands !== '') {
        this._layerSigs.depthBands = '';
        this.layers.depthBands.innerHTML = '';
      }
      if (this._layerSigs.overpassDecks !== overpassSig) {
        this._layerSigs.overpassDecks = overpassSig;
        this.layers.overpassDecks.innerHTML = this._scopeDefs(this._renderOverpassUpperDecks(tiles, liftPerCm));
      }
      if (this._layerSigs.tunnelRoofs !== tunnelSig) {
        this._layerSigs.tunnelRoofs = tunnelSig;
        this.layers.tunnelRoofs.innerHTML = this._scopeDefs(this._renderTunnelAndMineRoofs(tiles, liftPerCm, themeSig, gridWidth, gridHeight));
      }
    }

    // 9. Foreground Interactive Hero Landmarks (WONDER BAY, Christmas Tree, or Framing Vignettes!)
    const landmarksSig = `${this.mode}|${themeSig}|${gridWidth}|${gridHeight}`;
    if (this._layerSigs.landmarks !== landmarksSig) {
      this._layerSigs.landmarks = landmarksSig;
      if (themeSig === 'ferris_mine') {
        this.layers.landmarks.innerHTML = this._scopeDefs(this._renderFerrisMineFrontLandmarks(state));
        this._bindLandmarkClicks(this.layers.landmarks);
      } else if (themeSig === 'christmas_living_room') {
        this.layers.landmarks.innerHTML = this._scopeDefs(this._renderChristmasLivingRoomFrontLandmarks(state));
        this._bindLandmarkClicks(this.layers.landmarks);
      } else if (themeSig === 'pirate_island' && this.mode === 'dashboard') {
        this.layers.landmarks.innerHTML = this._scopeDefs(this._renderPirateFrontLandmarks(state));
      } else if (themeSig === 'knight_castle' && this.mode === 'dashboard') {
        this.layers.landmarks.innerHTML = this._scopeDefs(this._renderKnightFrontLandmarks(state));
      } else if (themeSig === 'alpine_hills' && this.mode === 'dashboard') {
        this.layers.landmarks.innerHTML = this._scopeDefs(this._renderAlpineFrontLandmarks(state));
      } else {
        this.layers.landmarks.innerHTML = '';
      }
    }

    this.applyMapEffects(state.mapEffects || {});

    // 10. Editor Validation Markers
    if (this.mode === 'editor') {
      const validation = validateTrack(tiles);
      let ovHtml = '';
      for (const openPort of validation.unconnected) {
        ovHtml += `
          <g transform="translate(${openPort.worldX}, ${openPort.worldY})" pointer-events="none">
            <circle cx="0" cy="0" r="10" fill="#F2B705" stroke="#1B314C" stroke-width="2.5" class="highlight-pulse"/>
            <text x="0" y="4" text-anchor="middle" font-size="12" font-weight="900" fill="#1B314C">!</text>
          </g>
        `;
      }
      this.layers.overlays.innerHTML = ovHtml;
    } else {
      this.layers.overlays.innerHTML = '';
    }

    // Immediately sync animated bridge & crossing DOM poses to current animation progress (no jump on re-render!)
    this._applyBridgeAnimationsToDOM(state, 0);
    this._applyCrossingAnimationsToDOM(state, 0);
  }

  _bindLandmarkClicks(container) {
    if (this.mode !== 'dashboard' || !container) return;
    container.querySelectorAll('[data-map-action]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.onMapActionClick) {
          this.onMapActionClick(el.dataset.mapAction, e);
        }
      });
    });
  }

  /**
   * Renders C1-flush upper decks for ALL overpasses (both horizontal rot=0 and vertical rot=90!)
   */
  _renderOverpassUpperDecks(tiles, liftPerCm) {
    let html = '';
    for (const tile of tiles) {
      if (tile.type !== 'overpass') continue;
      const [upA, upB] = getTileSegmentPortPairs(tile, true)[0];
      const geom = sampleSegmentGeometry(tiles, tile, upA, upB, liftPerCm, 12, 0.75);
      const pal = getWoodPaletteForElevation(geom.eMid);
      const dCenter = buildPolylinePath(geom.center);
      const dCenterRaw = buildPolylinePath(geom.centerRaw);
      const dLeftG = buildPolylinePath(geom.leftG);
      const dRightG = buildPolylinePath(geom.rightG);
      const dRL = buildPolylinePath(geom.leftRail);
      const dRR = buildPolylinePath(geom.rightRail);

      const isVertUpper = Math.abs(Math.sin((geom.samples[6].angleDeg * Math.PI) / 180)) > 0.5;
      const tx = tile.x * TILE_SIZE;
      const ty = tile.y * TILE_SIZE;
      const midSample = geom.samples[6];
      const lowElev = Number(tile.lowerElevationCm) || 0;
      const lowY = ty + 50 - lowElev * liftPerCm;

      // Cast shadow falling onto lower mine/underpass track below
      const shadowHtml = isVertUpper
        ? `<rect x="${tx + 26}" y="${(lowY - 26).toFixed(1)}" width="48" height="52" rx="8" fill="#0B1624" opacity="0.44" filter="url(#soft-blur-bb)"/>`
        : `<rect x="${tx + 10}" y="${(lowY - 24).toFixed(1)}" width="80" height="48" rx="8" fill="#0B1624" opacity="0.44" filter="url(#soft-blur-bb)"/>`;

      // Sturdy timber trestle abutments flanking the lower track cleanly
      let piersHtml = '';
      if (liftPerCm > 0) {
        if (isVertUpper) {
          // Upper is N<->S, lower is W<->E -> place paired wooden trestle bents on North (y~14) & South (y~86) flanks!
          for (const bi of [1, 11]) {
            const s = geom.samples[bi];
            const legH = Math.max(12, Math.round((s.e - lowElev) * liftPerCm + 12));
            for (const side of [-1, 1]) {
              const lx = s.x + side * 19;
              piersHtml += `
                <rect x="${(lx - 4.2).toFixed(1)}" y="${(s.y + 2).toFixed(1)}" width="8.4" height="${legH}" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="1.5"/>
                <rect x="${(lx - 4.2).toFixed(1)}" y="${(s.y + 2).toFixed(1)}" width="2.8" height="${legH}" fill="#C48B56" opacity="0.65"/>
              `;
            }
          }
        } else {
          // Upper is W<->E, lower is N<->S -> place flanking piers on West & East
          const legH = Math.max(12, Math.round((midSample.e - lowElev) * liftPerCm + 18));
          const topY = midSample.y + 17;
          piersHtml += `
            <rect x="${tx + 7}" y="${topY.toFixed(1)}" width="12" height="${legH}" rx="2.5" fill="#7D4E32" stroke="#1B314C" stroke-width="1.7"/>
            <rect x="${tx + 81}" y="${topY.toFixed(1)}" width="12" height="${legH}" rx="2.5" fill="#7D4E32" stroke="#1B314C" stroke-width="1.7"/>
            <rect x="${tx}" y="${(topY - 1).toFixed(1)}" width="100" height="8.5" fill="#8C5633" stroke="#1B314C" stroke-width="1.5"/>
          `;
        }
      }

      html += `
        <g class="overpass-upper-deck">
          ${shadowHtml}
          ${piersHtml}
          <path d="${dCenter}" fill="none" stroke="#23170D" stroke-width="41.5" stroke-linecap="butt" opacity="0.32"/>
          <path d="${dCenter}" fill="none" stroke="${pal.woodEdge}" stroke-width="39" stroke-linecap="butt"/>
          <path d="${dCenter}" fill="none" stroke="${pal.woodBody}" stroke-width="34.5" stroke-linecap="butt"/>
          <path d="${dCenter}" fill="none" stroke="${pal.woodCrown}" stroke-width="24.5" stroke-linecap="butt" opacity="0.48"/>
          <path d="${dCenterRaw}" fill="none" stroke="${pal.grainTick}" stroke-width="31" stroke-dasharray="3.2 8.8" opacity="0.30"/>
          <path d="${dLeftG}" fill="none" stroke="${pal.grooveOuter}" stroke-width="6.2" stroke-linecap="butt"/>
          <path d="${dLeftG}" fill="none" stroke="${pal.grooveDeep}" stroke-width="3.8" stroke-linecap="butt" opacity="0.88"/>
          <path d="${dLeftG}" fill="none" stroke="${pal.railGleam}" stroke-width="1.35" stroke-linecap="butt" opacity="${pal.railSheenOp}"/>
          <path d="${dRightG}" fill="none" stroke="${pal.grooveOuter}" stroke-width="6.2" stroke-linecap="butt"/>
          <path d="${dRightG}" fill="none" stroke="${pal.grooveDeep}" stroke-width="3.8" stroke-linecap="butt" opacity="0.88"/>
          <path d="${dRightG}" fill="none" stroke="${pal.railGleam}" stroke-width="1.35" stroke-linecap="butt" opacity="${pal.railSheenOp}"/>
          <!-- Timber Truss Guardrails & Golden Caps -->
          <path d="${dRL}" fill="none" stroke="#1B314C" stroke-width="6.8" stroke-linecap="round"/>
          <path d="${dRL}" fill="none" stroke="#B87A44" stroke-width="3.8" stroke-linecap="round"/>
          <path d="${dRR}" fill="none" stroke="#1B314C" stroke-width="6.8" stroke-linecap="round"/>
          <path d="${dRR}" fill="none" stroke="#B87A44" stroke-width="3.8" stroke-linecap="round"/>
          ${[2, 6, 10]
            .map((pi) => {
              const pl = geom.leftRail[pi];
              const pr = geom.rightRail[pi];
              return `
                <circle cx="${pl.x.toFixed(1)}" cy="${pl.y.toFixed(1)}" r="3.4" fill="#F2B705" stroke="#1B314C" stroke-width="1.4"/>
                <circle cx="${pr.x.toFixed(1)}" cy="${pr.y.toFixed(1)}" r="3.4" fill="#F2B705" stroke="#1B314C" stroke-width="1.4"/>
              `;
            })
            .join('')}
        </g>
      `;
    }
    return html;
  }

  /**
   * Renders mountain tunnel roofs and, for `ferris_mine`, the architectural camera-inside
   * cut-away rock overhang, timber ceiling beams, dangling lanterns, and cliffside mine portals
   * framing the whole Mountain Rock Island dark cavern (keeping the train 100% visible inside!).
   */
  /**
   * Renders a single tile's overhead 3D roof/archway for row-banded Z-ordering:
   *  - `tunnel`: Huge sculpted 3D Alpine Mountain Peak with twin stone Tunnelportals
   *  - `pirate_cave`: Massive 3D Carved Skull-Jaw & Basalt Cliff Grotto Roof
   *  - `burgtor`: Playmobil Sandstone Overhead Castle Gatehouse Arch
   *  - `castle_wall_track`: Foreground Crenellated Sandstone Parapet
   */
  _renderSingleTileRoof3D(tile, liftPerCm = 0) {
    if (!tile) return '';
    const tx = tile.x * TILE_SIZE;
    const elev = Number(tile.elevationCm) || 0;
    const liftY = elev * liftPerCm;
    const ty = tile.y * TILE_SIZE - liftY;
    const rot = tile.rotation || 0;

    if (tile.type === 'tunnel' && tile.state?.style === 'castle_bastion') {
      return `
        <g transform="translate(${tx}, ${ty.toFixed(1)})" pointer-events="none">
          <ellipse cx="50" cy="90" rx="60" ry="12" fill="#0D1F33" opacity="0.30"/>
          <!-- Wide Beveled Gray-Brick Fortress Curtain Wall Wings with Crenellations -->
          <rect x="-8" y="8" width="116" height="76" rx="2" fill="#7C8A9B" stroke="#1B314C" stroke-width="2.4"/>
          <path d="M-8,28 L108,28 M-8,48 L108,48 M-8,68 L108,68 M18,8 L18,28 M82,8 L82,28" stroke="#475569" stroke-width="1.3" opacity="0.78"/>
          <rect x="-6" y="0" width="18" height="10" rx="1" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.6"/>
          <rect x="88" y="0" width="18" height="10" rx="1" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.6"/>
          <!-- Dark Arched Masonry Tunnel Portals Left & Right -->
          <path d="M-6,76 L-6,34 Q4,22 14,34 L14,76 Z" fill="#0F172A" stroke="#1B314C" stroke-width="1.8"/>
          <path d="M86,76 L86,34 Q96,22 106,34 L106,76 Z" fill="#0F172A" stroke="#1B314C" stroke-width="1.8"/>
          <!-- Central Towering Gray-Brick Bastion Tower -->
          <rect x="20" y="-14" width="60" height="98" rx="3" fill="#94A3B8" stroke="#1B314C" stroke-width="2.5"/>
          <rect x="52" y="-14" width="28" height="98" fill="#64748B" opacity="0.58"/>
          <path d="M20,12 L80,12 M20,38 L80,38 M20,64 L80,64" stroke="#475569" stroke-width="1.4" opacity="0.78"/>
          <!-- Overhanging Dark Oak Wehrgang Gallery -->
          <rect x="14" y="-22" width="72" height="12" rx="2" fill="#7D4E32" stroke="#1B314C" stroke-width="2"/>
          <path d="M28,-22 L28,-10 M44,-22 L44,-10 M60,-22 L60,-10 M74,-22 L74,-10" stroke="#451A03" stroke-width="1.4"/>
          <!-- Steep Terracotta-Red Shingled Roof with Dormer & Knight Pennant -->
          <polygon points="10,-20 50,-62 90,-20" fill="#D9483B" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
          <polygon points="50,-62 90,-20 50,-20" fill="#B8352A" opacity="0.45"/>
          <polygon points="39,-30 50,-46 61,-30" fill="#D9483B" stroke="#1B314C" stroke-width="1.6"/>
          <rect x="45" y="-38" width="10" height="9" rx="1.5" fill="#FDE047" stroke="#1B314C" stroke-width="1.2"/>
          <line x1="50" y1="-62" x2="50" y2="-78" stroke="#1B314C" stroke-width="2.4"/>
          <polygon points="50,-78 72,-70 50,-62" fill="#DC2626" stroke="#1B314C" stroke-width="1.3" class="pennant-wave"/>
          <!-- Heraldic Gold-Bordered Crimson Shield Keystone & Glowing Torches -->
          <path d="M40,26 L60,26 L60,44 Q50,53 40,44 Z" fill="#DC2626" stroke="#FACC15" stroke-width="2"/>
          <line x1="50" y1="29" x2="50" y2="48" stroke="#FACC15" stroke-width="1.8"/>
          <line x1="43" y1="36" x2="57" y2="36" stroke="#FACC15" stroke-width="1.8"/>
          <circle cx="8" cy="28" r="4" fill="#F97316" class="fireplace-flame"/>
          <circle cx="92" cy="28" r="4" fill="#F97316" class="fireplace-flame"/>
        </g>
      `;
    }

    if (tile.type === 'tunnel') {
      const isCanyon = tile.state?.style === 'canyon';
      const rockMain = isCanyon ? '#B45309' : '#64748B';
      const rockDeep = isCanyon ? '#7C2D12' : '#334155';
      const rockHi = isCanyon ? '#F59E0B' : '#94A3B8';
      const cap = isCanyon ? '#FDE68A' : '#FFFFFF';
      return `
        <g transform="translate(${tx}, ${ty.toFixed(1)})" pointer-events="none">
          <!-- Shadow around mountain flanks -->
          <ellipse cx="50" cy="84" rx="56" ry="12" fill="#0D1F33" opacity="0.28"/>
          <!-- Twin Arched Stone-Masonry Tunnelportal Wings -->
          <path d="M-2,24 L16,24 L16,78 L-2,78 Z" fill="#475569" stroke="#1B314C" stroke-width="2"/>
          <path d="M84,24 L102,24 L102,78 L84,78 Z" fill="#475569" stroke="#1B314C" stroke-width="2"/>
          <!-- Huge Sculpted 3D Mountain Massif rising high above the rails (to y = -38!) -->
          <path d="M-18,78 L-2,14 Q14,-22 26,-18 L48,78 Z" fill="${rockDeep}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M52,78 L72,-20 Q88,-16 102,16 L118,78 Z" fill="${rockDeep}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M4,80 L18,4 Q36,-32 50,-38 Q66,-32 82,4 L96,80 Q50,90 4,80 Z" fill="${rockMain}" stroke="#1B314C" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M50,-38 Q66,-32 82,4 L96,80 L50,80 L46,16 Z" fill="${rockDeep}" opacity="0.62"/>
          <path d="M50,-38 Q36,-32 18,4 L12,44 L38,48 L46,16 Z" fill="${rockHi}" opacity="0.45"/>
          <!-- Sculpted Snow Cap / Mesa Rim -->
          <path d="M50,-38 Q62,-22 72,-4 L58,-12 L50,6 L40,-10 L28,-2 Q38,-22 50,-38 Z" fill="${cap}" stroke="#1B314C" stroke-width="1.6" stroke-linejoin="round"/>
          <!-- Clinging Alpine Pines & Portal Keystones -->
          <g fill="#1F5E3F" stroke="#1B314C" stroke-width="1.1">
            <polygon points="10,48 2,66 18,66"/>
            <polygon points="88,50 80,68 96,68"/>
            <polygon points="24,18 17,34 31,34"/>
            <polygon points="78,20 71,36 85,36"/>
          </g>
          <!-- Glowing Warm Tunnel Portal Archways -->
          <rect x="2" y="34" width="10" height="32" rx="4" fill="#0F172A" opacity="0.88"/>
          <rect x="88" y="34" width="10" height="32" rx="4" fill="#0F172A" opacity="0.88"/>
          <circle cx="7" cy="30" r="3" fill="#FDE047" class="mine-lantern-glow"/>
          <circle cx="93" cy="30" r="3" fill="#FDE047" class="mine-lantern-glow"/>
        </g>
      `;
    }

    if (tile.type === 'pirate_cave') {
      const isVert = rot % 180 !== 0;
      const portals = isVert
        ? `
          <rect x="28" y="-2" width="44" height="14" rx="5" fill="#0F172A" opacity="0.92"/>
          <rect x="28" y="88" width="44" height="14" rx="5" fill="#0F172A" opacity="0.92"/>
          <line x1="25" y1="6" x2="75" y2="6" stroke="#A39B43" stroke-width="5.5" stroke-linecap="round"/>
          <line x1="25" y1="94" x2="75" y2="94" stroke="#A39B43" stroke-width="5.5" stroke-linecap="round"/>
          <circle cx="24" cy="8" r="3.8" fill="#FDE047" class="fireplace-flame"/>
          <circle cx="76" cy="92" r="3.8" fill="#FDE047" class="fireplace-flame"/>
        `
        : `
          <rect x="-2" y="28" width="14" height="44" rx="5" fill="#0F172A" opacity="0.92"/>
          <rect x="88" y="28" width="14" height="44" rx="5" fill="#0F172A" opacity="0.92"/>
          <line x1="6" y1="24" x2="6" y2="76" stroke="#A39B43" stroke-width="5.5" stroke-linecap="round"/>
          <line x1="94" y1="24" x2="94" y2="76" stroke="#A39B43" stroke-width="5.5" stroke-linecap="round"/>
          <circle cx="8" cy="24" r="3.8" fill="#FDE047" class="fireplace-flame"/>
          <circle cx="92" cy="76" r="3.8" fill="#FDE047" class="fireplace-flame"/>
        `;
      return `
        <g transform="translate(${tx}, ${ty.toFixed(1)})" pointer-events="none">
          <ellipse cx="50" cy="92" rx="60" ry="12" fill="#0D1F33" opacity="0.30"/>
          <!-- Towering Sculpted Pale-Limestone Karst Hill & Grotto Roof (rises to y = -52!) -->
          <path d="M-8,86 L0,18 Q12,-38 36,-46 Q52,-52 72,-42 Q90,-32 100,18 L108,86 Q50,104 -8,86 Z"
                fill="#334155" stroke="#1B314C" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M-2,84 L8,14 Q20,-34 42,-42 L48,88 Z" fill="#94A3B8" opacity="0.72"/>
          <path d="M52,-42 Q76,-34 92,16 L102,84 L50,88 Z" fill="#475569" opacity="0.82"/>
          <g stroke="#1E293B" stroke-width="1.6" opacity="0.52">
            <line x1="22" y1="-24" x2="20" y2="72"/>
            <line x1="66" y1="-22" x2="68" y2="74"/>
            <line x1="82" y1="-4" x2="86" y2="72"/>
          </g>
          <!-- Overhanging Emerald Jungle Canopy & Hanging Vines -->
          <path d="M-2,-6 Q16,-48 48,-46 Q80,-48 98,-8 Q78,2 50,-4 Q22,2 -2,-6 Z" fill="#2D8A4E" stroke="#1B314C" stroke-width="2"/>
          <path d="M12,-14 Q32,-42 64,-34 Q78,-22 58,-12 Q32,-8 12,-14 Z" fill="#52C06B" opacity="0.72"/>
          <path d="M18,-2 Q20,20 16,38 M78,0 Q74,22 80,40" fill="none" stroke="#22C55E" stroke-width="2.6" stroke-linecap="round"/>
          <!-- Two Upright Swaying Coconut Palms Perched on the Karst Crest -->
          <g>
            <path d="M26,-36 Q20,-54 14,-66" fill="none" stroke="#7D4E32" stroke-width="4" stroke-linecap="round"/>
            <path d="M14,-66 Q-2,-70 -8,-56 M14,-66 Q8,-80 22,-78 M14,-66 Q28,-74 32,-60" fill="none" stroke="#2FB36D" stroke-width="4" stroke-linecap="round"/>
            <path d="M74,-34 Q82,-52 86,-64" fill="none" stroke="#7D4E32" stroke-width="3.8" stroke-linecap="round"/>
            <path d="M86,-64 Q70,-70 66,-56 M86,-64 Q90,-78 102,-74 M86,-64 Q102,-66 106,-52" fill="none" stroke="#2FB36D" stroke-width="3.8" stroke-linecap="round"/>
          </g>
          ${portals}
          <!-- Carved Skull Keystone Emblem -->
          <circle cx="50" cy="48" r="14" fill="#0F172A" stroke="#FACC15" stroke-width="2"/>
          <circle cx="50" cy="46" r="8" fill="#E2E8F0"/>
          <rect x="46" y="52" width="8" height="4" rx="1" fill="#E2E8F0"/>
          <circle cx="47" cy="45.5" r="2" fill="#0F172A"/>
          <circle cx="53" cy="45.5" r="2" fill="#0F172A"/>
        </g>
      `;
    }

    if (tile.type === 'burgtor') {
      return `
        <g transform="translate(${tx}, ${ty.toFixed(1)}) rotate(${rot}, 50, 50)" pointer-events="none">
          <!-- Gray-Brick Overhead Gatehouse Bridge & Terracotta Red Arch Roof spanning over passing trains! -->
          <rect x="33" y="22" width="34" height="56" rx="2" fill="#94A3B8" stroke="#1B314C" stroke-width="2"/>
          <rect x="52" y="22" width="15" height="56" fill="#64748B" opacity="0.58"/>
          <path d="M33,36 L67,36 M33,50 L67,50 M33,64 L67,64 M46,22 L46,36 M58,50 L58,64" stroke="#475569" stroke-width="1.3" opacity="0.78"/>
          <polygon points="36,24 50,14 64,24 64,76 50,86 36,76" fill="#D9483B" stroke="#1B314C" stroke-width="1.9" stroke-linejoin="round"/>
          <rect x="43" y="42" width="14" height="16" rx="2" fill="#DC2626" stroke="#FACC15" stroke-width="1.8"/>
          <line x1="50" y1="44" x2="50" y2="56" stroke="#FACC15" stroke-width="1.6"/>
          <line x1="45" y1="50" x2="55" y2="50" stroke="#FACC15" stroke-width="1.6"/>
        </g>
      `;
    }

    if (tile.type === 'castle_wall_track') {
      const isVert = rot % 180 !== 0;
      if (isVert) {
        return `
          <g transform="translate(${tx}, ${ty.toFixed(1)})" pointer-events="none">
            <rect x="15" y="-2" width="11" height="104" fill="#94A3B8" stroke="#1B314C" stroke-width="1.8"/>
            <path d="M15,24 L26,24 M15,50 L26,50 M15,74 L26,74" stroke="#475569" stroke-width="1.1"/>
            <rect x="12" y="4" width="16" height="18" rx="1" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.5"/>
            <rect x="12" y="40" width="16" height="20" rx="1" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.5"/>
            <rect x="12" y="76" width="16" height="18" rx="1" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.5"/>
            <path d="M16,46 L24,46 L24,52 Q20,56 16,52 Z" fill="#DC2626" stroke="#FACC15" stroke-width="1.1"/>
            <circle cx="20.5" cy="30" r="4" fill="#F97316" class="fireplace-flame"/>
            <circle cx="20.5" cy="68" r="4" fill="#F97316" class="fireplace-flame"/>
          </g>
        `;
      }
      return `
        <g transform="translate(${tx}, ${ty.toFixed(1)})" pointer-events="none">
          <rect x="-2" y="69" width="104" height="14" fill="#94A3B8" stroke="#1B314C" stroke-width="1.8"/>
          <path d="M-2,76 L102,76 M24,69 L24,76 M52,76 L52,83 M76,69 L76,76" stroke="#475569" stroke-width="1.15" opacity="0.82"/>
          <rect x="5" y="64" width="18" height="12" rx="1" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.5"/>
          <rect x="41" y="64" width="18" height="12" rx="1" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.5"/>
          <rect x="77" y="64" width="18" height="12" rx="1" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.5"/>
          <path d="M46,66 L54,66 L54,72 Q50,75 46,72 Z" fill="#DC2626" stroke="#FACC15" stroke-width="1.1"/>
          <circle cx="31" cy="72" r="4" fill="#F97316" class="fireplace-flame"/>
          <circle cx="69" cy="72" r="4" fill="#F97316" class="fireplace-flame"/>
        </g>
      `;
    }

    return '';
  }

  _renderTunnelAndMineRoofs(tiles, liftPerCm, theme = 'ferris_mine', gridW = 10, gridH = 7) {
    let html = '';

    // 1. Unified Full-Island Camera Cross-Section Overhang for Mountain Rock Island!
    if (theme === 'ferris_mine') {
      const sx = ((gridW * TILE_SIZE) / 1000).toFixed(4);
      const sy = ((gridH * TILE_SIZE) / 700).toFixed(4);
      html += `
        <g class="mountain-mine-cutaway-roof" transform="scale(${sx}, ${sy})" pointer-events="none">
          <!-- Soft Subterranean Ceiling Overhang Shadow (gives unmistakable 3D depth inside the sliced mountain!) -->
          <path d="M 604,284 C 682,272 825,274 892,298 L 892,334 C 825,314 682,312 604,322 Z"
                fill="url(#mine-shade)"/>

          <!-- Sliced Architectural Cut-Away Upper Rock Rim Crest (top roof overhang above the dark mine) -->
          <path d="M 588,284 C 655,264 785,262 868,282 C 902,290 924,316 926,356
                   L 908,354 C 904,322 886,304 856,296 C 780,278 662,280 604,298 Z"
                fill="#5C493E" stroke="#1B1615" stroke-width="2.4" stroke-linejoin="round"/>
          <path d="M 594,288 C 660,270 784,268 864,287" fill="none" stroke="#A6886E" stroke-width="2.2" opacity="0.55" stroke-linecap="round"/>

          <!-- Ceiling Timber Lagging Planks wedged beneath the Cut-Away Upper Rock Overhang -->
          <g class="mine-ceiling-planks">
            <rect x="614" y="293" width="66" height="5.5" rx="1.2" fill="#7D4E32" stroke="#18100B" stroke-width="1.1"/>
            <line x1="616" y1="294.6" x2="678" y2="294.6" stroke="#B67C4D" stroke-width="0.9" opacity="0.65"/>
            <rect x="682" y="289" width="74" height="6" rx="1.2" fill="#8C5A3C" stroke="#18100B" stroke-width="1.1"/>
            <line x1="684" y1="290.6" x2="754" y2="290.6" stroke="#C58E5B" stroke-width="0.9" opacity="0.7"/>
            <rect x="758" y="290" width="70" height="6" rx="1.2" fill="#784B2E" stroke="#18100B" stroke-width="1.1"/>
            <line x1="760" y1="291.6" x2="826" y2="291.6" stroke="#B67C4D" stroke-width="0.9" opacity="0.65"/>
            <rect x="830" y="294" width="58" height="5.5" rx="1.2" fill="#683F25" stroke="#18100B" stroke-width="1.1" transform="rotate(9 859 297)"/>
            <line x1="832" y1="295.6" x2="886" y2="295.6" stroke="#A66D40" stroke-width="0.85" opacity="0.6" transform="rotate(9 859 297)"/>
            <!-- Second deeper stepped ceiling plank course for dramatic 3D overhang depth -->
            <rect x="692" y="296" width="136" height="5" rx="1" fill="#54331E" stroke="#140D09" stroke-width="1"/>
            <line x1="726" y1="296" x2="726" y2="301" stroke="#140D09" stroke-width="1"/>
            <line x1="764" y1="296" x2="764" y2="301" stroke="#140D09" stroke-width="1"/>
            <line x1="802" y1="296" x2="802" y2="301" stroke="#140D09" stroke-width="1"/>
          </g>

          <!-- Heavy Timber Mine Ceiling Beams, Overhead Cross-Timbers & Dangling Warm Lanterns -->
          <g>
            <!-- Main Gallery Ceiling Cap-Beam & Cross-Joist Ends over t_7_3 -->
            <rect x="696" y="302" width="136" height="6.5" rx="2" fill="#6D4428" stroke="#1B120C" stroke-width="1.3"/>
            <line x1="698" y1="304" x2="830" y2="304" stroke="#B87E4F" stroke-width="1.1" opacity="0.65"/>
            <!-- Short overhead cross-beam stubs & knee-braces jutting from ceiling -->
            <g fill="#5D3A22" stroke="#1B120C" stroke-width="1.1">
              <rect x="706" y="302" width="7" height="19" rx="1.5"/>
              <path d="M 713,315 L 722,308 L 722,312 L 713,320 Z" fill="#4A2D19"/>
              <rect x="758" y="302" width="7" height="19" rx="1.5"/>
              <path d="M 765,315 L 774,308 L 774,312 L 765,320 Z" fill="#4A2D19"/>
              <rect x="814" y="302" width="7" height="19" rx="1.5"/>
              <path d="M 814,315 L 805,308 L 805,312 L 814,320 Z" fill="#4A2D19"/>
            </g>
            <!-- Iron bracket bolts on main gallery beam -->
            <g fill="#94A3B8" opacity="0.85">
              <circle cx="709.5" cy="305.2" r="1.2"/>
              <circle cx="761.5" cy="305.2" r="1.2"/>
              <circle cx="817.5" cy="305.2" r="1.2"/>
            </g>

            <line x1="726" y1="308" x2="726" y2="318" stroke="#1E293B" stroke-width="1.3"/>
            <circle cx="726" cy="321" r="18" fill="url(#mine-glow)" class="mine-lantern-glow"/>
            <circle cx="726" cy="321" r="3.2" fill="#FDE047" stroke="#2A170A" stroke-width="1.1" class="mine-lantern-glow"/>
            <line x1="794" y1="308" x2="794" y2="318" stroke="#1E293B" stroke-width="1.3"/>
            <circle cx="794" cy="321" r="18" fill="url(#mine-glow)" class="mine-lantern-glow-alt"/>
            <circle cx="794" cy="321" r="3.2" fill="#FDE047" stroke="#2A170A" stroke-width="1.1" class="mine-lantern-glow-alt"/>

            <!-- Angled Corner Timber Cap-Beam & Lantern over Northeast Crystal Chamber t_8_3 -->
            <g transform="translate(868, 314) rotate(24)">
              <rect x="-24" y="-3" width="52" height="6" rx="1.5" fill="#6B4326" stroke="#18100B" stroke-width="1.2"/>
              <line x1="-22" y1="-1.2" x2="26" y2="-1.2" stroke="#B67C4D" stroke-width="0.9" opacity="0.6"/>
            </g>
            <line x1="874" y1="316" x2="874" y2="328" stroke="#1E293B" stroke-width="1.3"/>
            <circle cx="874" cy="331" r="17" fill="url(#mine-glow)" class="mine-lantern-glow"/>
            <circle cx="874" cy="331" r="3.1" fill="#FDE047" stroke="#2A170A" stroke-width="1.1" class="mine-lantern-glow"/>

            <!-- Slim Overhead Timber Cross-Beams spanning Deep East Shaft t_8_4 (train visibly glides UNDER them!) -->
            <g class="mine-east-shaft-crossbeams">
              <!-- Upper East Shaft Cross-Timber (y=414) -->
              <rect x="816" y="416" width="84" height="5.5" rx="1.2" fill="#09070A" opacity="0.45"/>
              <rect x="814" y="410" width="86" height="6.5" rx="1.5" fill="#6F4628" stroke="#18100B" stroke-width="1.3"/>
              <line x1="816" y1="412" x2="898" y2="412" stroke="#BC8454" stroke-width="1" opacity="0.65"/>
              <rect x="814" y="408" width="6" height="10" rx="1" fill="#3B2516" stroke="#140D09" stroke-width="1"/>
              <rect x="894" y="408" width="6" height="10" rx="1" fill="#3B2516" stroke="#140D09" stroke-width="1"/>
              <!-- Lower East Shaft Cross-Timber (y=486) -->
              <rect x="816" y="492" width="84" height="5.5" rx="1.2" fill="#09070A" opacity="0.45"/>
              <rect x="814" y="486" width="86" height="6.5" rx="1.5" fill="#653E22" stroke="#18100B" stroke-width="1.3"/>
              <line x1="816" y1="488" x2="898" y2="488" stroke="#B07748" stroke-width="1" opacity="0.6"/>
              <rect x="814" y="484" width="6" height="10" rx="1" fill="#3B2516" stroke="#140D09" stroke-width="1"/>
              <rect x="894" y="484" width="6" height="10" rx="1" fill="#3B2516" stroke="#140D09" stroke-width="1"/>
            </g>

            <!-- Timber Support Struts & Lantern along Deep East Shaft t_8_4 -->
            <rect x="886" y="422" width="8" height="32" rx="2" fill="#6B4423" stroke="#1B120C" stroke-width="1.3"/>
            <line x1="888" y1="424" x2="888" y2="452" stroke="#B27A4B" stroke-width="1" opacity="0.55"/>
            <circle cx="884" cy="438" r="17" fill="url(#mine-glow)" class="mine-lantern-glow-alt"/>
            <circle cx="884" cy="438" r="3.1" fill="#FDE047" stroke="#2A170A" stroke-width="1.1" class="mine-lantern-glow-alt"/>

            <!-- Slim Overhead Shoring Cross-Beams over Southern Descent Ramp t_7_5 (train ducks under into the deep!) -->
            <g class="mine-south-ramp-crossbeams">
              <rect x="747" y="527" width="6.5" height="58" rx="1.4" fill="#09070A" opacity="0.38"/>
              <rect x="744" y="525" width="6.5" height="58" rx="1.4" fill="#6D4428" stroke="#18100B" stroke-width="1.2"/>
              <line x1="746" y1="527" x2="746" y2="581" stroke="#BC8454" stroke-width="0.95" opacity="0.65"/>
              <rect x="742" y="523" width="10.5" height="5" rx="1" fill="#472B18" stroke="#140D09" stroke-width="1"/>
              <rect x="742" y="579" width="10.5" height="5" rx="1" fill="#472B18" stroke="#140D09" stroke-width="1"/>

              <rect x="803" y="529" width="6.5" height="58" rx="1.4" fill="#09070A" opacity="0.38"/>
              <rect x="800" y="527" width="6.5" height="58" rx="1.4" fill="#5F3A21" stroke="#18100B" stroke-width="1.2"/>
              <line x1="802" y1="529" x2="802" y2="583" stroke="#AD7546" stroke-width="0.95" opacity="0.6"/>
              <rect x="798" y="525" width="10.5" height="5" rx="1" fill="#422716" stroke="#140D09" stroke-width="1"/>
              <rect x="798" y="581" width="10.5" height="5" rx="1" fill="#422716" stroke="#140D09" stroke-width="1"/>
            </g>

            <!-- Lantern along Southern Deep Mine Entry t_7_5 / t_8_5 -->
            <circle cx="776" cy="534" r="16" fill="url(#mine-glow)" class="mine-lantern-glow"/>
            <circle cx="776" cy="534" r="3.0" fill="#FDE047" stroke="#2A170A" stroke-width="1.1" class="mine-lantern-glow"/>
            <circle cx="868" cy="552" r="16" fill="url(#mine-glow)" class="mine-lantern-glow-alt"/>
            <circle cx="868" cy="552" r="3.0" fill="#FDE047" stroke="#2A170A" stroke-width="1.1" class="mine-lantern-glow-alt"/>
          </g>

          <!-- Foreground Sliced Timber Retaining Planks framing the Bottom-Right Cut-Away Rim -->
          <g class="mine-foreground-rim-planks">
            <rect x="720" y="582" width="52" height="5.5" rx="1.2" fill="#6F4628" stroke="#140D09" stroke-width="1.1" transform="rotate(6 746 585)"/>
            <rect x="774" y="586" width="58" height="5.5" rx="1.2" fill="#7D4E32" stroke="#140D09" stroke-width="1.1" transform="rotate(-1 803 589)"/>
            <rect x="834" y="582" width="52" height="5.5" rx="1.2" fill="#633D22" stroke="#140D09" stroke-width="1.1" transform="rotate(-12 860 585)"/>
            <rect x="903" y="368" width="6" height="44" rx="1.2" fill="#6D4428" stroke="#140D09" stroke-width="1.1"/>
            <rect x="904" y="438" width="6" height="46" rx="1.2" fill="#5D3A22" stroke="#140D09" stroke-width="1.1"/>
            <rect x="900" y="502" width="6" height="42" rx="1.2" fill="#52321C" stroke="#140D09" stroke-width="1.1" transform="rotate(6 903 523)"/>
          </g>

          <!-- Carved Western Cliffside Mine Tunnel Portal (where train exits Mountain Island onto sea-strait causeway t_5_3!) -->
          <g transform="translate(592, 358)">
            <path d="M -6,-34 L 14,-34 L 14,34 L -6,34 Z" fill="#3B312E" stroke="#1B1615" stroke-width="2" stroke-linejoin="round"/>
            <rect x="-8" y="-26" width="8" height="52" rx="2" fill="#7D4E32" stroke="#1B120C" stroke-width="1.8"/>
            <rect x="-8" y="-26" width="3" height="52" fill="#C48B56" opacity="0.65"/>
            <rect x="-10" y="-30" width="16" height="8" rx="2" fill="#8C5A3C" stroke="#1B120C" stroke-width="1.6"/>
            <circle cx="-4" cy="-21" r="12" fill="url(#mine-glow)" class="mine-lantern-glow"/>
            <circle cx="-4" cy="-21" r="2.8" fill="#FDE047" stroke="#2A170A" stroke-width="1"/>
          </g>

          <!-- Carved Southern Mine Entry Portal Frame (where t_7_5 plunges downward into the dark cavern!) -->
          <g transform="translate(706, 554)">
            <rect x="-4" y="-26" width="8" height="52" rx="2" fill="#7D4E32" stroke="#1B120C" stroke-width="1.8"/>
            <rect x="-4" y="-26" width="2.8" height="52" fill="#C48B56" opacity="0.65"/>
            <rect x="-6" y="-30" width="14" height="7" rx="2" fill="#8C5A3C" stroke="#1B120C" stroke-width="1.5"/>
            <circle cx="1" cy="-20" r="11" fill="url(#mine-glow)" class="mine-lantern-glow-alt"/>
            <circle cx="1" cy="-20" r="2.6" fill="#FDE047" stroke="#2A170A" stroke-width="1"/>
          </g>

          <!-- Crisp Foreground Sliced Cut-Away Cliff Rim along Bottom-Right Base (frames the open diorama interior!) -->
          <path d="M 702,592 C 765,606 858,604 898,582 C 924,562 932,485 926,356
                   L 910,356 C 914,476 906,548 886,568 C 850,588 766,590 706,578 Z"
                fill="#443835" stroke="#1B1615" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M 712,586 C 772,598 854,594 890,575" fill="none" stroke="#786358" stroke-width="2" opacity="0.55" stroke-linecap="round"/>
        </g>
      `;
    }

    const isUnderAt = (x, y) => tiles.some((t) => t.x === x && t.y === y && isUndergroundTile(t));

    for (const tile of tiles) {
      if (tile.type !== 'tunnel' && !isUndergroundTile(tile)) continue;
      if (tile.type === 'overpass') continue;
      // On ferris_mine, all underground tiles inside Mountain Rock Island use the unified open full-island cutaway above!
      if (theme === 'ferris_mine' && isUndergroundTile(tile)) continue;

      const tx = tile.x * TILE_SIZE;
      const elev = Number(tile.elevationCm) || 0;
      const liftY = elev * liftPerCm;
      const ty = tile.y * TILE_SIZE - liftY;
      const rot = tile.rotation || 0;
      const isVert = rot % 180 !== 0;

      if (isUndergroundTile(tile)) {
        const backOpen = isVert ? isUnderAt(tile.x, tile.y - 1) : isUnderAt(tile.x - 1, tile.y);
        const fwdOpen = isVert ? isUnderAt(tile.x, tile.y + 1) : isUnderAt(tile.x + 1, tile.y);
        const xL = backOpen ? 0 : 12;
        const xR = fwdOpen ? 100 : 88;
        const win = `M ${xL},24 L ${xR},24 L ${xR},76 L ${xL},76 Z`;
        html += `
          <g transform="translate(${tx}, ${ty.toFixed(1)})">
            <g transform="${isVert ? 'matrix(0,1,1,0,0,0)' : ''}">
              <path d="M -1,-2 L 101,-2 L 101,102 L -1,102 Z ${win}" fill="url(#mine-top)" fill-rule="evenodd"/>
              <path d="${win}" fill="url(#mine-shade)"/>
              <path d="${win}" fill="none" stroke="#1A100A" stroke-width="3"/>
            </g>
          </g>
        `;
        continue;
      }

      // Classic Above-Ground Mountain Tunnel
      const isCanyon = tile.state?.style === 'canyon';
      html += `
        <g transform="translate(${tx}, ${ty.toFixed(1)})">
          <ellipse cx="50" cy="82" rx="42" ry="12" fill="#0D1F33" opacity="0.25"/>
          <polygon points="10,76 30,20 48,76" fill="${isCanyon ? '#B45309' : '#475569'}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <polygon points="52,76 72,22 90,76" fill="${isCanyon ? '#9A3412' : '#334155'}" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <polygon points="16,78 50,6 84,78" fill="${isCanyon ? '#D97706' : '#64748B'}" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
          <polygon points="50,6 61,28 52,23 45,29 39,24" fill="${isCanyon ? '#FDE68A' : '#FFFFFF'}" opacity="0.88"/>
        </g>
      `;
    }
    return html;
  }

  _renderTrackGradeIndicators(tiles, liftPerCm = 0) {
    let out = '';
    for (const tile of tiles) {
      if (tile.type === 'bridge' || tile.type === 'overpass' || tile.type === 'tunnel' || isUndergroundTile(tile) || TILE_CATALOG[tile.type]?.isStub) {
        continue;
      }
      const segPairs = getTileSegmentPortPairs(tile, false);
      for (const [pA, pB] of segPairs) {
        if (pB === null) continue;
        const eA = getSharedPortElevation(tiles, tile, pA);
        const eB = getSharedPortElevation(tiles, tile, pB);
        const diff = eB - eA;
        if (Math.abs(diff) < 0.9) continue;

        const isSteep = Math.abs(diff) >= 1.6;
        for (const u of [0.28, 0.72]) {
          const pt = evaluateLiftedTilePoint(tiles, tile, pA, pB, u, liftPerCm);
          const angle = diff > 0 ? pt.angleDeg25D : pt.angleDeg25D + 180;
          const chevPath = isSteep
            ? 'M -4.5,-3.8 L 0,0 L -4.5,3.8 M -0.5,-3.8 L 4,0 L -0.5,3.8'
            : 'M -2.5,-3.8 L 2.8,0 L -2.5,3.8';
          out += `
            <g transform="translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)}) rotate(${angle.toFixed(1)})" pointer-events="none" opacity="0.82">
              <path d="${chevPath}" fill="none" stroke="#1B314C" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" opacity="0.6"/>
              <path d="${chevPath}" fill="none" stroke="#FFE9A8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
            </g>
          `;
        }
      }
    }
    return out;
  }

  /**
   * Builds ONE clean, seam-free, 60fps-animatable 2.5D Bascule Klappbrücke for each contiguous bridge span!
   * - Flanking bridge towers stand at left & right abutments (NO post blocking the open lagoon channel!)
   * - Connects dead-flush to neighbor tracks at the exact shared elevation
   * - Leaves hinge smoothly UPWARD in 2.5D perspective (never sideways scissors!)
   */
  _renderSeamlessWoodenBridges(tiles, liftPerCm = 0, theme = 'ferris_mine') {
    const handledBridgeIds = new Set();
    const runsMeta = [];
    const bridges = tiles.filter((t) => t.type === 'bridge');
    if (bridges.length === 0) return { seamlessHtml: '', handledBridgeIds, runsMeta };

    // Group horizontal (0°/180°) and vertical (90°/270°) bridges; diagonal (45°/135°) fall through to standard 45° rendering
    const normMod180 = (r) => ((Math.round(r || 0) % 180) + 180) % 180;
    const horizBridges = bridges.filter((t) => normMod180(t.rotation) === 0);
    const vertBridges = bridges.filter((t) => normMod180(t.rotation) === 90);

    const byRow = new Map();
    for (const b of horizBridges) {
      if (!byRow.has(b.y)) byRow.set(b.y, []);
      byRow.get(b.y).push(b);
    }

    const runs = [];
    for (const rowList of byRow.values()) {
      rowList.sort((a, b) => a.x - b.x);
      let cur = [rowList[0]];
      for (let i = 1; i < rowList.length; i++) {
        if (rowList[i].x === rowList[i - 1].x + 1) {
          cur.push(rowList[i]);
        } else {
          runs.push({ tiles: cur, vertical: false });
          cur = [rowList[i]];
        }
      }
      runs.push({ tiles: cur, vertical: false });
    }
    for (const vb of vertBridges) {
      runs.push({ tiles: [vb], vertical: true });
    }

    let seamlessHtml = '';
    for (const runObj of runs) {
      const run = runObj.tiles;
      run.forEach((t) => handledBridgeIds.add(t.id));
      const runKey = run.map((t) => t.id).join('_');
      const isOpen = run.some((t) => Boolean(t.state?.open));
      const elevCm = Number(run[0].elevationCm) || 7;
      const liftY = elevCm * liftPerCm;
      const w = run.length * TILE_SIZE;
      const midX = w / 2;
      const hingeInset = Math.min(26, w * 0.16);
      const leafLen = midX - hingeInset;

      if (!this._bridgeAnim.has(runKey)) {
        this._bridgeAnim.set(runKey, { progress: isOpen ? 1 : 0 });
      }
      runsMeta.push({ runKey, isOpen, w, midX, hingeInset, leafLen, liftY });

      const x0 = run[0].x * TILE_SIZE;
      const y0 = run[0].y * TILE_SIZE - liftY;
      const rotWrap = runObj.vertical ? `rotate(90, 50, 50)` : '';
      const legH = Math.round(liftY + 26);
      const pal = getWoodPaletteForElevation(elevCm);

      // Helper for fixed abutment approach deck (covers neighbor end cap cleanly!)
      const fixedDeck = (xa, xb) => `
        <rect x="${xa}" y="66" width="${xb - xa}" height="8.5" fill="#8C5633" stroke="#1B314C" stroke-width="1.5"/>
        <line x1="${xa}" y1="50" x2="${xb}" y2="50" stroke="#23170D" stroke-width="41.5" opacity="0.30"/>
        <line x1="${xa}" y1="50" x2="${xb}" y2="50" stroke="${pal.woodEdge}" stroke-width="39"/>
        <line x1="${xa}" y1="50" x2="${xb}" y2="50" stroke="${pal.woodBody}" stroke-width="34.5"/>
        <line x1="${xa}" y1="50" x2="${xb}" y2="50" stroke="${pal.woodCrown}" stroke-width="24.5" opacity="0.48"/>
        <line x1="${xa}" y1="42" x2="${xb}" y2="42" stroke="${pal.grooveOuter}" stroke-width="6.2"/>
        <line x1="${xa}" y1="42" x2="${xb}" y2="42" stroke="${pal.grooveDeep}" stroke-width="3.8" opacity="0.88"/>
        <line x1="${xa}" y1="41.2" x2="${xb}" y2="41.2" stroke="${pal.railGleam}" stroke-width="1.35" opacity="${pal.railSheenOp}"/>
        <line x1="${xa}" y1="58" x2="${xb}" y2="58" stroke="${pal.grooveOuter}" stroke-width="6.2"/>
        <line x1="${xa}" y1="58" x2="${xb}" y2="58" stroke="${pal.grooveDeep}" stroke-width="3.8" opacity="0.88"/>
        <line x1="${xa}" y1="58.8" x2="${xb}" y2="58.8" stroke="${pal.railGleam}" stroke-width="1.35" opacity="${pal.railSheenOp}"/>
      `;

      // Flanking Stone & Timber Bascule Towers at LEFT (x=hingeInset) and RIGHT (x=w-hingeInset)
      // Notice: ZERO posts in the middle of the lagoon channel!
      const renderTowerPier = (px, beaconSide) => {
        const footY = 66 + legH;
        return `
          <ellipse cx="${px.toFixed(1)}" cy="${(footY + 2).toFixed(1)}" rx="15" ry="4.5" fill="#175B80" opacity="0.42"/>
          <ellipse cx="${px.toFixed(1)}" cy="${(footY + 1).toFixed(1)}" rx="13" ry="3.5" fill="none" stroke="#E0F7FA" stroke-width="1.7" opacity="0.88"/>
          <!-- Sturdy Timber & Stone Bascule Pier -->
          <rect x="${(px - 8).toFixed(1)}" y="66" width="16" height="${legH}" rx="2.5" fill="#7D4E32" stroke="#1B314C" stroke-width="2"/>
          <rect x="${(px - 8).toFixed(1)}" y="66" width="5" height="${legH}" fill="#C48B56" opacity="0.65"/>
          <rect x="${(px - 10).toFixed(1)}" y="${(footY - 6).toFixed(1)}" width="20" height="8" rx="2" fill="#64748B" stroke="#1B314C" stroke-width="1.6"/>
          <!-- Mechanical Bascule Hinge Axle & Counterweight Posts -->
          <rect x="${(px - 5.5).toFixed(1)}" y="19" width="11" height="14" rx="3" fill="#B87A44" stroke="#1B314C" stroke-width="1.9"/>
          <rect x="${(px - 5.5).toFixed(1)}" y="67" width="11" height="14" rx="3" fill="#B87A44" stroke="#1B314C" stroke-width="1.9"/>
          <circle cx="${px.toFixed(1)}" cy="26" r="3" fill="#F2B705" stroke="#1B314C" stroke-width="1.2"/>
          <circle cx="${px.toFixed(1)}" cy="74" r="3" fill="#F2B705" stroke="#1B314C" stroke-width="1.2"/>
          <!-- Warning Beacon Lamp on Tower Crown -->
          <circle data-bridge-key="${runKey}" data-bridge-glow="${beaconSide}" cx="${px.toFixed(1)}" cy="14" r="14" fill="#FF2E3B" opacity="0"/>
          <circle data-bridge-key="${runKey}" data-bridge-lamp="${beaconSide}" cx="${px.toFixed(1)}" cy="14" r="5.5" fill="#F2B705" stroke="#1B314C" stroke-width="1.8"/>
        `;
      };

      seamlessHtml += `
        <g class="seamless-wooden-bridge" data-bridge-run="${runKey}" transform="translate(${x0}, ${y0.toFixed(1)}) ${rotWrap}" pointer-events="none">
          <!-- Detached shadow over the turquoise lagoon water (fades in center when leaves open!) -->
          <rect data-bridge-key="${runKey}" data-bridge-shadow="1" x="8" y="${(54 + liftY).toFixed(1)}" width="${w - 16}" height="34" rx="10" fill="#0B1624" opacity="0.28" filter="url(#soft-blur-bb)"/>

          <!-- Left & Right Abutment Towers (Channel Center stays 100% open water!) -->
          ${renderTowerPier(hingeInset, 'left')}
          ${renderTowerPier(w - hingeInset, 'right')}

          <!-- Fixed Abutment Approach Decks (flush with adjacent elevated tiles!) -->
          ${fixedDeck(-0.8, hingeInset + 1)}
          ${fixedDeck(w - hingeInset - 1, w + 0.8)}

          <!-- Animated Left & Right 2.5D Bascule Leaves (populated & smoothly animated at 60fps!) -->
          <g data-bridge-key="${runKey}" data-bridge-leaf="left">
            <polygon data-leaf-under="1" points="" fill="#6B3F25" stroke="#1B314C" stroke-width="1.7" stroke-linejoin="round"/>
            <polygon data-leaf-rim="1" points="" fill="${pal.woodEdge}" stroke="#1B314C" stroke-width="1.6" stroke-linejoin="round"/>
            <polygon data-leaf-deck="1" points="" fill="${pal.woodBody}"/>
            <polygon data-leaf-crown="1" points="" fill="${pal.woodCrown}" opacity="0.48"/>
            <line data-leaf-g1-out="1" stroke="${pal.grooveOuter}" stroke-width="6.2"/>
            <line data-leaf-g1-in="1" stroke="${pal.grooveDeep}" stroke-width="3.8" opacity="0.88"/>
            <line data-leaf-g1-gl="1" stroke="${pal.railGleam}" stroke-width="1.35" opacity="${pal.railSheenOp}"/>
            <line data-leaf-g2-out="1" stroke="${pal.grooveOuter}" stroke-width="6.2"/>
            <line data-leaf-g2-in="1" stroke="${pal.grooveDeep}" stroke-width="3.8" opacity="0.88"/>
            <line data-leaf-g2-gl="1" stroke="${pal.railGleam}" stroke-width="1.35" opacity="${pal.railSheenOp}"/>
            <line data-leaf-rail-top="1" stroke="#B87A44" stroke-width="4.5" stroke-linecap="round"/>
            <line data-leaf-rail-bot="1" stroke="#B87A44" stroke-width="4.5" stroke-linecap="round"/>
          </g>

          <g data-bridge-key="${runKey}" data-bridge-leaf="right">
            <polygon data-leaf-under="1" points="" fill="#6B3F25" stroke="#1B314C" stroke-width="1.7" stroke-linejoin="round"/>
            <polygon data-leaf-rim="1" points="" fill="${pal.woodEdge}" stroke="#1B314C" stroke-width="1.6" stroke-linejoin="round"/>
            <polygon data-leaf-deck="1" points="" fill="${pal.woodBody}"/>
            <polygon data-leaf-crown="1" points="" fill="${pal.woodCrown}" opacity="0.48"/>
            <line data-leaf-g1-out="1" stroke="${pal.grooveOuter}" stroke-width="6.2"/>
            <line data-leaf-g1-in="1" stroke="${pal.grooveDeep}" stroke-width="3.8" opacity="0.88"/>
            <line data-leaf-g1-gl="1" stroke="${pal.railGleam}" stroke-width="1.35" opacity="${pal.railSheenOp}"/>
            <line data-leaf-g2-out="1" stroke="${pal.grooveOuter}" stroke-width="6.2"/>
            <line data-leaf-g2-in="1" stroke="${pal.grooveDeep}" stroke-width="3.8" opacity="0.88"/>
            <line data-leaf-g2-gl="1" stroke="${pal.railGleam}" stroke-width="1.35" opacity="${pal.railSheenOp}"/>
            <line data-leaf-rail-top="1" stroke="#B87A44" stroke-width="4.5" stroke-linecap="round"/>
            <line data-leaf-rail-bot="1" stroke="#B87A44" stroke-width="4.5" stroke-linecap="round"/>
          </g>

          <!-- Closed Suspension Arch Cable (fades smoothly away as leaves lift!) -->
          <path data-bridge-key="${runKey}" data-bridge-cable="1"
                d="M${hingeInset},24 Q${midX.toFixed(1)},8 ${(w - hingeInset).toFixed(1)},24"
                fill="none" stroke="#D84B55" stroke-width="2.6" stroke-linecap="round" opacity="${isOpen ? '0' : '0.92'}"/>

          <!-- Clean Center Open-Channel Warning Emblem (fades in smoothly when open!) -->
          <g data-bridge-key="${runKey}" data-bridge-alert="1" opacity="${isOpen ? '1' : '0'}">
            <rect x="${(midX - 24).toFixed(1)}" y="36" width="48" height="24" rx="10" fill="#DC2626" stroke="#1B314C" stroke-width="2.2"/>
            <text x="${midX.toFixed(1)}" y="51.5" text-anchor="middle" font-family="Fredoka, sans-serif" font-size="10.5" font-weight="700" fill="#FFFFFF">OFFEN</text>
          </g>

          ${
            this.mode === 'dashboard'
              ? `
            <g transform="translate(${midX.toFixed(1)}, ${(93 + liftY * 0.35).toFixed(1)})">
              <rect data-bridge-key="${runKey}" data-bridge-pill-bg="1" x="-56" y="-9" width="112" height="17" rx="8.5"
                    fill="${isOpen ? '#DC2626' : '#FFFDF8'}" opacity="0.95" stroke="#1B314C" stroke-width="1.7"/>
              <text data-bridge-key="${runKey}" data-bridge-pill-txt="1" x="0" y="3" text-anchor="middle"
                    font-family="Fredoka, sans-serif" font-size="9.6" font-weight="700"
                    fill="${isOpen ? '#FFFFFF' : '#1B314C'}">${isOpen ? '⚠️ Brücke OFFEN' : '🪵 Klappbrücke'}</text>
            </g>`
              : ''
          }
        </g>
      `;
    }

    return { seamlessHtml, handledBridgeIds, runsMeta };
  }

  /**
   * 60fps Live Update: Articulated 2-Wagon Coal Train, Smooth Bascule Bridge, Smooth Schranke,
   * Subtle Atmospheric Particles & Unified 3D Diorama Camera Sway!
   */
  updateTrains(state) {
    if (this.mode !== 'dashboard') {
      this.layers.trains.innerHTML = '';
      this.layers.trainsHigh.innerHTML = '';
      if (this.layers.trainsFront) this.layers.trainsFront.innerHTML = '';
      this.layers.trainLabels.innerHTML = '';
      this._trainNodeCache.clear();
      return;
    }

    const now = performance.now();
    const dt = Math.min(0.08, Math.max(0.001, (now - this._lastFrameMs) / 1000));
    this._lastFrameMs = now;
    const liftPerCm = getLiftPerCmForTheme(this._lastTheme, this.mode);
    const tiles = state.track.tiles || [];
    const maxRow = (state.track.gridHeight || 7) + 1;
    const useDepthBands = this.mode === 'dashboard' && this._lastTheme !== 'ferris_mine' && Boolean(this.layers.depthBands);
    const getLayerForKey = (k) => {
      if (k === 'front') return this.layers.trainsFront;
      if (k === 'high') return this.layers.trainsHigh;
      if (k.startsWith('row_') && this.layers.depthBands) {
        const parts = k.split('_');
        const r = parts[1];
        const slot = parts[2] === 'high' ? 'high' : 'low';
        return this.layers.depthBands.querySelector(`[data-row-trains-${slot}="${r}"]`) || this.layers.trains;
      }
      return this.layers.trains;
    };
    const isCoveredTile = (t, entryPort) =>
      isUndergroundTile(t) ||
      t.type === 'tunnel' ||
      t.type === 'pirate_cave' ||
      t.type === 'burgtor' ||
      (t.type === 'overpass' && !isOverpassUpperPort(t, entryPort));
    const computeLayerKey = (t, entryPort, e, groundY, screenY) => {
      if (this._lastTheme === 'christmas_living_room' && screenY > 425) return 'front';
      const high =
        (t.type === 'overpass' && isOverpassUpperPort(t, entryPort)) ||
        t.type === 'bridge' ||
        t.type === 'elevated' ||
        t.type === 'stone_viaduct' ||
        t.type === 'steel_bridge' ||
        t.type === 'pirate_bridge' ||
        t.type === 'castle_bridge' ||
        (t.type !== 'overpass' && !isCoveredTile(t, entryPort) && e >= 2.6);
      if (useDepthBands) {
        const rowIdx = Math.max(0, Math.min(maxRow, Math.floor(groundY / TILE_SIZE)));
        return `row_${rowIdx}_${high && !isCoveredTile(t, entryPort) ? 'high' : 'low'}`;
      }
      return high ? 'high' : 'base';
    };

    const activeIds = new Set(state.trains.map((t) => t.id));
    for (const [id, entry] of this._trainNodeCache.entries()) {
      if (!activeIds.has(id)) {
        entry.g.remove();
        entry.tenderG?.remove();
        entry.couplerLine?.remove();
        entry.labelRoot.remove();
        this._trainNodeCache.delete(id);
      }
    }

    let focusTrainPos = null;

    for (const train of state.trains) {
      const rt = train.runtimeState;
      const pos = rt.position;
      const tile = tiles.find((t) => t.id === pos?.tileId);
      if (!tile) continue;

      const lifted = evaluateLiftedTilePoint(tiles, tile, pos.entryPort, pos.exitPort, pos.progress, liftPerCm);
      const vx = lifted.x + (rt.visualOffset?.x || 0);
      const vy = lifted.y + (rt.visualOffset?.y || 0);
      const elevCm = lifted.e;
      const liftY = lifted.liftY;

      const isTwoWagon = train.type === 'coal_steam';
      // Physical steam locomotive keeps its front facing forward along entryPort->exitPort even when reversing!
      const heading = isTwoWagon ? lifted.angleDeg25D : rt.direction < 0 ? lifted.angleDeg25D + 180 : lifted.angleDeg25D;

      if (train.id === state.selectedTrainId || !focusTrainPos) {
        focusTrainPos = { x: vx, y: vy, e: elevCm, speed: rt.speed || 0 };
      }

      const locoLayerKey = computeLayerKey(tile, pos.entryPort, elevCm, lifted.gy, vy);
      const inUnderground = isUndergroundTile(tile) || (tile.type === 'overpass' && !isOverpassUpperPort(tile, pos.entryPort));

      const isSelected = train.id === state.selectedTrainId;
      const steamActive = train.features?.steam && (rt.steamMode === 'on' || Boolean(rt.steamPuffing));
      const hornFlashing = (rt.hornFlashUntil || 0) > Date.now();
      const statusBadge =
        rt.holdReason === 'power_off' || rt.holdReason === 'disabled'
          ? '⛔ '
          : rt.holdReason === 'rfid_wait'
          ? '📡 '
          : rt.holdReason === 'switch'
          ? '🔀 '
          : rt.holdReason === 'train'
          ? '⏳ '
          : rt.waitingForBridge
          ? '📣 '
          : rt.returnToCharge
          ? '⚡ '
          : rt.targetTileId
          ? '🎯 '
          : '';
      const visualSig = `${train.type}|${train.color}|${isSelected}|${rt.lightOn && train.features?.light}|${rt.lightEffect || ''}|${rt.lightBrightness ?? 85}|${rt.cabinLightOn && train.features?.light}|${rt.cabinLightEffect || ''}|${hornFlashing}|${steamActive}|${rt.isCharging}|${rt.holdReason || ''}|${statusBadge}|${train.name}`;

      let entry = this._trainNodeCache.get(train.id);
      if (!entry) {
        const g = document.createElementNS(SVG_NS, 'g');
        g.setAttribute('class', 'train-marker');
        g.style.cursor = 'pointer';

        const shadowG = document.createElementNS(SVG_NS, 'g');
        shadowG.setAttribute('pointer-events', 'none');
        shadowG.innerHTML = `<ellipse cx="0" cy="0" rx="22" ry="11" fill="#0A1624" opacity="0.28"/>`;
        g.appendChild(shadowG);

        const bodyG = document.createElementNS(SVG_NS, 'g');
        g.appendChild(bodyG);

        // Wagon 2 (Articulated Coal Tender) & Wired Drawbar Coupler for 2-Wagon Coal Train!
        const couplerLine = document.createElementNS(SVG_NS, 'line');
        couplerLine.setAttribute('stroke', '#111827');
        couplerLine.setAttribute('stroke-width', '3.6');
        couplerLine.setAttribute('stroke-linecap', 'round');
        couplerLine.setAttribute('pointer-events', 'none');

        const tenderG = document.createElementNS(SVG_NS, 'g');
        tenderG.setAttribute('class', 'train-marker train-tender');
        tenderG.style.cursor = 'pointer';

        const tenderShadowG = document.createElementNS(SVG_NS, 'g');
        tenderShadowG.setAttribute('pointer-events', 'none');
        tenderShadowG.innerHTML = `<ellipse cx="0" cy="0" rx="19" ry="10" fill="#0A1624" opacity="0.26"/>`;
        tenderG.appendChild(tenderShadowG);

        const tenderBodyG = document.createElementNS(SVG_NS, 'g');
        tenderG.appendChild(tenderBodyG);

        const labelRoot = document.createElementNS(SVG_NS, 'g');
        this.layers.trainLabels.appendChild(labelRoot);

        const onClick = (e) => {
          e.stopPropagation();
          if (this.onTrainClick) this.onTrainClick(train.id);
        };
        g.addEventListener('click', onClick);
        tenderG.addEventListener('click', onClick);

        const targetLayer = getLayerForKey(locoLayerKey);
        targetLayer.appendChild(couplerLine);
        targetLayer.appendChild(tenderG);
        targetLayer.appendChild(g);

        entry = {
          g,
          shadowG,
          bodyG,
          tenderG,
          tenderShadowG,
          tenderBodyG,
          couplerLine,
          labelRoot,
          sig: '',
          layerKey: locoLayerKey,
          tenderLayerKey: locoLayerKey,
        };
        this._trainNodeCache.set(train.id, entry);
      } else if (entry.layerKey !== locoLayerKey) {
        const targetLayer = getLayerForKey(locoLayerKey);
        targetLayer.appendChild(entry.g);
        entry.layerKey = locoLayerKey;
      }

      if (entry.sig !== visualSig) {
        entry.bodyG.innerHTML = renderTrainBodySVG(train, isSelected);
        if (isTwoWagon) {
          entry.tenderBodyG.innerHTML = renderCoalTenderSVG(train, isSelected);
          entry.tenderG.style.display = '';
          entry.couplerLine.style.display = '';
        } else {
          entry.tenderBodyG.innerHTML = '';
          entry.tenderG.style.display = 'none';
          entry.couplerLine.style.display = 'none';
        }

        const displayLabel = `${statusBadge}${train.name}`;
        const labelWidth = Math.max(68, displayLabel.length * 7.2 + 18);
        const isWaitingHold = rt.holdReason === 'train' || rt.holdReason === 'switch' || rt.holdReason === 'rfid_wait';
        const isDisabledHold = rt.holdReason === 'power_off' || rt.holdReason === 'disabled';
        const pillBg = isWaitingHold ? '#F2B705' : isDisabledHold ? '#D8C9C9' : isSelected ? '#1B314C' : '#FFFDF8';
        const pillText = isWaitingHold ? '#1B314C' : isDisabledHold ? '#6B1F26' : isSelected ? '#FFFFFF' : '#1B314C';
        entry.labelRoot.innerHTML = `
          <g transform="translate(0, -30)" pointer-events="none">
            <rect x="${-labelWidth / 2}" y="-11" width="${labelWidth}" height="20" rx="10"
                  fill="${pillBg}" stroke="#1B314C" stroke-width="2.1"/>
            <text x="0" y="3" text-anchor="middle" font-family="Fredoka, sans-serif" font-size="11" font-weight="600"
                  fill="${pillText}">${this._escape(displayLabel)}</text>
          </g>
        `;
        entry.sig = visualSig;
      }

      // Position Wagon 1 (Locomotive)
      const elevScale = inUnderground ? 0.92 : 1.0 + Math.max(-2, Math.min(8, elevCm)) * 0.015;
      entry.g.setAttribute('transform', `translate(${vx.toFixed(1)}, ${vy.toFixed(1)}) scale(${elevScale.toFixed(3)})`);
      entry.bodyG.setAttribute('transform', `rotate(${heading.toFixed(1)})`);
      entry.labelRoot.setAttribute('transform', `translate(${vx.toFixed(1)}, ${vy.toFixed(1)})`);

      const shDx = Math.max(0, elevCm) * 2.1;
      const shDy = Math.max(0, liftY) / elevScale + 5 + Math.max(0, elevCm) * 1.2;
      const shScale = Math.max(0.74, 1 - Math.max(0, elevCm) * 0.025);
      const shOp = elevCm > 0.35 ? Math.max(0.14, 0.28 - elevCm * 0.017) : 0;
      entry.shadowG.setAttribute(
        'transform',
        `translate(${shDx.toFixed(1)}, ${shDy.toFixed(1)}) rotate(${lifted.angleDeg.toFixed(1)}) scale(${shScale.toFixed(2)})`
      );
      entry.shadowG.setAttribute('opacity', shOp.toFixed(2));

      // Position Wagon 2 (Articulated Coal Tender) & Wired Drawbar Coupler at constant SVG arc-length!
      if (isTwoWagon) {
        const tenderSpacingPx = 46 * elevScale;
        const tenderPos = traceTrackOffsetPx(tiles, pos, -tenderSpacingPx);
        const tenderTile = tenderPos ? tiles.find((t) => t.id === tenderPos.tileId) : null;
        if (tenderTile && tenderPos) {
          const tLifted = evaluateLiftedTilePoint(
            tiles,
            tenderTile,
            tenderPos.entryPort,
            tenderPos.exitPort,
            tenderPos.progress,
            liftPerCm
          );
          const tvx = tLifted.x + (rt.visualOffset?.x || 0);
          const tvy = tLifted.y + (rt.visualOffset?.y || 0);
          const tElev = tLifted.e;
          const tLiftY = tLifted.liftY;
          const tenderLayerKey = computeLayerKey(tenderTile, tenderPos.entryPort, tElev, tLifted.gy, tvy);
          const tUnder = isUndergroundTile(tenderTile) || (tenderTile.type === 'overpass' && !isOverpassUpperPort(tenderTile, tenderPos.entryPort));

          if (entry.tenderLayerKey !== tenderLayerKey) {
            const tLayer = getLayerForKey(tenderLayerKey);
            tLayer.insertBefore(entry.tenderG, entry.g.parentNode === tLayer ? entry.g : null);
            tLayer.insertBefore(entry.couplerLine, entry.tenderG);
            entry.tenderLayerKey = tenderLayerKey;
          }

          const tScale = tUnder ? 0.92 : 1.0 + Math.max(-2, Math.min(8, tElev)) * 0.015;
          entry.tenderG.setAttribute('transform', `translate(${tvx.toFixed(1)}, ${tvy.toFixed(1)}) scale(${tScale.toFixed(3)})`);
          entry.tenderBodyG.setAttribute('transform', `rotate(${tLifted.angleDeg25D.toFixed(1)})`);

          const tShDx = Math.max(0, tElev) * 2.1;
          const tShDy = Math.max(0, tLiftY) / tScale + 5 + Math.max(0, tElev) * 1.2;
          const tShScale = Math.max(0.74, 1 - Math.max(0, tElev) * 0.025);
          const tShOp = tElev > 0.35 ? Math.max(0.14, 0.26 - tElev * 0.016) : 0;
          entry.tenderShadowG.setAttribute(
            'transform',
            `translate(${tShDx.toFixed(1)}, ${tShDy.toFixed(1)}) rotate(${tLifted.angleDeg.toFixed(1)}) scale(${tShScale.toFixed(2)})`
          );
          entry.tenderShadowG.setAttribute('opacity', tShOp.toFixed(2));

          // Dynamic wired drawbar coupler pin-to-pin between Wagon 1 rear & Wagon 2 front!
          const rad1 = (heading * Math.PI) / 180;
          const rad2 = (tLifted.angleDeg25D * Math.PI) / 180;
          const pin1X = vx - Math.cos(rad1) * 19 * elevScale;
          const pin1Y = vy - Math.sin(rad1) * 19 * elevScale;
          const pin2X = tvx + Math.cos(rad2) * 16 * tScale;
          const pin2Y = tvy + Math.sin(rad2) * 16 * tScale;
          entry.couplerLine.setAttribute('x1', pin1X.toFixed(1));
          entry.couplerLine.setAttribute('y1', pin1Y.toFixed(1));
          entry.couplerLine.setAttribute('x2', pin2X.toFixed(1));
          entry.couplerLine.setAttribute('y2', pin2Y.toFixed(1));
        }
      }
    }

    this._applyBridgeAnimationsToDOM(state, dt);
    this._applyCrossingAnimationsToDOM(state, dt);
    this._stepParticles(state, dt);
    this._update3DCameraSway(state, focusTrainPos, dt);
  }

  /**
   * 60fps Smooth 2.5D Bascule Drawbridge Leaf Lift & Alternating Tower Warning Beacons!
   */
  _applyBridgeAnimationsToDOM(state, dt) {
    if (!this._bridgeRunsMeta || this._bridgeRunsMeta.length === 0) return;
    const now = performance.now();
    const flashA = Math.floor(now / 380) % 2 === 0;

    for (const meta of this._bridgeRunsMeta) {
      const { runKey, w, midX, hingeInset, leafLen } = meta;
      const target = state.bridgeOpen ? 1 : 0;
      let anim = this._bridgeAnim.get(runKey);
      if (!anim) {
        anim = { progress: target };
        this._bridgeAnim.set(runKey, anim);
      }

      if (this.mode !== 'dashboard') {
        anim.progress = target;
      } else if (dt > 0) {
        const step = dt * 1.05; // smooth ~0.95s bascule raise/lower!
        if (anim.progress < target) anim.progress = Math.min(target, anim.progress + step);
        else if (anim.progress > target) anim.progress = Math.max(target, anim.progress - step);
      }

      const p = anim.progress;
      const eased = p * p * (3 - 2 * p);
      const thetaRad = (64 * eased * Math.PI) / 180;
      const cosT = Math.cos(thetaRad);
      const sinT = Math.sin(thetaRad);
      const dx = leafLen * cosT;
      const dyUp = leafLen * sinT; // lifts strictly UPWARD (-Y) in 2.5D!
      const underThick = 4 + eased * 8;

      const updateLeaf = (side) => {
        const g = this.layers.tracks.querySelector(`[data-bridge-key="${runKey}"][data-bridge-leaf="${side}"]`);
        if (!g) return;
        const isLeft = side === 'left';
        const hx = isLeft ? hingeInset : w - hingeInset;
        const tx = isLeft ? hx + dx + (eased < 0.02 ? 0.6 : 0) : hx - dx - (eased < 0.02 ? 0.6 : 0);
        const yOff = -dyUp;

        const poly = (yTop, yBot) =>
          `${hx.toFixed(1)},${yTop} ${tx.toFixed(1)},${(yTop + yOff).toFixed(1)} ${tx.toFixed(1)},${(yBot + yOff).toFixed(1)} ${hx.toFixed(1)},${yBot}`;

        const setLine = (sel, yVal) => {
          const el = g.querySelector(sel);
          if (!el) return;
          el.setAttribute('x1', hx.toFixed(1));
          el.setAttribute('y1', yVal.toFixed(1));
          el.setAttribute('x2', tx.toFixed(1));
          el.setAttribute('y2', (yVal + yOff).toFixed(1));
        };

        const under = g.querySelector('[data-leaf-under]');
        if (under) {
          under.setAttribute(
            'points',
            `${hx.toFixed(1)},69 ${tx.toFixed(1)},${(69 + yOff).toFixed(1)} ${tx.toFixed(1)},${(69 + yOff + underThick).toFixed(1)} ${hx.toFixed(1)},${(69 + underThick).toFixed(1)}`
          );
        }
        g.querySelector('[data-leaf-rim]')?.setAttribute('points', poly(30.5, 69.5));
        g.querySelector('[data-leaf-deck]')?.setAttribute('points', poly(32.8, 67.2));
        g.querySelector('[data-leaf-crown]')?.setAttribute('points', poly(37.5, 62.5));

        setLine('[data-leaf-g1-out]', 42);
        setLine('[data-leaf-g1-in]', 42);
        setLine('[data-leaf-g1-gl]', 41.2);
        setLine('[data-leaf-g2-out]', 58);
        setLine('[data-leaf-g2-in]', 58);
        setLine('[data-leaf-g2-gl]', 58.8);
        setLine('[data-leaf-rail-top]', 28);
        setLine('[data-leaf-rail-bot]', 72);
      };

      updateLeaf('left');
      updateLeaf('right');

      const cable = this.layers.tracks.querySelector(`[data-bridge-key="${runKey}"][data-bridge-cable]`);
      if (cable) cable.setAttribute('opacity', Math.max(0, 0.92 * (1 - eased * 1.4)).toFixed(2));

      const shadow = this.layers.tracks.querySelector(`[data-bridge-key="${runKey}"][data-bridge-shadow]`);
      if (shadow) shadow.setAttribute('opacity', (0.28 * (1 - eased * 0.65)).toFixed(2));

      const alertG = this.layers.tracks.querySelector(`[data-bridge-key="${runKey}"][data-bridge-alert]`);
      if (alertG) alertG.setAttribute('opacity', Math.max(0, (eased - 0.25) / 0.75).toFixed(2));

      const lampsActive = target > 0 || p > 0.05;
      const lampL = this.layers.tracks.querySelector(`[data-bridge-key="${runKey}"][data-bridge-lamp="left"]`);
      const lampR = this.layers.tracks.querySelector(`[data-bridge-key="${runKey}"][data-bridge-lamp="right"]`);
      const glowL = this.layers.tracks.querySelector(`[data-bridge-key="${runKey}"][data-bridge-glow="left"]`);
      const glowR = this.layers.tracks.querySelector(`[data-bridge-key="${runKey}"][data-bridge-glow="right"]`);
      if (lampL) lampL.setAttribute('fill', lampsActive ? (flashA ? '#FF2E3B' : '#7A1A22') : '#F2B705');
      if (lampR) lampR.setAttribute('fill', lampsActive ? (!flashA ? '#FF2E3B' : '#7A1A22') : '#F2B705');
      if (glowL) glowL.setAttribute('opacity', lampsActive && flashA ? '0.52' : '0');
      if (glowR) glowR.setAttribute('opacity', lampsActive && !flashA ? '0.52' : '0');

      const showOpenBadge = target > 0 || p > 0.35;
      const pillBg = this.layers.tracks.querySelector(`[data-bridge-key="${runKey}"][data-bridge-pill-bg]`);
      const pillTxt = this.layers.tracks.querySelector(`[data-bridge-key="${runKey}"][data-bridge-pill-txt]`);
      if (pillBg) pillBg.setAttribute('fill', showOpenBadge ? '#DC2626' : '#FFFDF8');
      if (pillTxt) {
        pillTxt.setAttribute('fill', showOpenBadge ? '#FFFFFF' : '#1B314C');
        pillTxt.textContent = showOpenBadge ? '⚠️ Brücke OFFEN' : '🪵 Klappbrücke';
      }
    }
  }

  /**
   * 60fps Smooth 2.5D Track-Closing Gleisschranke / Burgtor Lift/Lower & Synced WLED Signal Lights!
   */
  _applyCrossingAnimationsToDOM(state, dt) {
    const crossings = (state.track?.tiles || []).filter((t) => isGateTile(t));
    if (crossings.length === 0) return;

    const now = performance.now();
    const flashA = Math.floor(now / 380) % 2 === 0;

    for (const tile of crossings) {
      const isBurgtor = tile.type === 'burgtor';
      const target = tile.state?.active ? 1 : 0;
      let anim = this._crossingAnim.get(tile.id);
      if (!anim) {
        anim = { progress: target };
        this._crossingAnim.set(tile.id, anim);
      }

      if (this.mode !== 'dashboard') {
        anim.progress = target;
      } else if (dt > 0) {
        const step = dt * 1.25; // ~0.8s realistic SG90 servo travel
        if (anim.progress < target) anim.progress = Math.min(target, anim.progress + step);
        else if (anim.progress > target) anim.progress = Math.max(target, anim.progress - step);
      }

      const p = anim.progress;
      const eased = p * p * (3 - 2 * p);

      if (isBurgtor) {
        const gateG = this.layers.tracks.querySelector(`[data-crossing-tile="${tile.id}"][data-burgtor-gate="main"]`);
        if (gateG) {
          const gateOffsetY = -18 * (1 - eased);
          gateG.setAttribute('transform', `translate(0, ${gateOffsetY.toFixed(1)})`);
          gateG.setAttribute('opacity', (0.35 + 0.65 * eased).toFixed(2));
        }
      } else {
        const theta = ((1 - eased) * 78 * Math.PI) / 180;
        const tipX = 50 + 18 * Math.sin(theta);
        const tipY = 25 + 52 * Math.cos(theta) - 24 * Math.sin(theta);
        const shadowY2 = 28 + (tipY - 25) * (0.25 + 0.75 * eased);

        const boomG = this.layers.tracks.querySelector(`[data-crossing-tile="${tile.id}"][data-barrier-boom="main"]`);
        if (boomG) {
          boomG.querySelectorAll('line').forEach((ln) => {
            ln.setAttribute('x1', '50');
            ln.setAttribute('y1', '25');
            ln.setAttribute('x2', tipX.toFixed(1));
            ln.setAttribute('y2', tipY.toFixed(1));
          });
          const tip = boomG.querySelector('[data-barrier-tip="main"]');
          if (tip) {
            tip.setAttribute('cx', ((50 + tipX) / 2).toFixed(1));
            tip.setAttribute('cy', ((25 + tipY) / 2).toFixed(1));
            tip.setAttribute('fill', target > 0 || p > 0.3 ? (flashA ? '#FF2E3B' : '#FDE047') : '#FFFDF8');
          }
        }
        const sh = this.layers.tracks.querySelector(`[data-crossing-tile="${tile.id}"][data-barrier-shadow="main"]`);
        if (sh) {
          sh.setAttribute('x2', (tipX + 3).toFixed(1));
          sh.setAttribute('y2', shadowY2.toFixed(1));
          sh.setAttribute('opacity', (0.32 * eased + 0.06).toFixed(2));
        }
      }

      const stopTrack = this.layers.tracks.querySelector(`[data-crossing-tile="${tile.id}"][data-crossing-stop="track"]`);
      if (stopTrack) stopTrack.setAttribute('opacity', ((isBurgtor ? 0.45 : 0.48) * eased).toFixed(2));

      const lampsActive = target > 0 || p > 0.05;
      const lampA = this.layers.tracks.querySelector(`[data-crossing-tile="${tile.id}"][data-crossing-lamp="a"]`);
      const lampB = this.layers.tracks.querySelector(`[data-crossing-tile="${tile.id}"][data-crossing-lamp="b"]`);
      const glowA = this.layers.tracks.querySelector(`[data-crossing-tile="${tile.id}"][data-crossing-glow="a"]`);
      const glowB = this.layers.tracks.querySelector(`[data-crossing-tile="${tile.id}"][data-crossing-glow="b"]`);
      if (lampsActive) {
        if (lampA) lampA.setAttribute('fill', flashA ? '#FF2E3B' : '#7A1A22');
        if (lampB) lampB.setAttribute('fill', !flashA ? '#FF2E3B' : '#7A1A22');
        if (glowA) {
          glowA.setAttribute('fill', '#FF2E3B');
          glowA.setAttribute('opacity', flashA ? '0.58' : '0');
        }
        if (glowB) {
          glowB.setAttribute('fill', '#FF2E3B');
          glowB.setAttribute('opacity', !flashA ? '0.58' : '0');
        }
      } else {
        if (lampA) lampA.setAttribute('fill', isBurgtor ? '#F59E0B' : '#334155');
        if (lampB) lampB.setAttribute('fill', '#22C55E');
        if (glowA) {
          glowA.setAttribute('fill', '#FDE047');
          glowA.setAttribute('opacity', isBurgtor ? '0.32' : '0');
        }
        if (glowB) {
          glowB.setAttribute('fill', '#22C55E');
          glowB.setAttribute('opacity', '0.38');
        }
      }

      const showClosedBadge = target > 0 || p > 0.35;
      const badgeBg = this.layers.tracks.querySelector(`[data-crossing-tile="${tile.id}"][data-crossing-badge-bg]`);
      const badgeTxt = this.layers.tracks.querySelector(`[data-crossing-tile="${tile.id}"][data-crossing-badge-txt]`);
      if (badgeBg) badgeBg.setAttribute('fill', showClosedBadge ? '#DC2626' : '#FFFDF8');
      if (badgeTxt) {
        badgeTxt.setAttribute('fill', showClosedBadge ? '#FFFFFF' : '#1B314C');
        badgeTxt.textContent = isBurgtor
          ? (showClosedBadge ? '🔴 TOR ZU' : '🟢 Burgtor')
          : (showClosedBadge ? '🔴 GLEIS ZU' : '🟢 Schranke');
      }
    }
  }

  /**
   * Live interactive park/mine effects toggle without rebuilding the SVG
   */
  applyMapEffects(effects = {}) {
    const ferrisSpeed = effects.ferrisSpeed !== undefined ? Number(effects.ferrisSpeed) : 1;
    const ferrisLights = effects.ferrisLights !== false;
    const carouselOn = effects.carouselRunning !== false;
    const dropOn = effects.dropTowerRunning !== false;
    const parkLights = effects.parkLights !== false;

    const rotorDur = ferrisSpeed > 0 ? `${(24 / ferrisSpeed).toFixed(1)}s` : '24s';
    this.svg.querySelectorAll('.ferris-wheel-rotor, .ferris-gondola, .hero-ferris-rotor, .hero-ferris-gondola').forEach((el) => {
      el.style.animationPlayState = ferrisSpeed <= 0 ? 'paused' : 'running';
      el.style.animationDuration = rotorDur;
    });
    this.svg.querySelectorAll('.hero-ferris-bulb').forEach((el) => {
      el.style.opacity = ferrisLights ? '' : '0.14';
      el.style.animationPlayState = ferrisLights ? 'running' : 'paused';
    });
    this.svg.querySelectorAll('.carousel-canopy, .carousel-horses, .horse-bob-a, .horse-bob-b').forEach((el) => {
      el.style.animationPlayState = carouselOn ? 'running' : 'paused';
    });
    this.svg.querySelectorAll('.drop-tower-car').forEach((el) => {
      el.style.animationPlayState = dropOn ? 'running' : 'paused';
    });
    this.svg.querySelectorAll('.park-light-bulb').forEach((el) => {
      el.style.opacity = parkLights ? '' : '0';
    });
    const xmasLights = effects.christmasLights !== false;
    this.svg.querySelectorAll('.xmas-light-bulb').forEach((el) => {
      el.style.opacity = xmasLights ? '' : '0.12';
      el.style.animationPlayState = xmasLights ? 'running' : 'paused';
    });
  }

  launchFireworksBurst(wx = 400, wy = 95) {
    if (!this.layers.particles) return;
    const colors = ['#FF595E', '#FFCA3A', '#8AC926', '#38BDF8', '#FF85A1', '#FFF9C4', '#C77DFF'];
    const count = 16;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const spd = 34 + Math.random() * 52;
      this._spawnParticle({
        kind: 'firework',
        x: wx,
        y: wy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 12,
        r: 2.6 + Math.random() * 2.0,
        color: colors[i % colors.length],
        life: 0,
        maxLife: 0.8 + Math.random() * 0.45,
      });
    }
  }

  _spawnParticle(p) {
    if (!this.layers.particles || this._particles.length >= 78) return;
    let el;
    if (p.kind === 'steam') {
      el = document.createElementNS(SVG_NS, 'circle');
      el.setAttribute('r', p.r.toFixed(1));
      el.setAttribute('fill', '#FFFFFF');
      el.setAttribute('stroke', '#97B3C6');
      el.setAttribute('stroke-width', '0.9');
    } else if (p.kind === 'mist') {
      el = document.createElementNS(SVG_NS, 'circle');
      el.setAttribute('r', p.r.toFixed(1));
      el.setAttribute('fill', '#E2E8F0');
    } else if (p.kind === 'crystal') {
      el = document.createElementNS(SVG_NS, 'polygon');
      el.setAttribute('points', '0,-4 2.8,0 0,4 -2.8,0');
      el.setAttribute('fill', p.color);
    } else if (p.kind === 'wave') {
      // Gentle crescent sea wave crest that glides and fades softly across the ocean!
      el = document.createElementNS(SVG_NS, 'path');
      const hw = p.r;
      el.setAttribute('d', `M ${(-hw).toFixed(1)},0 Q 0,${(-hw * 0.34).toFixed(1)} ${hw.toFixed(1)},0`);
      el.setAttribute('fill', 'none');
      el.setAttribute('stroke', p.color);
      el.setAttribute('stroke-width', '2.1');
      el.setAttribute('stroke-linecap', 'round');
    } else if (p.kind === 'river_glint') {
      // Smooth elongated water shimmer gliding down the Ferris Island river!
      el = document.createElementNS(SVG_NS, 'ellipse');
      el.setAttribute('rx', (p.r * 0.55).toFixed(1));
      el.setAttribute('ry', (p.r * 1.45).toFixed(1));
      el.setAttribute('fill', p.color);
    } else {
      el = document.createElementNS(SVG_NS, 'circle');
      el.setAttribute('r', p.r.toFixed(1));
      el.setAttribute('fill', p.color);
    }
    this.layers.particles.appendChild(el);
    p.el = el;
    this._particles.push(p);
  }

  _stepParticles(state, dt) {
    if (!this.layers.particles || this.mode !== 'dashboard') return;
    const isFerrisMine = this._lastTheme === 'ferris_mine';
    const parkLightsOn = state.mapEffects?.parkLights !== false;
    const tiles = state.track.tiles || [];

    // 1. Subtle Ferris Island Atmosphere (golden carnival fairy sparkles & animated sea/river waves!)
    if (this._lastTheme === 'pirate_island') {
      this._particleAccum.sea += dt;
      if (this._particleAccum.sea >= 0.28) {
        this._particleAccum.sea = 0;
        const r = Math.random();
        if (r < 0.62) {
          // Open outer ocean margins & secluded central turquoise lagoon ONLY (never on dry land!)
          const zone = Math.random();
          let wx, wy;
          if (zone < 0.48) {
            wx = 560 + Math.random() * 175;
            wy = 225 + Math.random() * 235;
          } else if (zone < 0.66) {
            wx = 8 + Math.random() * 44;
            wy = 45 + Math.random() * 610;
          } else if (zone < 0.84) {
            wx = 1048 + Math.random() * 42;
            wy = 45 + Math.random() * 610;
          } else {
            wx = 80 + Math.random() * 940;
            wy = Math.random() < 0.5 ? -38 + Math.random() * 72 : 648 + Math.random() * 44;
          }
          this._spawnParticle({
            kind: 'wave',
            x: wx,
            y: wy,
            vx: 5 + Math.random() * 6,
            vy: (Math.random() - 0.5) * 2,
            r: 8 + Math.random() * 6,
            color: Math.random() > 0.35 ? '#E0FBF8' : '#BAE6FD',
            life: 0,
            maxLife: 2.2 + Math.random() * 1.2,
          });
        } else if (r < 0.82) {
          // Drift mist off the karst cliffs & treehouse chimney
          this._spawnParticle({
            kind: 'mist',
            x: Math.random() < 0.5 ? 360 + (Math.random() - 0.5) * 40 : 880 + (Math.random() - 0.5) * 35,
            y: 120 + (Math.random() - 0.5) * 35,
            vx: 6 + (Math.random() - 0.5) * 5,
            vy: -10 - Math.random() * 8,
            r: 3.4 + Math.random() * 2.2,
            color: '#E0F2FE',
            life: 0,
            maxLife: 1.9 + Math.random() * 0.9,
          });
        } else {
          // Gold treasure sparkle near (8,4)
          this._spawnParticle({
            kind: 'crystal',
            x: 848 + (Math.random() - 0.5) * 28,
            y: 448 + (Math.random() - 0.5) * 18,
            vx: (Math.random() - 0.5) * 4,
            vy: -6 - Math.random() * 5,
            r: 2.4,
            color: '#FDE047',
            life: 0,
            maxLife: 1.2 + Math.random() * 0.7,
          });
        }
      }
    } else if (this._lastTheme === 'knight_castle') {
      this._particleAccum.ambient += dt;
      if (this._particleAccum.ambient >= 0.34) {
        this._particleAccum.ambient = 0;
        const r = Math.random();
        if (r < 0.54) {
          // Smooth elongated water glints along Northern Moat or Far-Southern Meadow Brook!
          const isNorth = Math.random() < 0.6;
          this._spawnParticle({
            kind: 'river_glint',
            riverTheme: isNorth ? 'knight_north' : 'knight_south',
            x: 400,
            y: 100,
            vx: 0,
            vy: 0,
            riverT: Math.random() * 0.65,
            riverSpeed: 0.14 + Math.random() * 0.06,
            riverOffX: (Math.random() - 0.5) * 14,
            r: 2.2 + Math.random() * 1.2,
            color: '#E0F7FA',
            life: 0,
            maxLife: 1.8 + Math.random() * 0.8,
          });
        } else if (r < 0.80) {
          // Castle gatehouse & keep warm torch embers
          this._spawnParticle({
            kind: 'ember',
            x: Math.random() < 0.5 ? 360 + (Math.random() - 0.5) * 60 : 542 + (Math.random() - 0.5) * 20,
            y: Math.random() < 0.5 ? 255 : 345,
            vx: (Math.random() - 0.5) * 6,
            vy: -12 - Math.random() * 8,
            r: 1.7 + Math.random() * 1.1,
            color: '#FB923C',
            life: 0,
            maxLife: 1.2 + Math.random() * 0.6,
          });
        } else {
          // Soft chimney hearth smoke from medieval house
          this._spawnParticle({
            kind: 'mist',
            x: 560 + (Math.random() - 0.5) * 10,
            y: 286,
            vx: 6 + (Math.random() - 0.5) * 4,
            vy: -14 - Math.random() * 6,
            r: 3.2 + Math.random() * 1.6,
            color: '#E2E8F0',
            life: 0,
            maxLife: 1.9 + Math.random() * 0.8,
          });
        }
      }
    } else if (this._lastTheme === 'alpine_hills') {
      this._particleAccum.ambient += dt;
      if (this._particleAccum.ambient >= 0.30) {
        this._particleAccum.ambient = 0;
        const r = Math.random();
        if (r < 0.52) {
          // Gorge waterfall spray mist near (6,3) plunge pool
          this._spawnParticle({
            kind: 'mist',
            x: 650 + (Math.random() - 0.5) * 42,
            y: 404 + (Math.random() - 0.5) * 16,
            vx: (Math.random() - 0.5) * 12,
            vy: -10 - Math.random() * 10,
            r: 3.6 + Math.random() * 2.4,
            color: '#E0F2FE',
            life: 0,
            maxLife: 1.4 + Math.random() * 0.7,
          });
        } else if (r < 0.84) {
          // Smooth elongated glacier water glints split into upper brook (below pine ridge) & lower valley river
          const isUpper = Math.random() < 0.30;
          this._spawnParticle({
            kind: 'river_glint',
            riverTheme: isUpper ? 'alpine_upper' : 'alpine_lower',
            x: isUpper ? 654 : 636,
            y: isUpper ? 132 : 420,
            vx: 0,
            vy: 0,
            riverT: Math.random() * 0.55,
            riverSpeed: isUpper ? 0.34 + Math.random() * 0.14 : 0.18 + Math.random() * 0.08,
            riverOffX: (Math.random() - 0.5) * (isUpper ? 10 : 14),
            r: 2.4 + Math.random() * 1.2,
            color: '#E0F7FA',
            life: 0,
            maxLife: isUpper ? 1.15 + Math.random() * 0.45 : 1.7 + Math.random() * 0.8,
          });
        } else {
          // High-peak gentle snow/cloud wisp
          this._spawnParticle({
            kind: 'mist',
            x: 340 + Math.random() * 440,
            y: -25 + Math.random() * 75,
            vx: 10 + Math.random() * 8,
            vy: (Math.random() - 0.5) * 2,
            r: 5 + Math.random() * 4,
            color: '#FFFFFF',
            life: 0,
            maxLife: 2.6 + Math.random() * 1.2,
          });
        }
      }
    }

    if (isFerrisMine) {
      this._particleAccum.ambient += dt;
      if (this._particleAccum.ambient >= 0.42) {
        this._particleAccum.ambient = 0;
        if (parkLightsOn) {
          this._spawnParticle({
            kind: 'sparkle',
            x: 115 + Math.random() * 280,
            y: 65 + Math.random() * 475,
            vx: (Math.random() - 0.5) * 8,
            vy: -7 - Math.random() * 8,
            r: 1.7 + Math.random() * 1.4,
            color: Math.random() > 0.35 ? '#FFF3B0' : '#FFE066',
            life: 0,
            maxLife: 1.8 + Math.random() * 1.3,
          });
        }
      }

      // 1b. Living Animated Sea Waves & Flowing Ferris River Glints (replaces weird dashed shoreline lines!)
      this._particleAccum.sea += dt;
      if (this._particleAccum.sea >= 0.24) {
        this._particleAccum.sea = 0;
        const zone = Math.random();
        if (zone < 0.58) {
          // Pick an open ocean zone (west sea, north/south edges, east sea, or the ocean strait x=505..552!)
          let wx, wy;
          const pick = Math.random();
          if (pick < 0.34) {
            // Open Ocean Strait between Ferris Island & Mountain Rock Island!
            wx = 508 + Math.random() * 42;
            wy = 35 + Math.random() * 630;
          } else if (pick < 0.54) {
            // Western Sea
            wx = 10 + Math.random() * 42;
            wy = 45 + Math.random() * 610;
          } else if (pick < 0.74) {
            // Northern & Southern Ocean margins
            wx = 70 + Math.random() * 860;
            wy = Math.random() < 0.5 ? 14 + Math.random() * 34 : 642 + Math.random() * 44;
          } else {
            // Eastern Sea
            wx = 950 + Math.random() * 40;
            wy = 45 + Math.random() * 610;
          }
          this._spawnParticle({
            kind: 'wave',
            x: wx,
            y: wy,
            vx: 6 + Math.random() * 7,
            vy: (Math.random() - 0.4) * 3,
            r: 8 + Math.random() * 7,
            color: Math.random() > 0.35 ? '#E0FBF8' : '#BAE6FD',
            life: 0,
            maxLife: 2.2 + Math.random() * 1.4,
          });
        } else {
          // Smooth flowing water shimmer gliding downstream along the long Ferris Island River!
          const startProgress = Math.random() * 0.75;
          this._spawnParticle({
            kind: 'river_glint',
            x: 400,
            y: 70,
            vx: 0,
            vy: 0,
            riverT: startProgress,
            riverSpeed: 0.14 + Math.random() * 0.06,
            riverOffX: (Math.random() - 0.5) * 18,
            r: 2.4 + Math.random() * 1.4,
            color: Math.random() > 0.3 ? '#E0FBF8' : '#B2F5EA',
            life: 0,
            maxLife: 1.9 + Math.random() * 0.9,
          });
        }
      }

      // 2. Fitting Dark Mountain Mine Particles (warm lantern embers, glowing ore/crystal glints & shaft mist!)
      this._particleAccum.mine += dt;
      if (this._particleAccum.mine >= 0.32) {
        this._particleAccum.mine = 0;
        const roll = Math.random();
        if (roll < 0.44) {
          // Warm amber lantern ember floating gently inside the dark cutaway mountain cavern
          this._spawnParticle({
            kind: 'ember',
            x: 625 + Math.random() * 270,
            y: 315 + Math.random() * 255,
            vx: (Math.random() - 0.5) * 7,
            vy: -9 - Math.random() * 10,
            r: 1.6 + Math.random() * 1.3,
            color: Math.random() > 0.4 ? '#FBBF24' : '#FB923C',
            life: 0,
            maxLife: 1.6 + Math.random() * 1.0,
          });
        } else if (roll < 0.80) {
          // Shimmering underground emerald / amethyst / sapphire / gold crystal glint
          const oreCols = ['#6EE7B7', '#C4B5FD', '#7DD3FC', '#FDE047'];
          this._spawnParticle({
            kind: 'crystal',
            x: 635 + Math.random() * 265,
            y: 310 + Math.random() * 265,
            vx: (Math.random() - 0.5) * 3.5,
            vy: -4.5 - Math.random() * 4.5,
            r: 2.5,
            color: oreCols[Math.floor(Math.random() * oreCols.length)],
            life: 0,
            maxLife: 1.3 + Math.random() * 0.8,
          });
        } else {
          // Gentle pale steam/mist wisp drifting up from the Mine Headframe shaft at (744, 152)
          this._spawnParticle({
            kind: 'mist',
            x: 744 + (Math.random() - 0.5) * 14,
            y: 152,
            vx: 5 + (Math.random() - 0.5) * 6,
            vy: -15 - Math.random() * 8,
            r: 3.4 + Math.random() * 1.8,
            color: '#CBD5E1',
            life: 0,
            maxLife: 1.8 + Math.random() * 0.8,
          });
        }
      }
    }

    // 3. Locomotive Chimney Steam Puffs & Charging Electric Sparks!
    this._particleAccum.steam += dt;
    if (this._particleAccum.steam >= 0.13) {
      this._particleAccum.steam = 0;
      for (const train of state.trains) {
        const rt = train.runtimeState;
        const tile = tiles.find((t) => t.id === rt.position?.tileId);
        if (!tile) continue;
        const lifted = evaluateLiftedTilePoint(
          tiles,
          tile,
          rt.position.entryPort,
          rt.position.exitPort,
          rt.position.progress,
          getLiftPerCmForTheme(this._lastTheme, this.mode)
        );
        const heading = train.type === 'coal_steam' ? lifted.angleDeg25D : rt.direction < 0 ? lifted.angleDeg25D + 180 : lifted.angleDeg25D;
        const rad = (heading * Math.PI) / 180;
        const chimneyDist = train.type === 'coal_steam' ? 13 : 10;
        const cx = lifted.x + (rt.visualOffset?.x || 0) + Math.cos(rad) * chimneyDist;
        const cy = lifted.y + (rt.visualOffset?.y || 0) + Math.sin(rad) * chimneyDist;

        if (train.features?.steam && (rt.steamMode === 'on' || rt.steamPuffing) && (rt.speed > 0 || rt.steamMode === 'on')) {
          this._spawnParticle({
            kind: 'steam',
            x: cx + (Math.random() - 0.5) * 3,
            y: cy - 3,
            vx: -Math.cos(rad) * 8 + (Math.random() - 0.5) * 7,
            vy: -18 - Math.random() * 12,
            r: 3.4 + Math.random() * 2.0,
            color: '#FFFFFF',
            life: 0,
            maxLife: 0.95 + Math.random() * 0.45,
          });
        } else if (rt.isCharging) {
          this._spawnParticle({
            kind: 'sparkle',
            x: lifted.x + (Math.random() - 0.5) * 20,
            y: lifted.y - 4,
            vx: (Math.random() - 0.5) * 14,
            vy: -22 - Math.random() * 12,
            r: 2.2,
            color: '#60A5FA',
            life: 0,
            maxLife: 0.65,
          });
        }
      }
    }

    // 4. Integrate & render active particles
    for (let i = this._particles.length - 1; i >= 0; i--) {
      const p = this._particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.el.remove();
        this._particles.splice(i, 1);
        continue;
      }
      const t = p.life / p.maxLife;
      if (p.kind === 'river_glint') {
        p.riverT = Math.min(1, p.riverT + p.riverSpeed * dt);
        const rt = p.riverT;
        let rx, ry;
        if (p.riverTheme === 'knight_north') {
          // Gentle organic drift across the Grand 10x7 Castle Lake (Burgsee)
          rx = 855 - rt * 730;
          ry = rt < 0.34
            ? 148 - Math.sin((rt / 0.34) * Math.PI) * 10
            : rt < 0.50
            ? 148 - ((rt - 0.34) / 0.16) * 46
            : rt < 0.68
            ? 102 + Math.sin(((rt - 0.50) / 0.18) * Math.PI) * 5
            : rt < 0.80
            ? 102 + ((rt - 0.68) / 0.12) * 38
            : 140 + Math.sin(((rt - 0.80) / 0.20) * Math.PI) * 8;
          ry += (p.riverOffX || 0) * 0.45;
        } else if (p.riverTheme === 'knight_south') {
          // Exact centerline of Grand 10x7 Knight Castle Far-Eastern & Far-Southern Meadow Brook
          rx = 975 - rt * 790;
          ry = rt < 0.24
            ? 150 + (rt / 0.24) * 488
            : 638 + Math.sin(rt * Math.PI * 2.2) * 8 + (rt > 0.80 ? ((rt - 0.80) / 0.20) * 48 : 0);
          ry += (p.riverOffX || 0) * 0.5;
        } else if (p.riverTheme === 'alpine_upper') {
          // Upper glacier brook emerging below pine ridge (y=126) into waterfall crest (y=248)
          ry = 126 + rt * 122;
          rx = 656 - rt * 6 + Math.sin(rt * Math.PI) * 5 + (p.riverOffX || 0);
        } else if (p.riverTheme === 'alpine_lower') {
          // Lower meandering valley river from waterfall plunge pool (y=414) under h_6_5 & footbridge (620,635)
          ry = 414 + rt * 302;
          if (rt < 0.20) {
            rx = 647 - (rt / 0.20) * 13;
          } else if (rt < 0.45) {
            rx = 634 + ((rt - 0.20) / 0.25) * 2;
          } else if (rt < 0.73) {
            rx = 636 - ((rt - 0.45) / 0.28) * 16;
          } else {
            rx = 620 - ((rt - 0.73) / 0.27) * 18;
          }
          rx += (p.riverOffX || 0) * 0.7;
        } else {
          // Exact centerline of the long North-to-South Ferris Island River!
          ry = 65 + rt * 555;
          rx = 400 + Math.sin(rt * Math.PI * 1.65) * 20 + rt * 28 + (p.riverOffX || 0);
        }
        const op = Math.sin(t * Math.PI) * 0.64;
        p.el.setAttribute('cx', rx.toFixed(1));
        p.el.setAttribute('cy', ry.toFixed(1));
        p.el.setAttribute('opacity', Math.max(0, op).toFixed(2));
        continue;
      }

      if (p.kind === 'wave') {
        p.x += p.vx * dt;
        p.y += p.vy * dt + Math.sin(p.life * 2.4 + i) * 1.5 * dt;
        const op = Math.sin(t * Math.PI) * 0.48;
        const sc = 0.78 + Math.sin(t * Math.PI) * 0.32;
        p.el.setAttribute('transform', `translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)}) scale(${sc.toFixed(2)})`);
        p.el.setAttribute('opacity', Math.max(0, op).toFixed(2));
        continue;
      }

      if (p.kind === 'firework' || p.kind === 'splash') {
        p.vy += 76 * dt;
      } else if (p.kind === 'ember') {
        p.vx += Math.sin(p.life * 4.5 + i) * 7 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.kind === 'steam' || p.kind === 'mist') {
        const curR = p.r * (1 + t * (p.kind === 'steam' ? 1.45 : 1.8));
        p.el.setAttribute('cx', p.x.toFixed(1));
        p.el.setAttribute('cy', p.y.toFixed(1));
        p.el.setAttribute('r', curR.toFixed(1));
        p.el.setAttribute('opacity', ((1 - t) * (p.kind === 'steam' ? 0.68 : 0.34)).toFixed(2));
      } else if (p.kind === 'crystal') {
        const op = Math.sin(t * Math.PI) * 0.85;
        const sc = 0.6 + Math.sin(t * Math.PI) * 0.55;
        p.el.setAttribute('transform', `translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)}) scale(${sc.toFixed(2)})`);
        p.el.setAttribute('opacity', Math.max(0, op).toFixed(2));
      } else {
        const op = p.kind === 'sparkle' || p.kind === 'ember' ? Math.sin(t * Math.PI) * 0.86 : 1 - t;
        p.el.setAttribute('cx', p.x.toFixed(1));
        p.el.setAttribute('cy', p.y.toFixed(1));
        p.el.setAttribute('opacity', Math.max(0, op).toFixed(2));
      }
    }
  }

  /**
   * Single Unified 3D Diorama Camera:
   * Combines gentle ambient tabletop sway, subtle cursor parallax, and responsive train-following
   * elevation/pan dynamics — alive and dimensional without needing a camera mode switch!
   */
  _update3DCameraSway(state, focusTrainPos, dt) {
    const wrap = document.getElementById('dashboard-3d-wrap');
    if (!wrap) return;

    // Keep map flat and rock-steady on touch devices / phones for precise taps & smooth scrolling
    const isTouchOrMobile =
      window.innerWidth <= 860 ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
    if (isTouchOrMobile) {
      wrap.style.transform = 'none';
      return;
    }

    const w = (state.track.gridWidth || 10) * TILE_SIZE;
    const h = (state.track.gridHeight || 7) * TILE_SIZE;
    const tSec = performance.now() / 1000;

    // 1. Gentle organic ambient tabletop diorama breathing sway
    const swayRx = Math.sin(tSec * 0.42) * 1.15;
    const swayRy = Math.sin(tSec * 0.29) * 1.85 + Math.cos(tSec * 0.17) * 0.65;
    const swayTx = Math.sin(tSec * 0.25) * 3.0;
    const swayTy = Math.cos(tSec * 0.33) * 2.2;

    // 2. Subtle pointer parallax when exploring the diorama
    const ptrX = this._pointerTarget.active ? this._pointerTarget.x : 0;
    const ptrY = this._pointerTarget.active ? this._pointerTarget.y : 0;

    // 3. Train-following height & motion lean
    let trainRx = 0;
    let trainRy = 0;
    let trainTx = 0;
    let trainTy = 0;
    let trainScale = 1.008;

    if (focusTrainPos && focusTrainPos.speed > 0) {
      const nx = (focusTrainPos.x / w - 0.5) * 2; // -1..+1
      const ny = (focusTrainPos.y / h - 0.5) * 2; // -1..+1
      const elevNorm = Math.max(-1, Math.min(1, focusTrainPos.e / 7)); // -0.57 (mine) .. +1 (sky bridge)
      trainRx = -ny * 2.2 + elevNorm * 2.4;
      trainRy = nx * 3.1;
      trainTx = -nx * 7.5;
      trainTy = -ny * 5.0;
      trainScale = 1.018 + Math.abs(elevNorm) * 0.014;
    }

    const targetRx = Math.max(1.5, Math.min(12.5, 6.2 + swayRx - ptrY * 2.4 + trainRx));
    const targetRy = Math.max(-6.5, Math.min(6.5, swayRy + ptrX * 3.4 + trainRy));
    const targetTx = Math.max(-14, Math.min(14, swayTx - ptrX * 5.5 + trainTx));
    const targetTy = Math.max(-10, Math.min(10, swayTy - ptrY * 4.0 + trainTy));
    const targetScale = trainScale;

    // Exponentially damped 60fps smoothing (zero jitter, zero CSS transition fight!)
    const alpha = 1 - Math.exp(-dt * 3.6);
    this._camState.rx += (targetRx - this._camState.rx) * alpha;
    this._camState.ry += (targetRy - this._camState.ry) * alpha;
    this._camState.tx += (targetTx - this._camState.tx) * alpha;
    this._camState.ty += (targetTy - this._camState.ty) * alpha;
    this._camState.scale += (targetScale - this._camState.scale) * alpha;

    wrap.style.transform =
      `translate3d(${this._camState.tx.toFixed(2)}px, ${this._camState.ty.toFixed(2)}px, 0) ` +
      `rotateX(${this._camState.rx.toFixed(2)}deg) rotateY(${this._camState.ry.toFixed(2)}deg) ` +
      `scale(${this._camState.scale.toFixed(4)})`;
  }

  triggerRfidPulse(tile) {
    if (!tile || !this.layers.effects) return;
    const liftPerCm = getLiftPerCmForTheme(this._lastTheme, this.mode);
    const elev = tile.type === 'overpass' ? (Number(tile.elevationCm) || 5) : (Number(tile.elevationCm) || 0);
    const cx = tile.x * TILE_SIZE + 50;
    const cy = tile.y * TILE_SIZE + 50 - elev * liftPerCm;

    const ring = document.createElementNS(SVG_NS, 'circle');
    ring.setAttribute('cx', String(cx));
    ring.setAttribute('cy', String(cy));
    ring.setAttribute('r', '11');
    ring.setAttribute('fill', 'none');
    ring.setAttribute('stroke', '#F2B705');
    ring.setAttribute('stroke-width', '5');
    ring.setAttribute('class', 'rfid-ripple');

    this.layers.effects.appendChild(ring);
    setTimeout(() => ring.remove(), 950);

    // Crossing the high Ferris Klappbrücke triggers a subtle celebratory firework burst over the Ferris Wheel!
    if (this.mode === 'dashboard' && this._lastTheme === 'ferris_mine' && tile.type === 'bridge') {
      this.launchFireworksBurst(cx, Math.max(48, cy - 58));
    }
  }

  setSelectedTile(tileId) {
    this.selectedTileId = tileId;
  }

  setSelectedScenery(sceneryId) {
    this.selectedSceneryId = sceneryId;
  }

  setHighlightedTile(tileId, durationMs = 2400) {
    this.highlightedTileId = tileId;
    if (durationMs > 0) {
      setTimeout(() => {
        if (this.highlightedTileId === tileId) this.highlightedTileId = null;
      }, durationMs);
    }
  }

  // ============================================================================
  // COMPACT 10x7 "FERRIS ISLAND & TIEFENMINE" ILLUSTRATED WORLD BACKDROP
  // ============================================================================

  _renderTerrainLayer(state, theme = 'ferris_mine') {
    if (theme === 'ferris_mine') {
      return this._renderFerrisMineBackdrop(state);
    }
    if (theme === 'christmas_living_room') {
      return this._renderChristmasLivingRoomBackdrop(state);
    }
    if (theme === 'pirate_island') {
      return this._renderPirateIslandBackdrop(state);
    }
    if (theme === 'knight_castle') {
      return this._renderKnightCastleBackdrop(state);
    }
    if (theme === 'alpine_hills') {
      return this._renderAlpineHillsBackdrop(state);
    }
    return this._renderMeadowBackdrop(state);
  }

  _renderMeadowBackdrop(state) {
    const w = (state.track.gridWidth || 10) * TILE_SIZE;
    const h = (state.track.gridHeight || 7) * TILE_SIZE;
    return `
      <g class="meadow-backdrop" pointer-events="none">
        <rect x="-1200" y="-1200" width="${w + 2400}" height="${h + 2400}" fill="#90BE6D"/>
        <ellipse cx="${w * 0.3}" cy="${h * 0.35}" rx="${w * 0.45}" ry="${h * 0.38}" fill="#A7C957" opacity="0.55"/>
        <ellipse cx="${w * 0.72}" cy="${h * 0.65}" rx="${w * 0.42}" ry="${h * 0.36}" fill="#84B85F" opacity="0.55"/>
      </g>
    `;
  }

  _renderPirateIslandBackdrop(state) {
    const w = (state.track.gridWidth || 11) * TILE_SIZE;
    const h = (state.track.gridHeight || 7) * TILE_SIZE;
    const sx = (w / 1100).toFixed(4);
    const sy = (h / 700).toFixed(4);
    return `
      <g class="pirate-island-backdrop" pointer-events="none">
        <defs>
          <linearGradient id="pi-ocean-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#064259"/>
            <stop offset="48%" stop-color="#086F92"/>
            <stop offset="100%" stop-color="#0A5E82"/>
          </linearGradient>
          <radialGradient id="pi-lagoon-glow" cx="59%" cy="50%" r="32%">
            <stop offset="0%" stop-color="#67E8F9" stop-opacity="0.90"/>
            <stop offset="56%" stop-color="#22D3EE" stop-opacity="0.54"/>
            <stop offset="100%" stop-color="#0891B2" stop-opacity="0"/>
          </radialGradient>
          <radialGradient id="pi-sand-grad" cx="50%" cy="50%" r="55%">
            <stop offset="0%" stop-color="#FEF6D6"/>
            <stop offset="68%" stop-color="#F2D794"/>
            <stop offset="100%" stop-color="#D4A64E"/>
          </radialGradient>
        </defs>
        <rect x="-1200" y="-1200" width="3500" height="3100" fill="url(#pi-ocean-grad)"/>
        <g transform="scale(${sx}, ${sy})">
          <!-- Faint Nautical Map Rhumb Lines -->
          <g stroke="#FEF3C7" stroke-width="1" stroke-dasharray="6 8" opacity="0.14">
            <line x1="88" y1="622" x2="1120" y2="120"/>
            <line x1="88" y1="622" x2="1100" y2="520"/>
            <line x1="88" y1="622" x2="360" y2="0"/>
          </g>
          <!-- 4 Concentric Bathymetry Ocean-to-Lagoon Shelves & Coral Reef Shoals -->
          <ellipse cx="645" cy="355" rx="295" ry="275" fill="#0E8FB3" opacity="0.46"/>
          <ellipse cx="645" cy="355" rx="220" ry="215" fill="url(#pi-lagoon-glow)"/>
          <ellipse cx="598" cy="242" rx="44" ry="22" fill="#06B6D4" opacity="0.40"/>
          <ellipse cx="688" cy="462" rx="48" ry="22" fill="#06B6D4" opacity="0.36"/>
          <circle cx="590" cy="248" r="5" fill="#F472B6" opacity="0.52"/>
          <circle cx="602" cy="238" r="4" fill="#FACC15" opacity="0.52"/>
          <circle cx="704" cy="458" r="5.5" fill="#FB923C" opacity="0.50"/>

          <!-- MAIN WESTERN SECLUDED KARST ISLAND: Shallow Halo -> White-Sand Karst Coves -> Limestone Cliff Risers -> Jungle Terraces -->
          <path d="M24,132 Q112,38 334,42 Q522,38 612,126 Q538,242 542,350 Q536,464 600,564 Q518,664 316,658 Q74,648 34,524 Q4,332 24,132 Z"
                fill="#A5F3FC" opacity="0.44"/>
          <path d="M40,144 Q124,52 332,58 Q506,54 584,138 Q518,246 522,350 Q518,458 576,548 Q498,644 316,638 Q92,628 52,512 Q22,332 40,144 Z"
                fill="#FFFFFF" opacity="0.40" class="surf-pulse"/>
          <!-- Sculpted White-Sand Karst Pocket Beaches (SW Beach & Hidden Southern Cove) -->
          <path d="M56,158 Q134,70 330,74 Q492,70 562,148 Q504,250 508,350 Q502,452 560,536 Q486,626 314,622 Q104,612 68,504 Q38,332 56,158 Z"
                fill="#C89B49" stroke="#9C712A" stroke-width="2.2"/>
          <path d="M62,164 Q138,78 330,82 Q486,78 552,154 Q496,252 500,350 Q494,450 550,528 Q480,618 312,614 Q112,604 76,498 Q46,332 62,164 Z"
                fill="url(#pi-sand-grad)"/>
          <!-- Hidden Southern Karst Cove Beach Sandbar -->
          <ellipse cx="600" cy="604" rx="145" ry="48" fill="#A5F3FC" opacity="0.38"/>
          <ellipse cx="600" cy="606" rx="122" ry="38" fill="#F2D794" stroke="#C29B3F" stroke-width="2"/>
          <ellipse cx="600" cy="602" rx="94" ry="26" fill="#FEF6D6" opacity="0.72"/>

          <!-- Multi-Tiered Pale-Limestone Karst Cliff Plateau beneath Central Snaking Jungle Massif -->
          <path d="M108,214 Q168,128 334,126 Q522,126 604,198 Q568,266 534,344 Q504,424 476,478 Q426,536 306,534 Q152,530 112,462 Q86,334 108,214 Z"
                fill="#64748B" stroke="#1B314C" stroke-width="2.4"/>
          <path d="M110,196 Q170,112 334,110 Q518,110 598,180 Q562,250 528,328 Q498,408 470,462 Q420,518 304,516 Q150,512 114,446 Q90,318 110,196 Z"
                fill="#94A3B8" stroke="#1B314C" stroke-width="2.1"/>
          <!-- Vertical Karst Striations along Cliff Risers -->
          <g stroke="#334155" stroke-width="1.6" opacity="0.45">
            <line x1="158" y1="468" x2="158" y2="500"/>
            <line x1="224" y1="498" x2="224" y2="528"/>
            <line x1="348" y1="502" x2="348" y2="532"/>
            <line x1="430" y1="478" x2="430" y2="510"/>
            <line x1="510" y1="358" x2="510" y2="394"/>
            <line x1="556" y1="242" x2="556" y2="278"/>
          </g>
          <!-- Stepped Lush Emerald Jungle Foliage Ledges -->
          <path d="M116,184 Q174,104 334,102 Q512,102 588,172 Q552,240 520,318 Q490,396 462,448 Q414,504 302,502 Q154,498 120,432 Q98,308 116,184 Z"
                fill="#2D8A4E" stroke="#1B314C" stroke-width="2"/>
          <path d="M158,208 Q228,142 384,148 Q514,162 496,262 Q472,380 398,426 Q256,456 172,386 Z"
                fill="#40A85E" opacity="0.88"/>
          <path d="M210,224 Q286,178 408,196 Q456,238 430,334 Q396,390 296,388 Q210,364 210,224 Z"
                fill="#5BC46E" opacity="0.62"/>
          <!-- Warm Sandy Jungle Path connecting Treehouse Hills & Tavern -->
          <path d="M188,284 Q276,338 358,362 Q434,386 486,360" fill="none" stroke="#E4CE9F" stroke-width="14" stroke-linecap="round" opacity="0.72"/>

          <!-- Coastal Reed Tufts -->
          <g stroke="#B89138" stroke-width="2.2" stroke-linecap="round">
            <path d="M102,482 L96,466 M106,482 L106,464 M110,482 L116,468"/>
            <path d="M466,432 L462,418 M470,432 L472,416 M474,432 L480,420"/>
          </g>

          <!-- Clean Wooden Harbor Wharf & Boardwalk Pier at Lagoon Shoreline (ZERO creek crossing it!) -->
          <g>
            <rect x="478" y="348" width="90" height="24" rx="3" fill="#8B5A2B" stroke="#1B314C" stroke-width="2"/>
            <path d="M498,348 L498,372 M518,348 L518,372 M538,348 L538,372 M554,348 L554,372" stroke="#5C3A21" stroke-width="2"/>
            <circle cx="562" cy="347" r="4.2" fill="#5C3A21" stroke="#1B314C" stroke-width="1.4"/>
            <circle cx="562" cy="373" r="4.2" fill="#5C3A21" stroke="#1B314C" stroke-width="1.4"/>
            <rect x="502" y="352" width="11" height="9" rx="1.5" fill="#B45309" stroke="#1B314C" stroke-width="1.2"/>
            <circle cx="528" cy="357" r="4.5" fill="#7D4E32" stroke="#1B314C" stroke-width="1.2"/>
          </g>

          <!-- Beached Wooden Rowboat & Oars on SW White-Sand Karst Cove -->
          <g transform="translate(154, 566) rotate(-18)">
            <ellipse cx="0" cy="0" rx="22" ry="9" fill="#8C5A3C" stroke="#1B314C" stroke-width="1.8"/>
            <ellipse cx="0" cy="0" rx="16" ry="5.8" fill="#5C3A21"/>
            <line x1="-6" y1="-5" x2="-6" y2="5" stroke="#B87A44" stroke-width="2.2"/>
            <line x1="6" y1="-5" x2="6" y2="5" stroke="#B87A44" stroke-width="2.2"/>
          </g>

          <!-- EASTERN SKULL-KARST RIDGE & TREASURE COVE (Bathymetry + White-Sand Cove + Limestone Cliffs) -->
          <path d="M726,118 Q868,42 1048,108 Q1098,268 1078,494 Q1048,634 868,640 Q736,622 722,498 Q760,320 726,118 Z"
                fill="#A5F3FC" opacity="0.44"/>
          <path d="M742,130 Q870,60 1034,118 Q1082,270 1064,484 Q1038,622 868,628 Q748,610 734,492 Q772,320 742,130 Z"
                fill="#FFFFFF" opacity="0.38" class="surf-pulse"/>
          <path d="M758,144 Q874,80 1018,138 Q1062,274 1046,476 Q1022,598 868,602 Q766,588 754,478 Q788,320 758,144 Z"
                fill="url(#pi-sand-grad)" stroke="#B88830" stroke-width="2.4"/>
          <!-- East Limestone Karst Ridge Plateau -->
          <path d="M792,190 Q878,128 984,174 Q1022,286 1006,458 Q986,546 870,550 Q802,538 784,454 Q818,322 792,190 Z"
                fill="#64748B" stroke="#1B314C" stroke-width="2.2"/>
          <path d="M794,176 Q878,116 984,162 Q1022,274 1006,446 Q986,534 870,538 Q802,526 784,442 Q818,310 794,176 Z"
                fill="#94A3B8" stroke="#1B314C" stroke-width="1.9"/>
          <path d="M802,166 Q880,108 980,154 Q1016,264 1000,436 Q980,522 868,526 Q806,514 790,432 Q822,300 802,166 Z"
                fill="#2D8A4E" stroke="#1B314C" stroke-width="2"/>
          <path d="M826,184 Q888,138 968,174 Q992,262 980,398 Q958,476 874,478 Q824,462 814,386 Z"
                fill="#40A85E" opacity="0.82"/>

          <!-- Dotted Red Treasure Map Trail leading to the Red X under Treasure Chest (8,4) -->
          <path d="M770,384 Q810,404 830,438 Q842,462 838,484" fill="none" stroke="#DC2626" stroke-width="4.2" stroke-dasharray="9 9" stroke-linecap="round" opacity="0.88"/>
          <g transform="translate(838, 492)">
            <line x1="-16" y1="-14" x2="16" y2="14" stroke="#DC2626" stroke-width="6" stroke-linecap="round"/>
            <line x1="16" y1="-14" x2="-16" y2="14" stroke="#DC2626" stroke-width="6" stroke-linecap="round"/>
            <line x1="-16" y1="-14" x2="16" y2="14" stroke="#FEF08A" stroke-width="1.8" stroke-linecap="round" opacity="0.5"/>
          </g>

          <!-- Half-Buried Shipwreck Hull & Ribs in Open Southern Reef Shallows -->
          <g transform="translate(620, 560) rotate(-14)" opacity="0.82">
            <path d="M-26,8 Q0,-12 26,8 Z" fill="#4A2D19" stroke="#1B314C" stroke-width="1.6"/>
            <path d="M-15,4 L-13,-10 M-4,0 L-4,-14 M8,0 L10,-13 M17,4 L21,-8" stroke="#7D4E32" stroke-width="3" stroke-linecap="round"/>
          </g>

          <!-- Ornate Nautical Compass Rose in SW Corner -->
          <g transform="translate(88, 622)" opacity="0.72">
            <circle cx="0" cy="0" r="32" fill="#0B5F7A" fill-opacity="0.4" stroke="#FEF3C7" stroke-width="2.2"/>
            <polygon points="0,-34 7,-7 0,0 -7,-7" fill="#DC2626"/>
            <polygon points="0,34 7,7 0,0 -7,7" fill="#FEF3C7"/>
            <polygon points="34,0 7,7 0,0 7,-7" fill="#E2E8F0"/>
            <polygon points="-34,0 -7,7 0,0 -7,-7" fill="#E2E8F0"/>
            <text x="0" y="-39" text-anchor="middle" font-family="Fredoka, sans-serif" font-size="13" fill="#FEF3C7">N</text>
          </g>
        </g>
      </g>
    `;
  }

  _renderKnightCastleBackdrop(state) {
    const w = (state.track.gridWidth || 10) * TILE_SIZE;
    const h = (state.track.gridHeight || 7) * TILE_SIZE;
    const sx = (w / 1000).toFixed(4);
    const sy = (h / 700).toFixed(4);
    return `
      <g class="knight-castle-backdrop" pointer-events="none">
        <rect x="-1200" y="-1200" width="3400" height="3100" fill="#659B4D"/>
        <g transform="scale(${sx}, ${sy})">
          <!-- Rolling Medieval Countryside Hills -->
          <ellipse cx="140" cy="600" rx="280" ry="175" fill="#7AB35A" opacity="0.78"/>
          <ellipse cx="890" cy="120" rx="280" ry="170" fill="#52883E" opacity="0.72"/>
          <ellipse cx="860" cy="610" rx="230" ry="150" fill="#75AD55" opacity="0.65"/>

          <!-- Golden Plowed Wheat Field rows around the Windmill (0,4) -->
          <path d="M-24,398 Q64,376 150,412 Q166,468 96,496 Q10,506 -24,458 Z" fill="#EAB308" stroke="#A16207" stroke-width="2.4" opacity="0.82"/>
          <path d="M-6,418 L138,418 M-10,436 L144,436 M-4,454 L136,454 M4,472 L122,472" stroke="#CA8A04" stroke-width="2.4" stroke-dasharray="14 8" opacity="0.8"/>

          <!-- NW Lakeside Windmill Wheat Patch (0,2) -->
          <path d="M-16,226 Q28,208 82,224 Q94,256 76,282 Q24,296 -14,274 Z" fill="#EAB308" stroke="#A16207" stroke-width="2" opacity="0.78"/>
          <path d="M-4,242 L74,242 M-6,258 L80,258 M2,272 L68,272" stroke="#CA8A04" stroke-width="2" stroke-dasharray="11 7" opacity="0.75"/>

          <!-- SE Bakery Windmill Wheat Patch (9,5) -->
          <path d="M842,534 Q892,516 942,532 Q954,562 938,588 Q886,600 844,580 Z" fill="#EAB308" stroke="#A16207" stroke-width="2" opacity="0.78"/>
          <path d="M854,548 L932,548 M852,564 L938,564 M862,578 L924,578" stroke="#CA8A04" stroke-width="2" stroke-dasharray="11 7" opacity="0.75"/>

          <!-- Playmobil Kitchen Garden cleanly on dry western lawn (14, 488) -->
          <g transform="translate(14, 488)">
            <rect x="0" y="0" width="84" height="62" rx="10" fill="#8B6F4E" stroke="#5C3A21" stroke-width="2.2"/>
            <g fill="#22C55E" stroke="#14532D" stroke-width="1.1">
              <circle cx="16" cy="16" r="5.5"/><circle cx="32" cy="16" r="5.5"/><circle cx="48" cy="16" r="5.5"/>
              <circle cx="16" cy="31" r="5.5"/><circle cx="32" cy="31" r="5.5"/><circle cx="48" cy="31" r="5.5"/>
              <circle cx="16" cy="46" r="5"/><circle cx="32" cy="46" r="5"/><circle cx="48" cy="46" r="5"/>
            </g>
            <!-- Cute Stone Wishing Well -->
            <ellipse cx="68" cy="31" rx="7.5" ry="5.5" fill="#94A3B8" stroke="#1B314C" stroke-width="1.4"/>
            <ellipse cx="68" cy="31" rx="4.2" ry="2.8" fill="#0EA5E9"/>
          </g>

          <!-- Wooden Ox-Cart & Barrels beside the Royal Approach Road -->
          <g transform="translate(222, 594)">
            <rect x="-18" y="-9" width="34" height="17" rx="3" fill="#8C5A3C" stroke="#1B314C" stroke-width="1.6"/>
            <circle cx="-10" cy="9" r="5" fill="#5C3A21" stroke="#1B314C" stroke-width="1.3"/>
            <circle cx="8" cy="9" r="5" fill="#5C3A21" stroke="#1B314C" stroke-width="1.3"/>
            <circle cx="-6" cy="-2" r="4" fill="#A16207"/><circle cx="4" cy="-2" r="4" fill="#CA8A04"/>
          </g>

          <!-- Royal Gray Cobblestone Approach Road straight into burgtor at (3,5) -->
          <path d="M304,536 L288,722 L412,722 L396,536 Z" fill="#94A3B8" stroke="#475569" stroke-width="2.5"/>
          <path d="M316,562 L384,562 M310,594 L390,594 M300,686 L400,686" stroke="#64748B" stroke-width="2" stroke-dasharray="14 8" opacity="0.65"/>

          <!-- MASSIVE DOUBLE-RING GRAY-BRICK CASTLE ACROPOLIS (x=126..882, y=118..558) -->
          <path d="M126,158 Q250,118 500,120 Q750,118 878,158 Q914,330 882,508 Q740,564 500,558 Q260,564 122,508 Q92,330 126,158 Z"
                fill="#475569" stroke="#1B314C" stroke-width="3.2"/>
          <path d="M138,144 Q256,110 500,112 Q744,110 866,144 Q898,322 868,494 Q734,544 500,538 Q266,544 136,494 Q108,322 138,144 Z"
                fill="#7C8A9B" stroke="#1B314C" stroke-width="2.8"/>
          <path d="M158,162 Q272,130 500,132 Q728,130 846,162 Q874,322 846,478 Q720,520 500,516 Q280,520 158,478 Q132,322 158,162 Z"
                fill="#64748B" stroke="#475569" stroke-width="2.4"/>

          <!-- Paved Gray Cobblestone Castle Courtyard Bailey & Flagstone Courses -->
          <path d="M196,196 Q336,164 500,166 Q664,164 804,196 Q832,328 802,468 Q662,504 500,500 Q338,504 198,468 Q170,328 196,196 Z"
                fill="#94A3B8" stroke="#475569" stroke-width="3"/>
          <path d="M214,224 L786,224 M206,262 L794,262 M200,300 L800,300 M198,338 L802,338 M202,376 L798,376 M208,414 L792,414 M222,452 L778,452" stroke="#64748B" stroke-width="1.8" stroke-dasharray="14 10" opacity="0.68"/>
          <path d="M300,192 L300,480 M400,174 L400,494 M500,170 L500,498 M600,174 L600,494 M700,192 L700,480" stroke="#CBD5E1" stroke-width="1.4" stroke-dasharray="6 22" opacity="0.38"/>

          <!-- Royal Jousting Tournament Arena (Turnierplatz) in Courtyard -->
          <rect x="372" y="388" width="248" height="52" rx="14" fill="#EFE4CE" stroke="#B6874A" stroke-width="2.4"/>
          <line x1="388" y1="414" x2="604" y2="414" stroke="#7D4E32" stroke-width="4.5" stroke-linecap="round"/>
          <polygon points="390,394 404,400 390,406" fill="#DC2626"/>
          <polygon points="602,394 588,400 602,406" fill="#1D4ED8"/>
          <rect x="476" y="378" width="40" height="10" rx="3" fill="#D9483B" stroke="#1B314C" stroke-width="1.3"/>
        </g>
      </g>
    `;
  }

  _renderAlpineHillsBackdrop(state) {
    const w = (state.track.gridWidth || 10) * TILE_SIZE;
    const h = (state.track.gridHeight || 7) * TILE_SIZE;
    const sx = (w / 1000).toFixed(4);
    const sy = (h / 700).toFixed(4);
    return `
      <g class="alpine-hills-backdrop" pointer-events="none">
        <rect x="-1200" y="-1200" width="3400" height="3100" fill="#468551"/>
        <g transform="scale(${sx}, ${sy})">
          <!-- 5 Sculpted 3D Duplo/Miniature Topographic Hill Terraces with Cliff Risers! -->
          <!-- Terrace 1: Broad sunlit emerald valley meadow -->
          <ellipse cx="500" cy="370" rx="565" ry="345" fill="#529E5B"/>
          <!-- Terrace 2: Lower limestone riser & rolling foothill bench -->
          <path d="M90,342 Q260,150 560,144 Q860,146 955,340 Q940,468 790,486 Q500,498 200,482 Q98,464 90,342 Z"
                fill="#8B7D6B" stroke="#1B314C" stroke-width="2" opacity="0.65"/>
          <path d="M90,326 Q260,136 560,130 Q860,132 955,326 Q940,452 790,470 Q500,482 200,466 Q98,448 90,326 Z"
                fill="#63B469"/>
          <!-- Terrace 3: Mid alpine scree & upper meadow riser -->
          <path d="M240,262 Q430,118 680,122 Q860,140 905,270 Q880,350 740,368 Q500,378 290,358 Q232,334 240,262 Z"
                fill="#64748B" opacity="0.68"/>
          <path d="M240,248 Q430,104 680,108 Q860,126 905,256 Q880,334 740,352 Q500,362 290,342 Q232,318 240,248 Z"
                fill="#76C275"/>
          <!-- Terrace 4: High rocky dolomite ridge under the +10.5 cm northern rail -->
          <ellipse cx="610" cy="194" rx="280" ry="118" fill="#7D9384" opacity="0.62"/>
          <ellipse cx="640" cy="176" rx="190" ry="80" fill="#94A3B8" opacity="0.45"/>

          <!-- Upper shadowed rocky gorge tucked below pine ridge (ends cleanly at waterfall crest) -->
          <path d="M634,116 Q656,108 678,116 C688,144 694,186 688,228 Q686,248 682,262 L620,262 Q616,248 616,228 C614,186 622,144 634,116 Z"
                fill="#2D3A4B" opacity="0.72"/>
          <path d="M642,118 Q656,112 670,118 C678,144 684,186 680,226 Q678,246 674,262 L628,262 Q624,246 624,226 C622,186 630,144 642,118 Z"
                fill="#3E4E61" opacity="0.64"/>

          <!-- Lower meandering valley riverbed depression from plunge pool under h_6_5 & footbridge -->
          <path d="M604,404 Q650,388 694,404 C684,432 672,450 668,474 C666,500 674,530 672,556 C670,588 660,614 654,640 C648,670 642,700 636,730 L568,730 C574,700 580,670 586,640 C592,614 600,588 601,556 C602,530 594,500 598,474 C601,450 608,430 604,404 Z"
                fill="#2D3A4B" opacity="0.62"/>
          <path d="M614,406 Q650,392 686,406 C676,432 664,450 661,474 C658,500 666,530 664,556 C662,588 652,614 647,640 C641,670 635,700 629,730 L575,730 C581,700 587,670 593,640 C598,614 606,588 607,556 C608,530 600,500 604,474 C607,450 616,430 614,406 Z"
                fill="#3E4E61" opacity="0.54"/>

          <!-- Winding Switchback Hiking Trail, Timber Logs & Dry-Stone Pasture Wall -->
          <path d="M168,510 Q280,456 382,488 Q490,520 558,472 Q650,418 766,464 Q832,488 866,440"
                fill="none" stroke="#DEC596" stroke-width="15" stroke-linecap="round" opacity="0.78"/>
          <path d="M210,398 Q266,386 320,396" fill="none" stroke="#94A3B8" stroke-width="6" stroke-dasharray="10 4" stroke-linecap="round"/>
          <!-- Stacked Timber Logs beside the forest -->
          <g transform="translate(154, 412)">
            <circle cx="0" cy="0" r="4.5" fill="#92400E" stroke="#451A03" stroke-width="1.2"/>
            <circle cx="9" cy="0" r="4.5" fill="#B45309" stroke="#451A03" stroke-width="1.2"/>
            <circle cx="4.5" cy="-7" r="4.5" fill="#78350F" stroke="#451A03" stroke-width="1.2"/>
          </g>
          <!-- Grazing Brown-and-White Alpine Cows -->
          <g transform="translate(362, 412)">
            <ellipse cx="0" cy="0" rx="8" ry="4.5" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.2"/>
            <ellipse cx="-2" cy="0" rx="3.2" ry="2.6" fill="#7D4E32"/>
            <circle cx="7" cy="-1.5" r="2.2" fill="#FFFDF8" stroke="#1B314C" stroke-width="1"/>
          </g>
          <g transform="translate(492, 434)">
            <ellipse cx="0" cy="0" rx="7.5" ry="4.2" fill="#8C5A3C" stroke="#1B314C" stroke-width="1.2"/>
            <circle cx="-6.5" cy="-1" r="2.1" fill="#FFFDF8" stroke="#1B314C" stroke-width="1"/>
          </g>
        </g>
      </g>
    `;
  }

  _renderChristmasLivingRoomBackdrop() {
    const cx = 500;
    const cy = 365;

    // Warm natural-oak parquet plank floor extending far past the viewBox so wide screens show zero edges!
    let planks = '';
    for (let y = -1600; y <= 2600; y += 46) {
      planks += `<line x1="-1600" y1="${y}" x2="2600" y2="${y}" stroke="#A68255" stroke-width="1.25" opacity="0.28"/>`;
      const rowOffset = (Math.abs(Math.round(y / 46)) % 2) * 75;
      for (let x = -1600 + rowOffset; x <= 2600; x += 150) {
        planks += `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 46}" stroke="#A68255" stroke-width="1.0" opacity="0.22"/>`;
      }
    }

    return `
      <g class="christmas-living-room-backdrop" pointer-events="none">
        <defs>
          <linearGradient id="xmas-floor-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#E8D5B7"/>
            <stop offset="52%" stop-color="#D9BE96"/>
            <stop offset="100%" stop-color="#C9AA7D"/>
          </linearGradient>
          <radialGradient id="xmas-rug-grad" cx="50%" cy="50%" r="52%">
            <stop offset="0%" stop-color="#F7F2E8"/>
            <stop offset="72%" stop-color="#EFE6D5"/>
            <stop offset="100%" stop-color="#E2D4BC"/>
          </radialGradient>
          <radialGradient id="xmas-tree-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#F6DC88" stop-opacity="0.44"/>
            <stop offset="55%" stop-color="#D4AF37" stop-opacity="0.16"/>
            <stop offset="100%" stop-color="#D4AF37" stop-opacity="0"/>
          </radialGradient>
        </defs>

        <!-- Full-Bleed Natural-Oak Living Room Parquet Floor (edge-to-edge on all displays) -->
        <rect x="-1600" y="-1600" width="4200" height="4200" fill="url(#xmas-floor-grad)"/>
        ${planks}

        <!-- Single Large Circular Woven Cream-Beige Living Room Rug centered under the Christmas Tree -->
        <ellipse cx="${cx + 3}" cy="${cy + 6}" rx="268" ry="228" fill="#3B2918" opacity="0.16"/>
        <ellipse cx="${cx}" cy="${cy}" rx="264" ry="224" fill="url(#xmas-rug-grad)" stroke="#C6B290" stroke-width="2.6"/>
        <ellipse cx="${cx}" cy="${cy}" rx="248" ry="209" fill="none" stroke="#D4AF37" stroke-width="2.2" stroke-dasharray="10 5" opacity="0.72"/>
        <ellipse cx="${cx}" cy="${cy}" rx="220" ry="185" fill="none" stroke="#DFD2BC" stroke-width="1.4" opacity="0.75"/>
        <ellipse cx="${cx}" cy="${cy}" rx="176" ry="148" fill="none" stroke="#DFD2BC" stroke-width="1.2" opacity="0.65"/>

        <!-- Soft Warm Golden Ambient Glow around the Center Christmas Tree -->
        <ellipse cx="${cx}" cy="${cy}" rx="225" ry="192" fill="url(#xmas-tree-glow)"/>
      </g>
    `;
  }

  _renderChristmasLivingRoomBackLandmarks() {
    // Realistic directional cast tree shadow on the floor rug anchored directly below trunk base (500, 425)
    return `
      <g class="christmas-tree-ground-shadow" pointer-events="none">
        <ellipse cx="562" cy="432" rx="220" ry="60" transform="rotate(-10 562 432)" fill="#24160A" opacity="0.23" filter="url(#soft-blur-bb)"/>
        <ellipse cx="532" cy="436" rx="166" ry="45" transform="rotate(-6 532 436)" fill="#1A1008" opacity="0.25" filter="url(#soft-blur-bb)"/>
        <ellipse cx="500" cy="438" rx="88" ry="25" fill="#130B05" opacity="0.34"/>
      </g>
    `;
  }

  _renderFerrisMineBackdrop(state) {
    const w = (state.track.gridWidth || 10) * TILE_SIZE;
    const h = (state.track.gridHeight || 7) * TILE_SIZE;
    const sx = (w / 1000).toFixed(4);
    const sy = (h / 700).toFixed(4);

    // Warm amusement park lamp posts along Wonder Bay promenade & midway
    const lamps = [
      [182, 588], [296, 588], [386, 588],
      [184, 386], [376, 386], [182, 286], [372, 294],
    ];
    const lampsHtml = lamps
      .map(
        ([lx, ly], i) => `
        <g transform="translate(${lx}, ${ly})">
          <line x1="0" y1="0" x2="0" y2="-13" stroke="#1B314C" stroke-width="2.1" stroke-linecap="round"/>
          <circle cx="0" cy="-15" r="9.5" fill="#FFE066" opacity="0.30" class="park-light-bulb ${i % 2 ? 'fairy-twinkle-a' : 'fairy-twinkle-b'}"/>
          <circle cx="0" cy="-15" r="3" fill="#FFF9C4" stroke="#1B314C" stroke-width="1.1" class="park-light-bulb"/>
        </g>`
      )
      .join('');

    // Festive colorful carnival string-light garlands draped across Ferris Island Midway!
    const stringGarlands = [
      { x1: 184, y1: 282, x2: 372, y2: 290, sag: 12 },
      { x1: 184, y1: 382, x2: 376, y2: 382, sag: 10 },
      { x1: 296, y1: 582, x2: 386, y2: 582, sag: 8 },
    ];
    const bulbCols = ['#FF595E', '#FFCA3A', '#38BDF8', '#FF85A1', '#8AC926', '#FFF9C4'];
    const garlandsHtml = stringGarlands
      .map((g, gi) => {
        const mx = (g.x1 + g.x2) / 2;
        const my = (g.y1 + g.y2) / 2 + g.sag;
        let bulbs = '';
        for (let i = 1; i <= 6; i++) {
          const t = i / 7;
          const inv = 1 - t;
          const bx = inv * inv * g.x1 + 2 * inv * t * mx + t * t * g.x2;
          const by = inv * inv * g.y1 + 2 * inv * t * my + t * t * g.y2;
          const col = bulbCols[(i + gi * 2) % bulbCols.length];
          bulbs += `<circle cx="${bx.toFixed(1)}" cy="${(by + 2.2).toFixed(1)}" r="2.7" fill="${col}" stroke="#1B314C" stroke-width="0.8" class="park-light-bulb ${i % 2 ? 'fairy-twinkle-a' : 'fairy-twinkle-b'}"/>`;
        }
        return `
          <path d="M ${g.x1},${g.y1} Q ${mx.toFixed(1)},${my.toFixed(1)} ${g.x2},${g.y2}" fill="none" stroke="#1B314C" stroke-width="1.2" opacity="0.65"/>
          ${bulbs}
        `;
      })
      .join('');

    // Helper for small manicured beach palm trees firmly rooted on solid island sand
    const beachPalm = (x, y, scale = 0.72) => `
      <g transform="translate(${x}, ${y}) scale(${scale})">
        <ellipse cx="0" cy="4" rx="14" ry="5" fill="#7A5635" opacity="0.34"/>
        <g class="forest-sway">
          <path d="M 0,4 Q -4,-12 -7,-26" fill="none" stroke="#8C5A3C" stroke-width="5.2" stroke-linecap="round"/>
          <path d="M -7,-26 Q -22,-31 -25,-20 M -7,-26 Q -14,-41 -2,-43 M -7,-26 Q 9,-39 12,-25 M -7,-26 Q 4,-22 9,-13"
                fill="none" stroke="#2FB36D" stroke-width="5.5" stroke-linecap="round"/>
          <path d="M -7,-26 Q -19,-30 -22,-21 M -7,-26 Q 6,-36 9,-26" fill="none" stroke="#86EFAC" stroke-width="1.8" stroke-linecap="round"/>
        </g>
      </g>
    `;

    // Helper for glowing subterranean crystal & ore clusters inside Mountain Rock Island!
    const oreCluster = (x, y, glowId, mainCol, hiCol, scale = 1) => `
      <g transform="translate(${x}, ${y}) scale(${scale})">
        <circle cx="0" cy="0" r="22" fill="url(#${glowId})" class="crystal-shimmer"/>
        <polygon points="-10,7 -4,-12 3,6" fill="${mainCol}" stroke="#111827" stroke-width="1.3" stroke-linejoin="round" class="crystal-shimmer"/>
        <polygon points="-1,8 7,-9 12,7" fill="${hiCol}" stroke="#111827" stroke-width="1.2" stroke-linejoin="round" class="crystal-shimmer"/>
        <polygon points="-13,8 -9,-4 -5,8" fill="${hiCol}" stroke="#111827" stroke-width="1.1" opacity="0.85"/>
      </g>
    `;

    // Helper for warm glowing lantern light pools on the dark mine cavern floor
    const mineLanternPool = (x, y, r = 34) =>
      `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#mine-glow)" opacity="0.65" class="mine-lantern-glow"/>`;

    // Helpers for lush Amusement Park leafy trees, flowering shrubs, benches & festive balloon clusters!
    const parkTree = (x, y, s = 1, tint = '#34A853', hi = '#74DC7E') => `
      <g transform="translate(${x}, ${y}) scale(${s})">
        <ellipse cx="2" cy="11" rx="13" ry="5" fill="#132338" opacity="0.22"/>
        <rect x="-2.4" y="0" width="4.8" height="11" rx="1.5" fill="#7D4E32" stroke="#1B314C" stroke-width="1.3"/>
        <circle cx="-6" cy="-4" r="7.5" fill="${tint}" stroke="#1B314C" stroke-width="1.4"/>
        <circle cx="6" cy="-3.5" r="7.2" fill="${tint}" stroke="#1B314C" stroke-width="1.4"/>
        <circle cx="0" cy="-9.5" r="8.6" fill="${tint}" stroke="#1B314C" stroke-width="1.4"/>
        <circle cx="-2" cy="-11.5" r="4.8" fill="${hi}" opacity="0.72"/>
        <circle cx="4.5" cy="-5.5" r="3.2" fill="${hi}" opacity="0.55"/>
      </g>
    `;
    const parkPine = (x, y, s = 1) => `
      <g transform="translate(${x}, ${y}) scale(${s})">
        <ellipse cx="1.5" cy="11" rx="10" ry="4" fill="#132338" opacity="0.22"/>
        <rect x="-2" y="2" width="4" height="9" rx="1" fill="#6B4423" stroke="#1B314C" stroke-width="1.2"/>
        <polygon points="0,-16 -10,4 10,4" fill="#2D8A56" stroke="#1B314C" stroke-width="1.4" stroke-linejoin="round"/>
        <polygon points="0,-21 -8,-4 8,-4" fill="#3CA86B" stroke="#1B314C" stroke-width="1.3" stroke-linejoin="round"/>
        <polygon points="-2,-18 -6,-6 1,-6" fill="#6EE7B7" opacity="0.35"/>
      </g>
    `;
    const parkBench = (x, y, s = 1) => `
      <g transform="translate(${x}, ${y}) scale(${s})">
        <ellipse cx="0" cy="4.5" rx="9.5" ry="2.6" fill="#132338" opacity="0.2"/>
        <rect x="-8" y="-3.5" width="16" height="3.2" rx="1" fill="#B87A44" stroke="#1B314C" stroke-width="1.1"/>
        <rect x="-8.5" y="0" width="17" height="2.8" rx="1" fill="#D49A5E" stroke="#1B314C" stroke-width="1.1"/>
        <line x1="-6" y1="2.8" x2="-6" y2="5" stroke="#1B314C" stroke-width="1.4"/>
        <line x1="6" y1="2.8" x2="6" y2="5" stroke="#1B314C" stroke-width="1.4"/>
      </g>
    `;
    const balloonCluster = (x, y, s = 1) => `
      <g transform="translate(${x}, ${y}) scale(${s})">
        <path d="M0,10 L-4,-3 M0,10 L0,-7 M0,10 L4,-2" stroke="#1B314C" stroke-width="1" fill="none"/>
        <circle cx="-4.5" cy="-4.5" r="3.4" fill="#FF595E" stroke="#1B314C" stroke-width="1.1"/>
        <circle cx="4.5" cy="-3.5" r="3.4" fill="#2D8CE0" stroke="#1B314C" stroke-width="1.1"/>
        <circle cx="0" cy="-8.5" r="3.6" fill="#FFCA3A" stroke="#1B314C" stroke-width="1.1"/>
      </g>
    `;

    // Helpers for weathered underground wooden lagging planks, duckboards & cribbing timbers (depth illusion!)
    const minePlankH = (x, y, w, h = 6, fill = '#75492B', hi = '#B47C4D', seamAt = null) => `
      <g>
        <rect x="${x}" y="${y + 1.5}" width="${w}" height="${h}" rx="1" fill="#09070A" opacity="0.42"/>
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.1" fill="${fill}" stroke="#150E0A" stroke-width="1"/>
        <line x1="${x + 1.5}" y1="${y + 1.4}" x2="${x + w - 1.5}" y2="${y + 1.4}" stroke="${hi}" stroke-width="0.9" opacity="0.58"/>
        ${seamAt ? `<line x1="${x + seamAt}" y1="${y}" x2="${x + seamAt}" y2="${y + h}" stroke="#150E0A" stroke-width="1"/>` : ''}
        <circle cx="${x + 3.5}" cy="${y + h * 0.52}" r="0.85" fill="#1E1719"/>
        <circle cx="${x + w - 3.5}" cy="${y + h * 0.52}" r="0.85" fill="#1E1719"/>
      </g>
    `;
    const minePlankV = (x, y, w = 6, h = 36, fill = '#6E4427', hi = '#AD7546') => `
      <g>
        <rect x="${x + 1.5}" y="${y + 1.5}" width="${w}" height="${h}" rx="1" fill="#09070A" opacity="0.4"/>
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.1" fill="${fill}" stroke="#150E0A" stroke-width="1"/>
        <line x1="${x + 1.5}" y1="${y + 1.5}" x2="${x + 1.5}" y2="${y + h - 1.5}" stroke="${hi}" stroke-width="0.9" opacity="0.55"/>
      </g>
    `;
    const duckboardSpanH = (x, y, count, step = 11, plankW = 8.5, plankH = 11) => {
      let out = `<line x1="${x}" y1="${y + 2.5}" x2="${x + count * step - 2}" y2="${y + 2.5}" stroke="#3B2314" stroke-width="2.2"/>
                 <line x1="${x}" y1="${y + plankH - 2.5}" x2="${x + count * step - 2}" y2="${y + plankH - 2.5}" stroke="#3B2314" stroke-width="2.2"/>`;
      for (let i = 0; i < count; i++) {
        const px = x + i * step;
        const shade = i % 3 === 0 ? '#74482A' : (i % 3 === 1 ? '#643C22' : '#57331C');
        const hi = i % 2 === 0 ? '#AE7749' : '#96633A';
        out += `<rect x="${px}" y="${y + 1.2}" width="${plankW}" height="${plankH}" rx="0.9" fill="#09070A" opacity="0.45"/>
                <rect x="${px}" y="${y}" width="${plankW}" height="${plankH}" rx="0.9" fill="${shade}" stroke="#160F0B" stroke-width="0.9"/>
                <line x1="${px + 1.3}" y1="${y + 1.2}" x2="${px + 1.3}" y2="${y + plankH - 1.2}" stroke="${hi}" stroke-width="0.8" opacity="0.5"/>`;
      }
      return out;
    };
    const duckboardSpanV = (x, y, count, step = 11, plankW = 12, plankH = 8.2) => {
      let out = `<line x1="${x + 2.5}" y1="${y}" x2="${x + 2.5}" y2="${y + count * step - 2}" stroke="#3B2314" stroke-width="2.2"/>
                 <line x1="${x + plankW - 2.5}" y1="${y}" x2="${x + plankW - 2.5}" y2="${y + count * step - 2}" stroke="#3B2314" stroke-width="2.2"/>`;
      for (let i = 0; i < count; i++) {
        const py = y + i * step;
        const shade = i % 3 === 0 ? '#6E4427' : (i % 3 === 1 ? '#5E381F' : '#52301A');
        const hi = i % 2 === 0 ? '#A87144' : '#905D36';
        out += `<rect x="${x + 1.2}" y="${py + 1.2}" width="${plankW}" height="${plankH}" rx="0.9" fill="#09070A" opacity="0.45"/>
                <rect x="${x}" y="${py}" width="${plankW}" height="${plankH}" rx="0.9" fill="${shade}" stroke="#160F0B" stroke-width="0.9"/>
                <line x1="${x + 1.2}" y1="${py + 1.3}" x2="${x + plankW - 1.2}" y2="${py + 1.3}" stroke="${hi}" stroke-width="0.8" opacity="0.5"/>`;
      }
      return out;
    };

    return `
      <g class="ferris-mine-backdrop" transform="scale(${sx}, ${sy})">
        <defs>
          <linearGradient id="fm-grass" x1="10%" y1="12%" x2="88%" y2="88%">
            <stop offset="0%" stop-color="#5AC482"/>
            <stop offset="50%" stop-color="#78CC58"/>
            <stop offset="100%" stop-color="#5BB054"/>
          </linearGradient>
          <linearGradient id="fm-sand" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#FDE68A"/>
            <stop offset="55%" stop-color="#F3CA6F"/>
            <stop offset="100%" stop-color="#DDA84D"/>
          </linearGradient>
          <linearGradient id="fm-mountain-rock" x1="15%" y1="0%" x2="85%" y2="100%">
            <stop offset="0%" stop-color="#8B7361"/>
            <stop offset="45%" stop-color="#62524A"/>
            <stop offset="100%" stop-color="#352D2D"/>
          </linearGradient>
          <linearGradient id="fm-mountain-crust" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#765B48"/>
            <stop offset="50%" stop-color="#4A3A34"/>
            <stop offset="100%" stop-color="#271F1E"/>
          </linearGradient>
          <radialGradient id="fm-cavern-dark" cx="52%" cy="52%" r="62%">
            <stop offset="0%" stop-color="#221A1B"/>
            <stop offset="58%" stop-color="#141015"/>
            <stop offset="100%" stop-color="#09080C"/>
          </radialGradient>
        </defs>

        <!-- ====================================================================== -->
        <!-- PART 1 (LEFT): SMALL FERRIS ISLAND — SPLIT SEAMLESSLY BY LONG RIVER!   -->
        <!-- ====================================================================== -->
        <!-- Soft Organic Turquoise Coastal Shallow Halo (NO weird dashed shoreline lines!) -->
        <path d="M 38,360 C 28,204 82,78 215,48 C 330,24 468,54 498,136
                 C 516,204 506,296 502,388 C 498,494 504,590 434,628
                 C 340,666 184,660 110,612 C 52,572 46,472 38,360 Z"
              fill="#67E8F9" opacity="0.24" filter="url(#soft-blur-bb)"/>
        <path d="M 52,358 C 44,214 96,94 222,66 C 330,44 456,72 484,148
                 C 500,210 492,296 488,386 C 484,484 488,576 424,612
                 C 336,648 190,642 122,598 C 68,562 60,466 52,358 Z"
              fill="#A5F3FC" opacity="0.22"/>

        <!-- 1A. WEST MAIN FERRIS ISLAND BANK (Holds Big Ferris Wheel, Amusement Park, Station & Schranke!) -->
        <!-- Volumetric 2.5D Earth Rim -->
        <path d="M 66,362 C 58,224 106,104 222,74 C 296,56 356,66 376,94
                 C 386,120 376,158 394,210 C 406,256 406,304 392,366
                 C 382,418 386,478 396,536 C 402,574 398,608 364,620
                 C 292,642 186,634 128,592 C 78,554 72,468 66,362 Z"
              fill="#8C6239" stroke="#1B314C" stroke-width="2.6"/>
        <!-- Golden Sandy Beach -->
        <path d="M 68,348 C 60,214 108,96 222,68 C 296,50 356,60 374,90
                 C 384,118 374,158 392,210 C 404,256 404,304 390,366
                 C 380,418 384,478 394,536 C 400,572 394,598 362,608
                 C 292,626 188,618 130,578 C 80,542 74,454 68,348 Z"
              fill="url(#fm-sand)" stroke="#1B314C" stroke-width="2.1"/>
        <!-- Lush Emerald Amusement Park Lawn (including elevated Northern Ferris Overlook!) -->
        <path d="M 92,344 C 86,226 130,118 228,92 C 294,76 346,84 364,114
                 C 374,140 364,172 380,216 C 392,258 392,302 378,362
                 C 368,414 372,474 380,528 C 384,558 378,576 350,584
                 C 288,598 198,590 146,556 C 102,524 98,442 92,344 Z"
              fill="url(#fm-grass)" stroke="#2D6A4F" stroke-width="1.9"/>

        <!-- 1B. EAST FERRIS RIVERSIDE SPIT (Cleanly separated east bank of the long river!) -->
        <path d="M 426,96 C 446,90 474,114 484,162 C 494,218 486,294 484,376
                 C 482,462 486,554 466,596 C 452,610 442,584 434,540
                 C 424,484 420,424 430,368 C 444,304 444,254 432,208
                 C 416,154 416,112 426,96 Z"
              fill="#8C6239" stroke="#1B314C" stroke-width="2.4"/>
        <path d="M 426,90 C 446,84 472,108 482,154 C 492,210 484,288 482,368
                 C 480,454 484,544 464,584 C 452,596 442,572 434,530
                 C 424,476 420,418 430,364 C 444,300 444,250 432,204
                 C 416,150 416,108 426,90 Z"
              fill="url(#fm-sand)" stroke="#1B314C" stroke-width="2"/>
        <path d="M 434,114 C 450,112 468,132 474,168 C 482,216 476,288 474,364
                 C 472,444 474,524 460,558 C 452,566 446,546 440,516
                 C 432,468 430,418 438,366 C 450,304 450,254 440,208
                 C 428,162 426,126 434,114 Z"
              fill="url(#fm-grass)" stroke="#2D6A4F" stroke-width="1.6"/>

        <!-- Festive Amusement Park Midway Walkways & Tiled Grand Carousel Court -->
        <g fill="#F8EAD0" stroke="#C8A56E" stroke-width="2">
          <!-- Main Entry Midway Boulevard (Harbor Pier at x=345 -> Wonder Bay Promenade -> Carousel Court) -->
          <rect x="325" y="254" width="40" height="352" rx="15"/>
          <!-- Park Access Walkway connecting Midway down to Beachfront Promenade (stays north of rails) -->
          <rect x="234" y="380" width="32" height="156" rx="12"/>
          <!-- Beachfront Promenade Walkway -->
          <rect x="168" y="534" width="212" height="34" rx="14"/>
          <!-- Central Amusement Park Carnival Plaza connecting Circus Tent, Carousel, Stalls & Drop Tower -->
          <rect x="176" y="232" width="198" height="156" rx="40" fill="#FAF0DC" stroke="#C8A56E" stroke-width="2.2"/>
          <!-- Circular Decorative Carousel Court -->
          <ellipse cx="340" cy="276" rx="50" ry="30" fill="#FFFDF8" stroke="#E0BC80" stroke-width="1.8"/>
          <ellipse cx="340" cy="276" rx="36" ry="20" fill="none" stroke="#F2B705" stroke-width="1.5" stroke-dasharray="6 5" opacity="0.72"/>
          <!-- Dedicated Ferris Wheel Overlook Terrace -->
          <ellipse cx="248" cy="182" rx="68" ry="20" fill="#FAF0DC" stroke="#C8A56E" stroke-width="2"/>
        </g>

        <!-- Solid-Beach Palms, Lush Amusement Park Trees, Fountain, Ice-Cream Cart & Benches (ALL on dry land!) -->
        ${beachPalm(104, 482, 0.72)}
        ${beachPalm(112, 344, 0.66)}
        ${beachPalm(114, 224, 0.60)}
        ${beachPalm(462, 206, 0.56)}
        ${beachPalm(456, 314, 0.54)}

        <!-- Lush Leafy Amusement Park Trees & Conifers framing Ferris Island & Midway -->
        ${parkTree(186, 198, 0.92, '#2FB36D', '#7AE582')}
        ${parkTree(326, 186, 0.88, '#38B000', '#9EF01A')}
        ${parkPine(358, 198, 0.82)}
        ${parkTree(186, 308, 0.84, '#2FB36D', '#74DC7E')}
        ${parkTree(194, 398, 0.94, '#34A853', '#80ED99')}
        ${parkPine(368, 398, 0.86)}
        ${parkTree(194, 500, 0.90, '#2FB36D', '#7AE582')}
        ${parkPine(216, 512, 0.72)}
        ${parkTree(366, 504, 0.86, '#38B000', '#80ED99')}
        ${parkTree(106, 404, 0.82, '#2FB36D', '#74DC7E')}
        ${parkTree(188, 592, 0.80, '#34A853', '#80ED99')}
        ${parkPine(284, 596, 0.76)}
        ${parkTree(462, 162, 0.74, '#2FB36D', '#74DC7E')}

        <!-- Sparkling Wonder Bay Amusement Park Fountain at Midway Plaza (294, 402) -->
        <g transform="translate(294, 402)">
          <ellipse cx="0" cy="4" rx="18" ry="11" fill="#132338" opacity="0.22"/>
          <ellipse cx="0" cy="1" rx="16.5" ry="9.8" fill="#E2E8F0" stroke="#1B314C" stroke-width="1.6"/>
          <ellipse cx="0" cy="1" rx="12.5" ry="7.2" fill="#38BDF8" stroke="#0284C7" stroke-width="1.2"/>
          <ellipse cx="0" cy="0.5" rx="7" ry="4" fill="#BAE6FD" opacity="0.65"/>
          <circle cx="0" cy="-1" r="3.6" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.3"/>
          <path d="M0,-3 Q-5,-11 -8,-2 M0,-3 Q5,-11 8,-2 M0,-3 L0,-10" fill="none" stroke="#E0F2FE" stroke-width="1.6" stroke-linecap="round"/>
          <circle cx="0" cy="-10.5" r="2" fill="#FFFFFF" opacity="0.9"/>
        </g>

        <!-- Cute Striped Ice-Cream & Popcorn Cart near Midway Promenade (294, 500) -->
        <g transform="translate(294, 500)">
          <ellipse cx="0" cy="8" rx="13" ry="4.5" fill="#132338" opacity="0.2"/>
          <rect x="-10" y="-2" width="20" height="9" rx="2.2" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.4"/>
          <rect x="-8" y="0" width="16" height="4" rx="1" fill="#7DD3FC"/>
          <circle cx="-6" cy="8" r="2.8" fill="#475569" stroke="#1B314C" stroke-width="1.1"/>
          <circle cx="6" cy="8" r="2.8" fill="#475569" stroke="#1B314C" stroke-width="1.1"/>
          <line x1="0" y1="-2" x2="0" y2="-11" stroke="#1B314C" stroke-width="1.4"/>
          <path d="M-12,-9 Q0,-17 12,-9 Z" fill="#FF595E" stroke="#1B314C" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M-4,-10 Q0,-16 4,-10 Z" fill="#FFFDF8"/>
        </g>

        <!-- Cozy Wooden Park Benches & Festive Balloon Bouquets -->
        ${parkBench(204, 224, 0.92)}
        ${parkBench(364, 314, 0.92)}
        ${parkBench(276, 522, 0.9)}
        ${balloonCluster(206, 184, 0.9)}
        ${balloonCluster(306, 182, 0.9)}
        ${balloonCluster(314, 494, 0.85)}

        <g transform="translate(108, 544)">
          <ellipse cx="2" cy="4" rx="10" ry="5.5" fill="#9C7B47" opacity="0.4"/>
          <circle cx="0" cy="0" r="9.5" fill="#FF595E" stroke="#1B314C" stroke-width="1.4"/>
          <path d="M0,-9.5 L0,9.5 M-9.5,0 L9.5,0" stroke="#FFFDF8" stroke-width="2.2"/>
          <circle cx="0" cy="0" r="2" fill="#F2B705"/>
        </g>
        <g transform="translate(148, 582) scale(0.86)">
          <ellipse cx="2" cy="4" rx="10" ry="5.5" fill="#9C7B47" opacity="0.4"/>
          <circle cx="0" cy="0" r="9.5" fill="#2D8CE0" stroke="#1B314C" stroke-width="1.4"/>
          <path d="M-6.5,-6.5 L6.5,6.5 M6.5,-6.5 L-6.5,6.5" stroke="#FFCA3A" stroke-width="2.2"/>
          <circle cx="0" cy="0" r="2" fill="#FFFDF8"/>
        </g>

        <!-- Colorful Park Flowerbeds framing Wonder Bay Midway -->
        <g>
          <ellipse cx="302" cy="516" rx="16" ry="6" fill="#40916C" stroke="#1B314C" stroke-width="1.2"/>
          <circle cx="296" cy="515" r="2.4" fill="#FF595E"/><circle cx="303" cy="518" r="2.4" fill="#FFCA3A"/><circle cx="309" cy="515" r="2.4" fill="#FF85A1"/>
          <ellipse cx="304" cy="224" rx="15" ry="5.8" fill="#40916C" stroke="#1B314C" stroke-width="1.2"/>
          <circle cx="298" cy="223" r="2.2" fill="#FF85A1"/><circle cx="305" cy="225" r="2.2" fill="#FFCA3A"/><circle cx="311" cy="223" r="2.2" fill="#FF595E"/>
          <ellipse cx="458" cy="276" rx="12" ry="5.5" fill="#40916C" stroke="#1B314C" stroke-width="1.1"/>
          <circle cx="454" cy="275" r="2.1" fill="#FFCA3A"/><circle cx="461" cy="277" r="2.1" fill="#FF595E"/>
        </g>

        <!-- Festive Carnival String Lights & Warm Lamp Posts -->
        ${garlandsHtml}
        ${lampsHtml}

        <!-- South Harbor Wooden Pier & Bobbing Tour Ferry (Cleanly at x=346, zero overlap with Schranke at x=250!) -->
        <g transform="translate(346, 610)">
          <rect x="-30" y="0" width="60" height="72" rx="5" fill="#B87A44" stroke="#1B314C" stroke-width="2.1"/>
          <path d="M-28,14 L28,14 M-28,28 L28,28 M-28,42 L28,42 M-28,56 L28,56" stroke="#7D4E32" stroke-width="1.6"/>
          <circle cx="-24" cy="64" r="3.6" fill="#7D4E32" stroke="#1B314C" stroke-width="1.3"/>
          <circle cx="24" cy="64" r="3.6" fill="#7D4E32" stroke="#1B314C" stroke-width="1.3"/>
          <g transform="translate(-58, 42)">
            <g class="boat-bob">
              <ellipse cx="0" cy="12" rx="26" ry="5.8" fill="#E0FBF8" opacity="0.42"/>
              <path d="M-21,5 L21,5 L14,13 L-14,13 Z" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.7"/>
              <rect x="-13" y="-5" width="26" height="10" rx="2.5" fill="#D84B55" stroke="#1B314C" stroke-width="1.5"/>
              <rect x="-8.5" y="-2.5" width="6" height="5" rx="1" fill="#BAE6FD"/>
              <rect x="2.5" y="-2.5" width="6" height="5" rx="1" fill="#BAE6FD"/>
              <rect x="-3.5" y="-11.5" width="7" height="6.5" rx="1.2" fill="#F2B705" stroke="#1B314C" stroke-width="1.3"/>
            </g>
          </g>
        </g>

        <!-- ====================================================================== -->
        <!-- PART 2 (RIGHT): MOUNTAIN ROCK ISLAND — FULL CAMERA-INSIDE DARK MINE!   -->
        <!-- ====================================================================== -->
        <!-- Soft Organic Turquoise Coastal Shallow Halo around Mountain Rock Island (NO dashed lines!) -->
        <path d="M 554,158 C 574,72 692,46 822,68 C 928,88 972,184 972,358
                 C 972,522 936,618 824,640 C 708,660 600,636 572,562
                 C 552,508 550,415 552,322 C 554,252 542,208 554,158 Z"
              fill="#67E8F9" opacity="0.22" filter="url(#soft-blur-bb)"/>
        <path d="M 566,164 C 586,84 696,60 818,80 C 916,98 958,192 958,358
                 C 958,512 924,604 816,624 C 708,644 610,620 584,552
                 C 566,500 566,412 568,322 C 570,256 558,210 566,164 Z"
              fill="#A5F3FC" opacity="0.18"/>

        <!-- Outer Dark Basalt Sea Cliffs & Rugged Mountain Rock Shell (Expanded NE ridge so all props sit on solid rock!) -->
        <path d="M 578,170 C 598,96 702,74 816,92 C 910,108 946,198 946,360
                 C 946,504 912,592 810,610 C 710,628 618,606 594,542
                 C 578,496 578,412 580,324 C 582,262 568,212 578,170 Z"
              fill="url(#fm-mountain-crust)" stroke="#1B222C" stroke-width="3"/>

        <!-- Upper Rocky Mountain Ridge & Solid Rock Plateau (y = 84..294) -->
        <path d="M 584,170 C 604,104 704,84 814,100 C 902,114 934,194 934,302
                 C 902,278 825,268 748,268 C 675,268 618,276 584,294 Z"
              fill="url(#fm-mountain-rock)" stroke="#1B222C" stroke-width="2.2"/>
        <!-- Rocky Crag Facets on Upper Mountain Slope -->
        <path d="M 622,175 L 656,145 L 686,172 M 775,148 L 814,128 L 848,154 M 866,224 L 898,208 L 920,232"
              fill="none" stroke="#3B2E29" stroke-width="2.2" stroke-linecap="round" opacity="0.55"/>

        <!-- *** FULL ARCHITECTURAL CROSS-SECTION: DARK SUBTERRANEAN MINE INTERIOR *** -->
        <path d="M 594,296 C 658,276 782,276 862,294 C 896,304 914,324 916,360
                 C 918,452 912,542 888,570 C 852,592 742,598 666,576
                 C 618,560 598,518 594,458 C 590,404 590,342 594,296 Z"
              fill="url(#fm-cavern-dark)" stroke="#130E0E" stroke-width="3.5"/>

        <!-- Subtle Dark Geological Rock Strata & Recessed Cave Wall Arches inside the Dark Mine -->
        <g stroke="#2F262A" stroke-width="1.6" fill="none" opacity="0.65">
          <path d="M 608,334 Q 748,320 902,340"/>
          <path d="M 604,404 Q 752,394 906,412"/>
          <path d="M 606,478 Q 755,468 902,486"/>
          <path d="M 616,542 Q 755,536 888,548"/>
        </g>
        <!-- Dark Recessed Subterranean Gallery Floor Track-Cuts -->
        <path d="M 600,362 L 866,362 C 884,362 886,374 886,396 L 886,528 C 886,556 868,566 838,566 L 700,566"
              fill="none" stroke="#1E1719" stroke-width="58" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M 600,362 L 866,362 C 884,362 886,374 886,396 L 886,528 C 886,556 868,566 838,566 L 700,566"
              fill="none" stroke="#312420" stroke-width="46" stroke-linecap="round" stroke-linejoin="round" opacity="0.62"/>

        <!-- Stepped Recessed Wooden Wall Lagging & Cribbing Planks (darken with depth for strong 3D deepness!) -->
        <g class="mine-wall-timber-planks">
          <!-- 1. North Upper Gallery Back-Wall: 4 descending timber plank courses + vertical shoring posts -->
          ${minePlankH(612, 298, 82, 6, '#845434', '#C08A5A', 40)}
          ${minePlankH(696, 295, 92, 6, '#8A5837', '#C58E5B', 46)}
          ${minePlankH(790, 298, 86, 6, '#7C4E30', '#B67D4E', 42)}

          ${minePlankH(610, 306, 86, 6, '#6E4427', '#A56F42', 44)}
          ${minePlankH(698, 304, 94, 6, '#73482A', '#AC7547', 48)}
          ${minePlankH(794, 307, 88, 6, '#663E23', '#9C673D', 44)}

          ${minePlankH(612, 314, 88, 6, '#57341D', '#8C5B35', 46)}
          ${minePlankH(702, 313, 92, 6, '#5B371F', '#915F38', 42)}
          ${minePlankH(796, 316, 88, 6, '#4F2E1A', '#835430', 44)}

          ${minePlankH(614, 323, 92, 5.5, '#412514', '#6E4628', 48)}
          ${minePlankH(708, 322, 92, 5.5, '#452816', '#734A2B', 46)}
          ${minePlankH(802, 324, 84, 5.5, '#3A2112', '#643E22', 40)}

          <!-- Recessed vertical timber wall posts & angled knee-braces holding back the north wall lagging -->
          ${minePlankV(626, 294, 6.5, 42, '#6A4125', '#AB7345')}
          ${minePlankV(682, 292, 6.5, 44, '#734729', '#B47C4D')}
          ${minePlankV(738, 291, 6.5, 44, '#784B2C', '#BA8252')}
          ${minePlankV(794, 293, 6.5, 43, '#6F4427', '#B0784A')}
          ${minePlankV(850, 296, 6.5, 41, '#613B21', '#9B673D')}

          <!-- 2. Deep East Shaft Back-Wall Vertical Timber Cribbing (x = 886..908, y = 352..546) -->
          ${minePlankV(896, 354, 6, 48, '#5E381F', '#946139')}
          ${minePlankV(889, 360, 6, 46, '#482A16', '#7A4F2D')}
          ${minePlankV(897, 408, 6, 54, '#59351D', '#8F5D36')}
          ${minePlankV(890, 414, 6, 52, '#422614', '#724829')}
          ${minePlankV(896, 468, 6, 52, '#52301A', '#845432')}
          ${minePlankV(889, 474, 6, 50, '#3D2212', '#694124')}
          ${minePlankH(886, 378, 20, 5, '#6C4326', '#A77043')}
          ${minePlankH(886, 448, 20, 5, '#633C21', '#9C673D')}
          ${minePlankH(884, 514, 20, 5, '#58341C', '#8F5D36')}

          <!-- 3. South Retaining Timber Planks along Southern Ramp Wall (t_7_5 / t_8_5, stepped deeper eastward!) -->
          ${minePlankH(706, 516, 68, 5.5, '#784B2C', '#B47C4D', 34)}
          ${minePlankH(776, 519, 68, 5.5, '#653E23', '#9E6A3F', 34)}
          ${minePlankH(708, 523, 70, 5.5, '#59351D', '#8F5D36', 36)}
          ${minePlankH(780, 526, 66, 5.5, '#4A2B17', '#7C4F2E', 32)}
          ${minePlankH(710, 530, 72, 5, '#3E2312', '#6B4326', 34)}
          ${minePlankH(784, 533, 64, 5, '#341D0F', '#5C391F', 32)}
          ${minePlankV(720, 514, 5.5, 25, '#6B4225', '#AA7244')}
          ${minePlankV(772, 516, 5.5, 25, '#613B21', '#9C673D')}
          ${minePlankV(826, 518, 5.5, 25, '#54321B', '#8B5934')}

          <!-- 4. Recessed Wooden Duckboard Inspection Walkways flanking the Deep Mine Tracks -->
          ${duckboardSpanH(684, 389, 13, 10.5, 8.2, 10)}
          ${duckboardSpanV(811, 404, 11, 10.5, 11, 8)}
          ${duckboardSpanH(712, 580, 12, 10.5, 8.2, 9.5)}

          <!-- 5. Deep Pit Timber Sub-Sleepers peeking beneath the -4 cm Abyss Curves -->
          <g opacity="0.72">
            ${minePlankH(630, 386, 42, 4.5, '#492B17', '#7A4F2D')}
            ${minePlankH(634, 393, 38, 4.5, '#361E10', '#5E3B21')}
            ${minePlankH(834, 574, 42, 4.5, '#4B2C18', '#7D512F')}
            ${minePlankH(838, 581, 36, 4.5, '#361E10', '#5E3B21')}
          </g>
        </g>

        <!-- Warm Flickering Mine Lantern Light Pools illuminating the dark subterranean tracks! -->
        ${mineLanternPool(658, 360, 36)}
        ${mineLanternPool(746, 366, 42)}
        ${mineLanternPool(854, 368, 38)}
        ${mineLanternPool(858, 456, 38)}
        ${mineLanternPool(846, 548, 38)}
        ${mineLanternPool(760, 558, 36)}
        ${mineLanternPool(752, 448, 48)}

        <!-- Central Underground Mine Chamber & Multi-Tier Timber Scaffolding Shaft (700..806, 404..506) -->
        <g class="mine-central-chamber">
          <path d="M 702,434 C 708,408 742,398 776,404 C 804,410 812,438 806,468
                   C 798,496 766,506 732,502 C 706,496 696,464 702,434 Z"
                fill="#292124" stroke="#110D0F" stroke-width="2.4"/>
          <path d="M 712,436 C 720,416 746,408 772,414 C 794,420 798,442 794,462
                   C 786,484 762,492 736,488 C 714,484 706,460 712,436 Z"
                fill="#352A2C"/>
          <!-- Deep Dark Recessed Elevator Pit behind the timber cribbing -->
          <rect x="734" y="408" width="40" height="86" rx="3" fill="#120E11" stroke="#09070A" stroke-width="1.4"/>
          <!-- Horizontal Deep Shaft Back-Cribbing Planks inside the pit (step darker going down!) -->
          ${minePlankH(736, 412, 36, 4.5, '#59351D', '#8C5B35')}
          ${minePlankH(736, 425, 36, 4.5, '#4C2D18', '#7C4F2E')}
          ${minePlankH(736, 438, 36, 4.5, '#422614', '#6E4628')}
          ${minePlankH(736, 451, 36, 4.5, '#371F10', '#5E3B21')}
          ${minePlankH(736, 464, 36, 4.5, '#2E190D', '#4F311B')}
          <!-- Diagonal X-Bracing Timbers inside the central shaft -->
          <g stroke="#5D3A22" stroke-width="2.4" stroke-linecap="round" opacity="0.88">
            <line x1="741" y1="421" x2="767" y2="447"/>
            <line x1="767" y1="421" x2="741" y2="447"/>
            <line x1="741" y1="451" x2="767" y2="475"/>
            <line x1="767" y1="451" x2="741" y2="475"/>
          </g>
          <!-- Sturdy Vertical Timber Shaft Columns & 3-Tier Wooden Plank Catwalk Decks -->
          <g stroke="#18100B" stroke-width="1.3">
            <rect x="735" y="402" width="6.5" height="96" rx="1.5" fill="#73482A"/>
            <line x1="737" y1="404" x2="737" y2="496" stroke="#B67C4D" stroke-width="0.9" opacity="0.6"/>
            <rect x="766" y="404" width="6.5" height="94" rx="1.5" fill="#73482A"/>
            <line x1="768" y1="406" x2="768" y2="496" stroke="#B67C4D" stroke-width="0.9" opacity="0.6"/>
          </g>
          <!-- Tier 1: Upper Timber Loft Plank Deck -->
          ${minePlankH(724, 417, 60, 5.5, '#8F5D3A', '#CB9562', 28)}
          <!-- Tier 2: Mid-Shaft Wooden Inspection Catwalk Planks -->
          ${minePlankH(718, 446, 72, 5.5, '#7E4F30', '#BC8454', 36)}
          ${minePlankH(722, 452, 64, 4.2, '#56331C', '#8C5B35', 32)}
          <!-- Tier 3: Lower Ore-Cart Plank Platform & Spare Timber Plank Stack -->
          ${minePlankH(718, 476, 72, 5.8, '#8C5A3C', '#C68F5C', 24)}
          ${minePlankH(722, 482.5, 64, 4.5, '#5D3A22', '#946139', 40)}
          <!-- Stacked Spare Mine Planks leaning on left side of lower chamber -->
          <g transform="translate(716, 466) rotate(-14)">
            ${minePlankH(0, 0, 20, 4, '#8A5837', '#C48E5B')}
            ${minePlankH(2, 4.2, 20, 4, '#6E4427', '#A87144')}
          </g>
          <!-- Wooden Miner's Ladder descending between levels -->
          <g stroke="#C6884E" stroke-width="2" stroke-linecap="round">
            <line x1="749" y1="406" x2="749" y2="476"/>
            <line x1="759" y1="406" x2="759" y2="476"/>
            <line x1="749" y1="416" x2="759" y2="416"/>
            <line x1="749" y1="428" x2="759" y2="428"/>
            <line x1="749" y1="440" x2="759" y2="440"/>
            <line x1="749" y1="452" x2="759" y2="452"/>
            <line x1="749" y1="464" x2="759" y2="464"/>
          </g>
          <g transform="translate(755, 488)">
            <rect x="-14" y="-8" width="28" height="12" rx="2.5" fill="#475569" stroke="#111827" stroke-width="1.6"/>
            <path d="M-11,-8 Q-4,-15 3,-12 Q8,-15 11,-8 Z" fill="#1E293B" stroke="#111827" stroke-width="1.2"/>
            <circle cx="-3" cy="-11" r="2.2" fill="#FBBF24"/>
            <circle cx="4" cy="-10" r="1.9" fill="#34D399"/>
            <circle cx="-8" cy="5" r="2.8" fill="#1F2937" stroke="#94A3B8" stroke-width="1"/>
            <circle cx="8" cy="5" r="2.8" fill="#1F2937" stroke="#94A3B8" stroke-width="1"/>
          </g>
        </g>

        <!-- GLOWING STONE ORES & CRYSTAL CLUSTERS Embedded in the Dark Mine Walls! -->
        ${oreCluster(710, 314, 'gold-ore-glow', '#F59E0B', '#FDE047', 0.92)}
        ${oreCluster(784, 312, 'crystal-glow', '#10B981', '#6EE7B7', 0.96)}
        ${oreCluster(888, 336, 'crystal-glow', '#10B981', '#34D399', 1.12)}
        ${oreCluster(900, 424, 'amethyst-glow', '#8B5CF6', '#C4B5FD', 1.05)}
        ${oreCluster(896, 514, 'sapphire-glow', '#0EA5E9', '#7DD3FC', 0.98)}
        ${oreCluster(856, 574, 'amethyst-glow', '#A855F7', '#DDD6FE', 0.96)}
        ${oreCluster(756, 582, 'gold-ore-glow', '#EAB308', '#FEF08A', 0.92)}
        ${oreCluster(716, 444, 'crystal-glow', '#10B981', '#6EE7B7', 0.95)}
        ${oreCluster(788, 452, 'gold-ore-glow', '#F59E0B', '#FDE047', 0.95)}
        ${oreCluster(722, 482, 'sapphire-glow', '#0284C7', '#7DD3FC', 0.85)}

        <!-- Subtle Gold & Gem Sparkle Flecks dotted into Dark Rock Walls -->
        <g class="crystal-shimmer">
          <circle cx="678" cy="316" r="2.1" fill="#FDE047"/>
          <circle cx="834" cy="318" r="2.2" fill="#6EE7B7"/>
          <circle cx="896" cy="384" r="2.0" fill="#C4B5FD"/>
          <circle cx="894" cy="472" r="2.2" fill="#FDE047"/>
          <circle cx="808" cy="578" r="2.1" fill="#7DD3FC"/>
          <circle cx="634" cy="402" r="2.0" fill="#FDE047"/>
        </g>

        <!-- Drifting Sailboats on the Azure Sea & Ocean Strait -->
        <g transform="translate(52, 134)">
          <g class="sailboat-drift-a">
            <ellipse cx="0" cy="13" rx="17" ry="4.8" fill="#E0FBF8" opacity="0.42"/>
            <path d="M-12,8 L12,8 L8,13.5 L-8,13.5 Z" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.5"/>
            <polygon points="0,-12 0,7 -9.5,6" fill="#FF595E" stroke="#1B314C" stroke-width="1.4"/>
            <polygon points="2,-9.5 2,7 9.5,6" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.3"/>
          </g>
        </g>
        <g transform="translate(528, 534) scale(0.92)">
          <g class="sailboat-drift-b">
            <ellipse cx="0" cy="13" rx="16" ry="4.5" fill="#E0FBF8" opacity="0.45"/>
            <path d="M-12,8 L12,8 L8,13 L-8,13 Z" fill="#F2B705" stroke="#1B314C" stroke-width="1.6"/>
            <polygon points="0,-12 0,7 -9,6" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.4"/>
            <polygon points="2,-9 2,7 9,6" fill="#2D8CE0" stroke="#1B314C" stroke-width="1.3"/>
          </g>
        </g>

        <!-- Subtle Animated Visitors strolling on Ferris Island Midway -->
        <g class="park-visitors" pointer-events="none">
          <circle cx="342" cy="488" r="3.4" fill="#FF595E" stroke="#1B314C" stroke-width="1.1" class="visitor-walk-v"/>
          <circle cx="354" cy="368" r="3.4" fill="#2D8CE0" stroke="#1B314C" stroke-width="1.1" class="visitor-walk-v"/>
          <circle cx="242" cy="548" r="3.4" fill="#FFCA3A" stroke="#1B314C" stroke-width="1.1" class="visitor-walk-a"/>
        </g>
      </g>
    `;
  }

  _renderWaterLayer(state, theme = 'ferris_mine') {
    const w = (state.track.gridWidth || 10) * TILE_SIZE;
    const h = (state.track.gridHeight || 7) * TILE_SIZE;
    if (theme === 'pirate_island') {
      const sx = (w / 1100).toFixed(4);
      const sy = (h / 700).toFixed(4);
      return `
        <g class="pirate-water-layer" transform="scale(${sx}, ${sy})" pointer-events="none">
          <!-- Clean translucent turquoise reef shoals & gentle pulsing foam STRICTLY in open lagoon/cove water -->
          <ellipse cx="645" cy="355" rx="96" ry="38" fill="#67E8F9" opacity="0.22" class="water-shimmer"/>
          <ellipse cx="658" cy="378" rx="68" ry="22" fill="#E0F7FA" opacity="0.24" class="surf-pulse"/>
          <ellipse cx="628" cy="246" rx="46" ry="15" fill="#A5F3FC" opacity="0.28" class="water-shimmer"/>
          <ellipse cx="672" cy="456" rx="52" ry="16" fill="#A5F3FC" opacity="0.26" class="water-shimmer"/>
        </g>
      `;
    }
    if (theme === 'knight_castle') {
      const sx = (w / 1000).toFixed(4);
      const sy = (h / 700).toFixed(4);
      // Natural rounded river stones along the DRY embankments of the organic Castle Lake & Southern Meadow Brook
      const pebbles = [
        [102, 174, 7.5], [166, 200, 8], [258, 198, 8.5], [334, 134, 7.5],
        [452, 124, 8], [526, 166, 8], [572, 198, 8], [662, 202, 9],
        [754, 198, 8.5], [820, 152, 8.5], [896, 130, 7.5],
        [948, 250, 7.5], [998, 340, 8], [952, 460, 7.5],
        [810, 610, 8], [636, 612, 8.5], [244, 616, 8], [220, 666, 8.5],
      ].map(([cx, cy, r]) => `<ellipse cx="${cx}" cy="${cy}" rx="${r}" ry="${(r * 0.62).toFixed(1)}" fill="#94A3B8" stroke="#475569" stroke-width="1.3"/>`).join('');
      // Big organic, self-contained Castle Lake (Burgsee) with wide West & East Drawbridge basins
      const northBankPoly = 'M82,118 C72,88 122,72 204,72 C292,72 346,84 428,82 C508,80 578,72 686,72 C792,72 888,76 926,98 C942,112 924,132 884,132 C844,132 824,142 812,170 C798,202 752,208 674,208 C594,208 542,198 526,158 C514,128 476,122 424,126 C366,130 330,136 306,166 C282,198 228,206 168,200 C112,194 90,158 82,118 Z';
      const northWaterPoly = 'M94,120 C88,94 132,78 206,78 C290,78 344,89 428,87 C508,85 578,78 686,78 C786,78 874,82 910,100 C924,110 908,124 876,124 C838,124 814,134 802,162 C788,192 746,198 674,198 C600,198 552,188 538,154 C526,122 480,114 424,118 C364,122 322,128 298,158 C274,188 224,196 170,190 C122,184 100,152 94,120 Z';
      const northDeepPoly = 'M126,132 C128,108 164,98 214,100 C268,102 292,126 280,152 C266,178 218,182 174,174 C138,168 124,152 126,132 Z M568,144 C568,116 616,104 684,104 C748,104 784,122 778,150 C772,176 728,186 672,184 C612,182 568,168 568,144 Z';
      // Filled-polygon Far-Eastern & Far-Southern Meadow Brook (east of x=950, south of y=550 tracks, under approach road bridge!)
      const southBankPoly = 'M942,140 Q974,124 1004,140 L1012,380 Q1014,562 988,634 Q968,672 894,672 L248,672 Q212,676 196,724 L118,724 Q146,620 248,608 L888,608 Q940,606 946,554 L946,380 Z';
      const southWaterPoly = 'M954,150 Q974,138 994,150 L1000,380 Q1002,558 976,624 Q958,658 892,658 L248,658 Q206,662 184,720 L132,720 Q158,632 248,620 L890,620 Q950,618 958,556 L958,380 Z';
      return `
        <g class="knight-water-layer" transform="scale(${sx}, ${sy})" pointer-events="none">
          <defs>
            <linearGradient id="kc-water-grad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#0284C7"/>
              <stop offset="52%" stop-color="#0EA5E9"/>
              <stop offset="100%" stop-color="#38BDF8"/>
            </linearGradient>
          </defs>
          <!-- Big Organic Castle Lake (Burgsee) -->
          <path d="${northBankPoly}" fill="#7C8B7C" opacity="0.65"/>
          <path d="${northWaterPoly}" fill="url(#kc-water-grad)"/>
          <path d="${northDeepPoly}" fill="#0284C7" opacity="0.48"/>
          <ellipse cx="198" cy="138" rx="68" ry="18" fill="#7DD3FC" opacity="0.32" class="water-shimmer"/>
          <ellipse cx="426" cy="102" rx="64" ry="8" fill="#BAE6FD" opacity="0.34" class="water-shimmer"/>
          <ellipse cx="676" cy="148" rx="92" ry="18" fill="#7DD3FC" opacity="0.34" class="water-shimmer"/>
          <!-- Small Wooden Lakeside Fishing Jetty on NW Shore -->
          <g transform="translate(96, 136)">
            <rect x="0" y="0" width="22" height="12" rx="1.5" fill="#9C6B43" stroke="#1B314C" stroke-width="1.3"/>
            <line x1="6" y1="1" x2="6" y2="11" stroke="#5C3A21" stroke-width="1.1"/>
            <line x1="12" y1="1" x2="12" y2="11" stroke="#5C3A21" stroke-width="1.1"/>
            <line x1="18" y1="1" x2="18" y2="11" stroke="#5C3A21" stroke-width="1.1"/>
          </g>
          <!-- Far-Eastern & Far-Southern Meadow Brook -->
          <path d="${southBankPoly}" fill="#7C8B7C" opacity="0.62"/>
          <path d="${southWaterPoly}" fill="url(#kc-water-grad)"/>
          <ellipse cx="660" cy="638" rx="86" ry="8" fill="#BAE6FD" opacity="0.36" class="water-shimmer"/>
          <ellipse cx="978" cy="390" rx="9" ry="62" fill="#7DD3FC" opacity="0.30" class="water-shimmer"/>
          ${pebbles}
          <!-- Cattail Reeds, Lily Pads & Pink Water Lilies in Both Lake Basins -->
          <path d="M124,182 L120,168 M130,183 L131,170 M282,174 L286,160 M288,173 L293,162 M558,190 L554,176 M564,190 L565,178 M784,188 L788,174 M790,188 L794,176 M876,120 L880,108 M882,120 L886,110" stroke="#15803D" stroke-width="2.2" stroke-linecap="round"/>
          <circle cx="152" cy="172" r="5.5" fill="#22C55E"/><circle cx="164" cy="178" r="4.8" fill="#16A34A"/>
          <circle cx="152" cy="172" r="2.2" fill="#F472B6"/>
          <circle cx="586" cy="174" r="6" fill="#22C55E"/><circle cx="764" cy="176" r="6.5" fill="#22C55E"/>
          <circle cx="764" cy="176" r="2.3" fill="#F472B6"/>
          <circle cx="716" cy="642" r="5.5" fill="#22C55E"/><circle cx="546" cy="634" r="5.5" fill="#22C55E"/>
          <!-- Bobbing Wooden Medieval Rowboat in West Lake Basin -->
          <g transform="translate(226, 144)" class="boat-bob">
            <ellipse cx="0" cy="0" rx="14" ry="5.6" fill="#8C5A3C" stroke="#1B314C" stroke-width="1.4"/>
            <ellipse cx="0" cy="0" rx="10" ry="3.2" fill="#633F20"/>
            <line x1="-2" y1="-3.4" x2="-2" y2="3.4" stroke="#B87A44" stroke-width="2.2"/>
            <line x1="4" y1="-2.8" x2="4" y2="2.8" stroke="#B87A44" stroke-width="1.9"/>
            <line x1="-1" y1="3" x2="-8" y2="9" stroke="#5C3A21" stroke-width="1.3" stroke-linecap="round"/>
          </g>
          <!-- Swimming White Duck in East Drawbridge Basin -->
          <g transform="translate(722, 154)" class="boat-bob">
            <ellipse cx="0" cy="0" rx="6" ry="3.6" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.2"/>
            <circle cx="5" cy="-2" r="2.2" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.1"/>
            <polygon points="7,-2 10,-1 7,0" fill="#F2B705"/>
          </g>
        </g>
      `;
    }
    if (theme === 'alpine_hills') {
      const sx = (w / 1000).toFixed(4);
      const sy = (h / 700).toFixed(4);
      // Split Glacier River: upper brook (below pine ridge -> waterfall crest) & lower meandering valley river (plunge pool -> south)
      const upperBankPoly = 'M642,118 Q656,110 670,118 C680,144 686,184 682,226 Q680,248 676,262 L626,262 Q622,248 622,226 C620,184 628,144 642,118 Z';
      const upperWaterPoly = 'M649,120 Q656,115 663,120 C671,146 675,184 671,226 Q669,246 666,260 L636,260 Q633,246 633,226 C632,184 639,146 649,120 Z';
      const upperSheenPoly = 'M654,126 C660,152 664,186 659,224 Q657,242 655,256 L644,256 Q642,242 643,224 C643,186 648,152 654,126 Z';
      const lowerBankPoly = 'M610,404 Q650,388 688,404 C678,430 666,448 663,472 C660,498 668,528 666,554 C664,586 654,612 649,638 C643,668 637,698 631,730 L573,730 C579,698 585,668 591,638 C596,612 604,586 605,554 C606,528 598,498 602,472 C605,448 614,428 610,404 Z';
      const lowerWaterPoly = 'M621,406 Q650,393 678,406 C669,430 657,448 654,472 C651,498 658,528 656,554 C654,586 644,612 639,638 C633,668 627,698 621,730 L583,730 C589,698 595,668 601,638 C606,612 614,586 615,554 C616,528 609,498 612,472 C615,448 623,428 621,406 Z';
      const lowerSheenPoly = 'M641,416 C638,436 631,452 630,474 C629,498 636,528 634,554 C632,584 624,610 618,638 C612,666 606,696 600,722 L610,722 C616,696 622,666 628,638 C633,610 641,584 643,554 C645,528 638,498 639,474 C640,452 646,436 651,416 Z';
      return `
        <g class="alpine-water-layer" transform="scale(${sx}, ${sy})" pointer-events="none">
          <defs>
            <linearGradient id="ah-water-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#0284C7"/>
              <stop offset="48%" stop-color="#0EA5E9"/>
              <stop offset="100%" stop-color="#38BDF8"/>
            </linearGradient>
          </defs>
          <!-- Upper Glacier Brook (below pine ridge -> waterfall crest) -->
          <path d="${upperBankPoly}" fill="#7D8C9C" opacity="0.62"/>
          <path d="${upperWaterPoly}" fill="url(#ah-water-grad)"/>
          <path d="${upperSheenPoly}" fill="#7DD3FC" opacity="0.34" class="water-shimmer"/>
          <ellipse cx="654" cy="196" rx="7" ry="18" fill="#E0F2FE" opacity="0.28" class="water-shimmer"/>
          <!-- Lower Meandering Alpine River (waterfall plunge pool -> h_6_5 -> footbridge) -->
          <path d="${lowerBankPoly}" fill="#7D8C9C" opacity="0.62"/>
          <path d="${lowerWaterPoly}" fill="url(#ah-water-grad)"/>
          <path d="${lowerSheenPoly}" fill="#7DD3FC" opacity="0.34" class="water-shimmer"/>
          <!-- Foaming Waterfall Plunge Pool right below h_sc_waterfall at (650, 404) -->
          <ellipse cx="650" cy="404" rx="34" ry="14" fill="#38BDF8" opacity="0.88"/>
          <ellipse cx="650" cy="403" rx="22" ry="8" fill="#E0F2FE" opacity="0.72" class="surf-pulse"/>
          <ellipse cx="646" cy="403" rx="12" ry="4.5" fill="#FFFFFF" opacity="0.82" class="surf-pulse"/>
          <!-- Smooth Whitewater Highlight Ellipses strictly inside lower channel -->
          <ellipse cx="634" cy="498" rx="8" ry="22" fill="#E0F2FE" opacity="0.30" class="water-shimmer"/>
          <ellipse cx="614" cy="672" rx="7" ry="20" fill="#E0F2FE" opacity="0.28" class="water-shimmer"/>
          <!-- Rowboat Dock at Bergsee -->
          <rect x="234" y="274" width="28" height="12" rx="2" fill="#8C5A3C" stroke="#1B314C" stroke-width="1.4"/>
        </g>
      `;
    }
    if (theme === 'ferris_mine') {
      const sx = (w / 1000).toFixed(4);
      const sy = (h / 700).toFixed(4);
      // Long, Seamless North-to-South Ferris Island River:
      // Smooth flared estuaries at BOTH North Sea (y=58) and South Sea (y=624) with gradient fade into the ocean!
      // Flows straight under the Klappbrücke (x=400, y=121), winds gracefully ALL THE WAY through Ferris Island!
      const riverOuterPoly = `
        M 358,56
        C 374,82 374,116 378,148
        C 382,188 398,236 398,284
        C 398,332 382,374 384,424
        C 386,476 396,526 394,570
        C 392,598 378,618 364,634
        L 494,634
        C 476,612 456,592 448,562
        C 438,522 426,474 426,424
        C 426,374 442,332 442,284
        C 442,236 426,188 422,148
        C 420,114 426,82 448,56 Z
      `;
      const riverInnerPoly = `
        M 374,58
        C 384,84 384,118 388,150
        C 392,190 407,236 407,284
        C 407,332 392,374 394,424
        C 396,476 406,526 405,570
        C 404,598 394,616 382,632
        L 474,632
        C 460,612 444,590 438,562
        C 428,522 417,474 417,424
        C 417,374 432,332 432,284
        C 432,236 417,190 413,150
        C 411,116 415,84 430,58 Z
      `;
      return `
        <g class="ferris-island-river" transform="scale(${sx}, ${sy})" pointer-events="none">
          <defs>
            <linearGradient id="fm-river-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#2299C4" stop-opacity="0"/>
              <stop offset="8%" stop-color="#22A7D0" stop-opacity="0.92"/>
              <stop offset="50%" stop-color="#2BBCE0" stop-opacity="1"/>
              <stop offset="90%" stop-color="#22A7D0" stop-opacity="0.92"/>
              <stop offset="100%" stop-color="#1E8AB5" stop-opacity="0"/>
            </linearGradient>
            <linearGradient id="fm-river-sheen" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#67E8F9" stop-opacity="0"/>
              <stop offset="12%" stop-color="#67E8F9" stop-opacity="0.48"/>
              <stop offset="88%" stop-color="#67E8F9" stop-opacity="0.48"/>
              <stop offset="100%" stop-color="#67E8F9" stop-opacity="0"/>
            </linearGradient>
          </defs>
          <!-- Seamless Flared Turquoise River Channel (Zero round caps, zero hard borders across sea mouths!) -->
          <path d="${riverOuterPoly}" fill="url(#fm-river-grad)"/>
          <path d="${riverInnerPoly}" fill="url(#fm-river-sheen)"/>
          <!-- Subtle Riverbank Reeds nestled along the grassy banks -->
          <path d="M 386,214 L 382,204 M 390,215 L 390,206 M 436,246 L 441,236 M 432,247 L 433,238 M 388,376 L 384,366 M 432,492 L 437,482"
                stroke="#2D8A56" stroke-width="2.1" stroke-linecap="round"/>
          <!-- Cute Duck Floating Down the Long Ferris Island River -->
          <g transform="translate(418, 256)">
            <g class="boat-bob">
              <ellipse cx="0" cy="3.5" rx="7.2" ry="2.4" fill="#E0FBF8" opacity="0.58"/>
              <ellipse cx="0" cy="0.5" rx="5.2" ry="3.2" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.2"/>
              <circle cx="4" cy="-2" r="2.2" fill="#FFFDF8" stroke="#1B314C" stroke-width="1.1"/>
              <polygon points="6.2,-2 8.8,-1.1 6.2,-0.2" fill="#F2B705"/>
            </g>
          </g>
        </g>
      `;
    }
    return '';
  }

  /**
   * Renders 2.5D wooden trestle bridge supports, water-line foam rings, X-bracing, bank abutments,
   * beam fascias, and guardrails for the two ground-level Ferris Island river crossings:
   *  1. Middle River Bridge (t_3_4 <-> t_4_4 at y = 450, x = 382..432)
   *  2. South River Mouth Curved Bridge (t_3_5 <-> t_4_5 at y = 550..535, x = 390..448)
   */
  _renderFerrisMineRiverBridgeSupports(gridW = 10, gridH = 7) {
    const sx = ((gridW * TILE_SIZE) / 1000).toFixed(4);
    const sy = ((gridH * TILE_SIZE) / 700).toFixed(4);

    const waterPier = (x, topY, footY, width = 8) => {
      const h = Math.max(8, footY - topY);
      return `
        <ellipse cx="${x}" cy="${footY + 2}" rx="10.5" ry="3.4" fill="#0F4C75" opacity="0.44"/>
        <ellipse cx="${x}" cy="${footY + 1}" rx="9" ry="2.8" fill="none" stroke="#E8FAFF" stroke-width="1.5" opacity="0.88"/>
        <rect x="${(x - width / 2).toFixed(1)}" y="${topY}" width="${width}" height="${h}" rx="1.6" fill="#7D4E32" stroke="#1B314C" stroke-width="1.4"/>
        <rect x="${(x - width / 2).toFixed(1)}" y="${topY}" width="2.6" height="${h}" rx="1" fill="#C48B56" opacity="0.68"/>
      `;
    };

    const bankAbutment = (x, topY, h = 16) => `
      <rect x="${x - 4.5}" y="${topY}" width="9" height="${h}" rx="1.6" fill="#633D22" stroke="#1B314C" stroke-width="1.4"/>
      <line x1="${x - 4.5}" y1="${topY + 5}" x2="${x + 4.5}" y2="${topY + 5}" stroke="#1B314C" stroke-width="1"/>
      <line x1="${x - 4.5}" y1="${topY + 10}" x2="${x + 4.5}" y2="${topY + 10}" stroke="#1B314C" stroke-width="1"/>
      <rect x="${x - 4.5}" y="${topY}" width="2.6" height="${h}" fill="#A66D40" opacity="0.55"/>
    `;

    const supportsHtml = `
      <g class="ferris-river-bridge-supports" transform="scale(${sx}, ${sy})" pointer-events="none">
        <!-- 1. MIDDLE RIVER WOODEN TRESTLE BRIDGE (y = 450, t_3_4 <-> t_4_4) -->
        <g class="river-bridge-mid">
          <!-- Water drop shadow beneath wooden span -->
          <rect x="383" y="467" width="49" height="14" rx="4" fill="#0B3B59" opacity="0.28"/>
          <!-- Timber Bank Crib Abutments -->
          ${bankAbutment(384, 466, 17)}
          ${bankAbutment(429, 466, 17)}
          <!-- Two Submerged Wooden Trestle Piers + Diagonal X-Bracing -->
          ${waterPier(396, 466, 487, 8)}
          ${waterPier(418, 466, 487, 8)}
          <line x1="399.5" y1="471" x2="414.5" y2="484" stroke="#A86E44" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="414.5" y1="471" x2="399.5" y2="484" stroke="#A86E44" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="396" y1="477.5" x2="418" y2="477.5" stroke="#6B3F25" stroke-width="2.2"/>
          <!-- Side diagonal struts to banks -->
          <line x1="388" y1="478" x2="393" y2="471" stroke="#8C5633" stroke-width="2.1" stroke-linecap="round"/>
          <line x1="425" y1="478" x2="421" y2="471" stroke="#8C5633" stroke-width="2.1" stroke-linecap="round"/>
          <!-- 3D Wooden Beam Side-Fascia directly under the rail deck -->
          <rect x="382" y="466" width="50" height="7.5" rx="1.6" fill="#8C5633" stroke="#1B314C" stroke-width="1.4"/>
          <line x1="384" y1="468.2" x2="430" y2="468.2" stroke="#C8915E" stroke-width="1.1" opacity="0.65"/>
          <!-- Solid Dry Wooden Pedestrian Walkway Deck above the river -->
          <rect x="376" y="433" width="6" height="34" rx="1.2" fill="#C68E53" stroke="#1B314C" stroke-width="1.2"/>
          <rect x="432" y="433" width="5" height="34" rx="1.2" fill="#C68E53" stroke="#1B314C" stroke-width="1.2"/>
          <rect x="381" y="431" width="52" height="38" rx="2" fill="#D4A36A" stroke="#1B314C" stroke-width="1.5"/>
          <rect x="387" y="432" width="6" height="36" fill="#C9965C" opacity="0.55"/>
          <rect x="399" y="432" width="6" height="36" fill="#C9965C" opacity="0.55"/>
          <rect x="411" y="432" width="6" height="36" fill="#C9965C" opacity="0.55"/>
          <rect x="423" y="432" width="6" height="36" fill="#C9965C" opacity="0.55"/>
          <rect x="382" y="443" width="50" height="14" rx="1.5" fill="#E8C18B" opacity="0.45"/>
          <path d="M387,431 V469 M393,431 V469 M399,431 V469 M405,431 V469 M411,431 V469 M417,431 V469 M423,431 V469 M429,431 V469" stroke="#7D4E32" stroke-width="1.15" opacity="0.82"/>
          <line x1="382" y1="435" x2="432" y2="435" stroke="#8C5633" stroke-width="1.2" opacity="0.72"/>
          <line x1="382" y1="465" x2="432" y2="465" stroke="#8C5633" stroke-width="1.2" opacity="0.72"/>
        </g>

        <!-- 2. SOUTH RIVER MOUTH CURVED WOODEN TRESTLE BRIDGE (y = 550..535, t_3_5 <-> t_4_5) -->
        <g class="river-bridge-south">
          <!-- Water drop shadow beneath curved span -->
          <path d="M 391,568 L 400,568 Q 424,567 446,547 L 448,558 Q 424,578 391,579 Z" fill="#0B3B59" opacity="0.28"/>
          <!-- Timber Bank Crib Abutments -->
          ${bankAbutment(391, 566, 17)}
          ${bankAbutment(447, 541, 17)}
          <!-- Three Submerged Wooden Trestle Piers following the Curved River Mouth Span -->
          ${waterPier(402, 566, 588, 8)}
          ${waterPier(421, 562, 584, 8)}
          ${waterPier(438, 550, 573, 8)}
          <!-- Diagonal Wooden X-Bracing & Tie-Beams between Pier 1 <-> Pier 2 <-> Pier 3 -->
          <line x1="405.5" y1="571" x2="417.5" y2="581" stroke="#A86E44" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="417.5" y1="567" x2="405.5" y2="584" stroke="#A86E44" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="402" y1="576.5" x2="421" y2="573.5" stroke="#6B3F25" stroke-width="2.1"/>

          <line x1="424.5" y1="567" x2="434.5" y2="570" stroke="#A86E44" stroke-width="2.3" stroke-linecap="round"/>
          <line x1="434.5" y1="556" x2="424.5" y2="579" stroke="#A86E44" stroke-width="2.3" stroke-linecap="round"/>
          <line x1="421" y1="573.5" x2="438" y2="562.5" stroke="#6B3F25" stroke-width="2.1"/>

          <!-- Curved 3D Wooden Beam Side-Fascia hugging the outer edge of t_3_5 -> t_4_5 -->
          <path d="M 389,566 L 400,566 Q 424,565 446,544 L 449,551 Q 425,573 400,574 L 389,574 Z"
                fill="#8C5633" stroke="#1B314C" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M 391,568.4 L 400,568.4 Q 423,567.4 445,547.2"
                fill="none" stroke="#C8915E" stroke-width="1.1" opacity="0.65" stroke-linecap="round"/>
        </g>
      </g>
    `;

    const railsHtml = `
      <g class="ferris-river-bridge-rails" transform="scale(${sx}, ${sy})" pointer-events="none">
        <!-- Middle River Wooden Guardrails (t_3_4 <-> t_4_4) -->
        <line x1="384" y1="431" x2="430" y2="431" stroke="#1B314C" stroke-width="5.6" stroke-linecap="round"/>
        <line x1="384" y1="431" x2="430" y2="431" stroke="#B87A44" stroke-width="2.8" stroke-linecap="round"/>
        <line x1="384" y1="469" x2="430" y2="469" stroke="#1B314C" stroke-width="5.6" stroke-linecap="round"/>
        <line x1="384" y1="469" x2="430" y2="469" stroke="#B87A44" stroke-width="2.8" stroke-linecap="round"/>
        <circle cx="385" cy="431" r="2.8" fill="#F2B705" stroke="#1B314C" stroke-width="1.2"/>
        <circle cx="407" cy="431" r="2.6" fill="#C48B56" stroke="#1B314C" stroke-width="1.1"/>
        <circle cx="429" cy="431" r="2.8" fill="#F2B705" stroke="#1B314C" stroke-width="1.2"/>
        <circle cx="385" cy="469" r="2.8" fill="#F2B705" stroke="#1B314C" stroke-width="1.2"/>
        <circle cx="407" cy="469" r="2.6" fill="#C48B56" stroke="#1B314C" stroke-width="1.1"/>
        <circle cx="429" cy="469" r="2.8" fill="#F2B705" stroke="#1B314C" stroke-width="1.2"/>

        <!-- South River Mouth Curved Wooden Guardrails (t_3_5 <-> t_4_5) -->
        <path d="M 391,531 L 400,531 Q 416,530 426,519" fill="none" stroke="#1B314C" stroke-width="5.6" stroke-linecap="round"/>
        <path d="M 391,531 L 400,531 Q 416,530 426,519" fill="none" stroke="#B87A44" stroke-width="2.8" stroke-linecap="round"/>
        <path d="M 391,569 L 400,569 Q 425,568 446,547" fill="none" stroke="#1B314C" stroke-width="5.6" stroke-linecap="round"/>
        <path d="M 391,569 L 400,569 Q 425,568 446,547" fill="none" stroke="#B87A44" stroke-width="2.8" stroke-linecap="round"/>
        <circle cx="392" cy="531" r="2.8" fill="#F2B705" stroke="#1B314C" stroke-width="1.2"/>
        <circle cx="425" cy="520" r="2.8" fill="#F2B705" stroke="#1B314C" stroke-width="1.2"/>
        <circle cx="392" cy="569" r="2.8" fill="#F2B705" stroke="#1B314C" stroke-width="1.2"/>
        <circle cx="421" cy="564" r="2.6" fill="#C48B56" stroke="#1B314C" stroke-width="1.1"/>
        <circle cx="445" cy="548" r="2.8" fill="#F2B705" stroke="#1B314C" stroke-width="1.2"/>
      </g>
    `;

    return { supportsHtml, railsHtml };
  }

  // ============================================================================
  // PLAYMOBIL / DUPLO SKYLINE BACK & FOREGROUND VIGNETTES (3 NEW WORLDS)
  // ============================================================================

  _renderPirateBackLandmarks(state) {
    const w = (state.track.gridWidth || 11) * TILE_SIZE;
    const sx = (w / 1100).toFixed(4);
    return `
      <g class="pirate-back-landmarks" transform="scale(${sx}, 1)" pointer-events="none">
        <!-- Distant Misty Ha-Long-Bay Karst Spires & Sea-Arches on Northern Horizon (y = -120..44) -->
        <path d="M90,42 L110,-62 Q132,-88 156,-62 L182,42 Z" fill="#155E75" opacity="0.54"/>
        <path d="M180,42 Q260,-78 350,-48 Q420,-24 468,42 Z" fill="#0E7490" opacity="0.46"/>
        <path d="M724,42 L746,-82 Q782,-112 814,-74 L840,42 Z" fill="#155E75" opacity="0.52"/>
        <path d="M846,42 Q910,-68 994,-38 Q1038,-14 1068,42 Z" fill="#0E7490" opacity="0.45"/>
        <!-- Towering Northern Pale-Limestone Karst Sea-Stack Columns crowned with palms (y = -118..100!) -->
        <g>
          <path d="M46,98 L56,-56 Q82,-86 108,-56 L118,98 Z" fill="#475569" stroke="#1B314C" stroke-width="2.2"/>
          <path d="M56,-54 L80,-78 L80,96 L50,96 Z" fill="#94A3B8" opacity="0.62"/>
          <path d="M54,-56 Q82,-76 112,-56 Q82,-42 54,-56 Z" fill="#40916C" stroke="#1B314C" stroke-width="1.6"/>
          <path d="M82,-60 Q62,-92 42,-80 M82,-60 Q94,-100 120,-84 M82,-60 Q82,-104 82,-112" fill="none" stroke="#2FB36D" stroke-width="5.2" stroke-linecap="round"/>

          <path d="M976,98 L986,-66 Q1014,-96 1042,-66 L1052,98 Z" fill="#475569" stroke="#1B314C" stroke-width="2.2"/>
          <path d="M986,-64 L1012,-88 L1012,96 L980,96 Z" fill="#94A3B8" opacity="0.60"/>
          <path d="M984,-66 Q1014,-86 1046,-66 Q1014,-52 984,-66 Z" fill="#40916C" stroke="#1B314C" stroke-width="1.6"/>
          <path d="M1014,-70 Q994,-104 974,-92 M1014,-70 Q1034,-110 1056,-90" fill="none" stroke="#2FB36D" stroke-width="5.2" stroke-linecap="round"/>
        </g>
        <!-- Distant Pirate Sloop Silhouette sailing the northern sea -->
        <g transform="translate(650, -34) scale(0.76)" opacity="0.66">
          <path d="M-24,22 L24,22 L18,32 L-18,32 Z" fill="#0F172A"/>
          <line x1="0" y1="22" x2="0" y2="-18" stroke="#0F172A" stroke-width="3"/>
          <path d="M-16,-12 Q0,-18 16,-12 Q12,6 16,18 Q0,14 -16,18 Z" fill="#E2E8F0"/>
        </g>
        <!-- Floating tropical sea mist clouds -->
        <ellipse cx="260" cy="-94" rx="92" ry="18" fill="#FFFFFF" opacity="0.30"/>
        <ellipse cx="860" cy="-98" rx="108" ry="20" fill="#FFFFFF" opacity="0.26"/>
      </g>
    `;
  }

  _renderPirateFrontLandmarks(state) {
    const w = (state.track.gridWidth || 11) * TILE_SIZE;
    const h = (state.track.gridHeight || 7) * TILE_SIZE;
    const sx = (w / 1100).toFixed(4);
    return `
      <g class="pirate-front-landmarks" transform="scale(${sx}, 1)" pointer-events="none">
        <!-- Foreground Pale-Limestone Karst Sea-Arch Stacks with soft pulsing foam halos -->
        <ellipse cx="155" cy="${h + 4}" rx="42" ry="8" fill="#E0F7FA" opacity="0.46" class="surf-pulse"/>
        <path d="M124,${h + 12} L134,${h - 40} Q156,${h - 56} 178,${h - 38} L188,${h + 12} Z" fill="#475569" stroke="#1B314C" stroke-width="2"/>
        <path d="M134,${h - 38} L156,${h - 52} L156,${h + 10} L128,${h + 10} Z" fill="#94A3B8" opacity="0.58"/>
        <path d="M132,${h - 38} Q156,${h - 54} 180,${h - 38} Q156,${h - 28} 132,${h - 38} Z" fill="#40A85E" stroke="#1B314C" stroke-width="1.5"/>

        <ellipse cx="960" cy="${h + 4}" rx="38" ry="8" fill="#E0F7FA" opacity="0.44" class="surf-pulse"/>
        <path d="M930,${h + 12} L940,${h - 34} Q960,${h - 50} 980,${h - 34} L992,${h + 12} Z" fill="#475569" stroke="#1B314C" stroke-width="2"/>
        <path d="M940,${h - 32} L960,${h - 46} L960,${h + 10} L934,${h + 10} Z" fill="#94A3B8" opacity="0.55"/>
        <!-- Corner Tropical Palm Frond Vignettes -->
        <g stroke="#1F8A4C" stroke-width="8" stroke-linecap="round" opacity="0.88">
          <path d="M-8,${h + 8} Q26,${h - 40} 68,${h - 24}"/>
          <path d="M-12,${h - 8} Q18,${h - 58} 54,${h - 54}"/>
          <path d="M1108,${h + 8} Q1074,${h - 40} 1032,${h - 24}"/>
          <path d="M1112,${h - 8} Q1082,${h - 58} 1046,${h - 54}"/>
        </g>
      </g>
    `;
  }

  _renderKnightBackLandmarks(state) {
    const w = (state.track.gridWidth || 10) * TILE_SIZE;
    const sx = (w / 1000).toFixed(4);
    const stone = '#94A3B8';
    const stoneMid = '#7C8A9B';
    const roof = '#D9483B';
    return `
      <g class="knight-back-landmarks" transform="scale(${sx}, 1)" pointer-events="none">
        <!-- Rolling Green Broadleaf Hills behind the Northern Castle Lake -->
        <path d="M-30,78 Q150,-46 360,18 Q520,-58 720,14 Q880,-38 1040,78 Z" fill="#4B8E4A" opacity="0.86"/>
        <path d="M-30,82 Q120,-4 300,44 Q480,-20 650,38 Q820,-10 1040,82 Q910,88 760,76 Q580,74 420,86 Q240,72 90,86 Z" fill="#5CA358"/>
        <!-- Towering Northern Gray-Brick Fortress Curtain Wall, Twin Round Turrets & Abbey Cathedral Spire -->
        <g>
          <rect x="210" y="14" width="580" height="62" fill="${stoneMid}" stroke="#1B314C" stroke-width="2.3"/>
          <path d="M210,30 L790,30 M210,46 L790,46 M210,62 L790,62 M260,14 L260,30 M320,30 L320,46 M380,14 L380,30 M440,30 L440,46 M580,14 L580,30 M640,30 L640,46 M700,14 L700,30 M740,46 L740,62" stroke="#475569" stroke-width="1.35" opacity="0.72"/>
          <polygon points="204,18 220,2 780,2 796,18" fill="${roof}" stroke="#1B314C" stroke-width="2"/>
          <!-- Left Round Turret -->
          <rect x="184" y="-36" width="46" height="112" rx="4" fill="${stone}" stroke="#1B314C" stroke-width="2.3"/>
          <path d="M184,-16 L230,-16 M184,4 L230,4 M184,24 L230,24 M184,44 L230,44" stroke="#475569" stroke-width="1.2" opacity="0.68"/>
          <polygon points="178,-34 207,-88 236,-34" fill="${roof}" stroke="#1B314C" stroke-width="2.2"/>
          <line x1="207" y1="-88" x2="207" y2="-104" stroke="#1B314C" stroke-width="2"/>
          <polygon points="207,-104 227,-97 207,-90" fill="#DC2626" stroke="#1B314C" stroke-width="1.2" class="pennant-wave"/>
          <!-- Center Tall Gothic Abbey Cathedral Spire & Rose Window -->
          <rect x="460" y="-56" width="80" height="132" rx="2" fill="${stone}" stroke="#1B314C" stroke-width="2.4"/>
          <path d="M460,-10 L540,-10 M460,12 L540,12 M460,34 L540,34 M460,56 L540,56" stroke="#475569" stroke-width="1.25" opacity="0.68"/>
          <circle cx="500" cy="-30" r="12" fill="#1E293B" stroke="#1B314C" stroke-width="1.8"/>
          <circle cx="500" cy="-30" r="8.5" fill="#FDE047"/>
          <polygon points="452,-54 500,-112 548,-54" fill="#475569" stroke="#1B314C" stroke-width="2.3"/>
          <line x1="500" y1="-112" x2="500" y2="-124" stroke="#1B314C" stroke-width="2.4"/>
          <line x1="493" y1="-118" x2="507" y2="-118" stroke="#1B314C" stroke-width="2.2"/>
          <!-- Right Round Turret -->
          <rect x="770" y="-36" width="46" height="112" rx="4" fill="${stone}" stroke="#1B314C" stroke-width="2.3"/>
          <path d="M770,-16 L816,-16 M770,4 L816,4 M770,24 L816,24 M770,44 L816,44" stroke="#475569" stroke-width="1.2" opacity="0.68"/>
          <polygon points="764,-34 793,-88 822,-34" fill="${roof}" stroke="#1B314C" stroke-width="2.2"/>
          <line x1="793" y1="-88" x2="793" y2="-104" stroke="#1B314C" stroke-width="2"/>
          <polygon points="793,-104 813,-97 793,-90" fill="#1D4ED8" stroke="#1B314C" stroke-width="1.2" class="pennant-wave"/>
        </g>
        <!-- Sculpted Gray-Brick Arch Road Bridge spanning ABOVE the Southern Meadow Brook -->
        <g class="knight-south-road-bridge">
          <rect x="286" y="604" width="128" height="64" rx="4" fill="#94A3B8" stroke="#1B314C" stroke-width="2.2"/>
          <rect x="298" y="608" width="104" height="56" fill="#7C8A9B"/>
          <!-- Low Gray-Brick Side Parapets & Arch Coping -->
          <rect x="284" y="604" width="12" height="64" rx="2" fill="#64748B" stroke="#1B314C" stroke-width="1.8"/>
          <rect x="404" y="604" width="12" height="64" rx="2" fill="#64748B" stroke="#1B314C" stroke-width="1.8"/>
          <rect x="282" y="602" width="16" height="8" rx="2" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.4"/>
          <rect x="402" y="602" width="16" height="8" rx="2" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.4"/>
          <rect x="282" y="662" width="16" height="8" rx="2" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.4"/>
          <rect x="402" y="662" width="16" height="8" rx="2" fill="#CBD5E1" stroke="#1B314C" stroke-width="1.4"/>
          <!-- Cobblestone deck stripes -->
          <path d="M308,624 L392,624 M308,646 L392,646" stroke="#475569" stroke-width="2" stroke-dasharray="14 8" opacity="0.65"/>
        </g>
        <!-- Soft Playmobil clouds -->
        <ellipse cx="140" cy="-84" rx="62" ry="16" fill="#FFFFFF" opacity="0.6"/>
        <ellipse cx="860" cy="-88" rx="70" ry="17" fill="#FFFFFF" opacity="0.55"/>
      </g>
    `;
  }

  _renderKnightFrontLandmarks(state) {
    const w = (state.track.gridWidth || 10) * TILE_SIZE;
    const h = (state.track.gridHeight || 7) * TILE_SIZE;
    const sx = (w / 1000).toFixed(4);
    return `
      <g class="knight-front-landmarks" transform="scale(${sx}, 1)" pointer-events="none">
        <!-- Imposing Foreground Southern Outer Gray-Brick Curtain Walls & Bastion Turrets -->
        <g>
          <!-- West Foreground Curtain Wall (x=120..280) -->
          <rect x="120" y="${h - 24}" width="160" height="44" rx="2" fill="#7C8A9B" stroke="#1B314C" stroke-width="2.2"/>
          <path d="M120,${h - 10} L280,${h - 10} M120,${h + 4} L280,${h + 4} M160,${h - 24} L160,${h - 10} M200,${h - 10} L200,${h + 4} M240,${h - 24} L240,${h - 10}" stroke="#475569" stroke-width="1.3" opacity="0.78"/>
          <polygon points="118,${h - 22} 126,${h - 34} 274,${h - 34} 282,${h - 22}" fill="#D9483B" stroke="#1B314C" stroke-width="2"/>
          <rect x="98" y="${h - 52}" width="32" height="72" rx="3" fill="#94A3B8" stroke="#1B314C" stroke-width="2.2"/>
          <path d="M98,${h - 34} L130,${h - 34} M98,${h - 16} L130,${h - 16} M98,${h + 2} L130,${h + 2}" stroke="#475569" stroke-width="1.2" opacity="0.72"/>
          <polygon points="94,${h - 50} 114,${h - 82} 134,${h - 50}" fill="#D9483B" stroke="#1B314C" stroke-width="2"/>
          <line x1="114" y1="${h - 82}" x2="114" y2="${h - 94}" stroke="#1B314C" stroke-width="2"/>
          <polygon points="114,${h - 94} 130,${h - 88} 114,${h - 82}" fill="#DC2626" stroke="#1B314C" stroke-width="1.2" class="pennant-wave"/>
          <!-- East Foreground Curtain Wall (x=420..680) -->
          <rect x="420" y="${h - 24}" width="260" height="44" rx="2" fill="#7C8A9B" stroke="#1B314C" stroke-width="2.2"/>
          <path d="M420,${h - 10} L680,${h - 10} M420,${h + 4} L680,${h + 4} M470,${h - 24} L470,${h - 10} M520,${h - 10} L520,${h + 4} M580,${h - 24} L580,${h - 10} M630,${h - 10} L630,${h + 4}" stroke="#475569" stroke-width="1.3" opacity="0.78"/>
          <polygon points="418,${h - 22} 426,${h - 34} 674,${h - 34} 682,${h - 22}" fill="#D9483B" stroke="#1B314C" stroke-width="2"/>
          <rect x="668" y="${h - 52}" width="32" height="72" rx="3" fill="#94A3B8" stroke="#1B314C" stroke-width="2.2"/>
          <path d="M668,${h - 34} L700,${h - 34} M668,${h - 16} L700,${h - 16} M668,${h + 2} L700,${h + 2}" stroke="#475569" stroke-width="1.2" opacity="0.72"/>
          <polygon points="664,${h - 50} 684,${h - 82} 704,${h - 50}" fill="#D9483B" stroke="#1B314C" stroke-width="2"/>
          <line x1="684" y1="${h - 82}" x2="684" y2="${h - 94}" stroke="#1B314C" stroke-width="2"/>
          <polygon points="684,${h - 94} 700,${h - 88} 684,${h - 82}" fill="#1D4ED8" stroke="#1B314C" stroke-width="1.2" class="pennant-wave"/>
        </g>
        <!-- Heraldic Banner Posts framing the southern approach road -->
        <g transform="translate(274, ${h - 26})">
          <line x1="0" y1="24" x2="0" y2="-18" stroke="#5C3A21" stroke-width="3.4"/>
          <polygon points="0,-18 22,-11 0,-4" fill="#DC2626" stroke="#1B314C" stroke-width="1.4" class="pennant-wave"/>
        </g>
        <g transform="translate(426, ${h - 26})">
          <line x1="0" y1="24" x2="0" y2="-18" stroke="#5C3A21" stroke-width="3.4"/>
          <polygon points="0,-18 -22,-11 0,-4" fill="#1D4ED8" stroke="#1B314C" stroke-width="1.4" class="pennant-wave"/>
        </g>
        <!-- Corner Playmobil Broadleaf Trees -->
        <circle cx="28" cy="${h + 4}" r="30" fill="#1F6E43" stroke="#1B314C" stroke-width="2"/>
        <circle cx="64" cy="${h + 12}" r="24" fill="#38A169" stroke="#1B314C" stroke-width="1.8"/>
        <circle cx="972" cy="${h + 4}" r="30" fill="#1F6E43" stroke="#1B314C" stroke-width="2"/>
        <circle cx="936" cy="${h + 12}" r="24" fill="#38A169" stroke="#1B314C" stroke-width="1.8"/>
      </g>
    `;
  }

  _renderAlpineBackLandmarks(state) {
    const w = (state.track.gridWidth || 10) * TILE_SIZE;
    const sx = (w / 1000).toFixed(4);
    return `
      <g class="alpine-back-landmarks" transform="scale(${sx}, 1)" pointer-events="none">
        <!-- Monumental Northern Snow-Capped Dolomite / Alps Panorama (y = -124..110!) -->
        <g>
          <polygon points="-40,94 96,-72 232,94" fill="#64748B" stroke="#1B314C" stroke-width="2.2" stroke-linejoin="round"/>
          <polygon points="96,-72 148,-14 104,-20 86,-6 64,-20" fill="#FFFFFF"/>
          <polygon points="168,94 318,-112 476,94" fill="#475569" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
          <polygon points="318,-112 388,-24 332,-34 310,-12 282,-32 254,-22" fill="#FFFFFF"/>
          <polygon points="418,94 584,-124 752,94" fill="#64748B" stroke="#1B314C" stroke-width="2.5" stroke-linejoin="round"/>
          <polygon points="584,-124 752,94 584,94 568,-32" fill="#334155" opacity="0.65"/>
          <polygon points="584,-124 662,-26 598,-36 574,-10 544,-32 512,-20" fill="#FFFFFF"/>
          <polygon points="698,94 868,-102 1040,94" fill="#475569" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>
          <polygon points="868,-102 936,-22 878,-34 854,-12 824,-28" fill="#E2E8F0"/>
        </g>
        <!-- Pine Tree-Line Ridge -->
        <path d="M-20,94 Q180,34 400,66 Q650,24 1020,86 L1020,120 L-20,120 Z" fill="#2D6A4F" opacity="0.82"/>
        <!-- Perched Timber Bergstation Chalet & Spanning Cable Car (Seilbahn) -->
        <g transform="translate(838, -48)">
          <rect x="0" y="0" width="38" height="22" rx="2" fill="#9C6B43" stroke="#1B314C" stroke-width="1.6"/>
          <polygon points="-4,2 19,-14 42,2" fill="#475569" stroke="#1B314C" stroke-width="1.6"/>
          <rect x="8" y="6" width="8" height="8" rx="1" fill="#FDE047"/>
          <rect x="22" y="6" width="8" height="8" rx="1" fill="#FDE047"/>
        </g>
        <path d="M180,18 Q510,-16 838,-34" fill="none" stroke="#1E293B" stroke-width="2"/>
        <g transform="translate(476, -8)" class="boat-bob">
          <line x1="0" y1="-8" x2="0" y2="4" stroke="#1E293B" stroke-width="2"/>
          <rect x="-12" y="4" width="24" height="16" rx="4" fill="#DC2626" stroke="#1B314C" stroke-width="1.8"/>
          <rect x="-8" y="7" width="7" height="7" rx="1" fill="#BAE6FD"/>
          <rect x="1" y="7" width="7" height="7" rx="1" fill="#BAE6FD"/>
        </g>
        <!-- Rustic Wooden Footbridge spanning ABOVE the Glacier Gorge River (620, 635)! -->
        <g transform="translate(620, 635)">
          <rect x="-32" y="-10" width="64" height="20" rx="3" fill="#8C5A3C" stroke="#1B314C" stroke-width="1.9"/>
          <path d="M-20,-10 L-20,10 M-7,-10 L-7,10 M6,-10 L6,10 M19,-10 L19,10" stroke="#5C3A21" stroke-width="1.6"/>
          <line x1="-32" y1="-11" x2="32" y2="-11" stroke="#5C3A21" stroke-width="2.4"/>
          <line x1="-32" y1="11" x2="32" y2="11" stroke="#5C3A21" stroke-width="2.4"/>
        </g>
      </g>
    `;
  }

  _renderAlpineFrontLandmarks(state) {
    const w = (state.track.gridWidth || 10) * TILE_SIZE;
    const h = (state.track.gridHeight || 7) * TILE_SIZE;
    const sx = (w / 1000).toFixed(4);
    return `
      <g class="alpine-front-landmarks" transform="scale(${sx}, 1)" pointer-events="none">
        <!-- Foreground Alpine Rock Outcrops, Wildflowers & Tall Framing Conifers -->
        <path d="M-12,${h + 12} Q22,${h - 32} 66,${h - 14} Q86,${h - 4} 92,${h + 12} Z" fill="#64748B" stroke="#1B314C" stroke-width="2"/>
        <polygon points="18,${h - 68} -4,${h - 12} 40,${h - 12}" fill="#1F5E3F" stroke="#1B314C" stroke-width="1.8"/>
        <polygon points="18,${h - 90} 0,${h - 38} 36,${h - 38}" fill="#2D6A4F" stroke="#1B314C" stroke-width="1.8"/>
        <path d="M1012,${h + 12} Q978,${h - 32} 934,${h - 14} Q914,${h - 4} 908,${h + 12} Z" fill="#64748B" stroke="#1B314C" stroke-width="2"/>
        <polygon points="982,${h - 68} 960,${h - 12} 1004,${h - 12}" fill="#1F5E3F" stroke="#1B314C" stroke-width="1.8"/>
        <polygon points="982,${h - 90} 964,${h - 38} 1000,${h - 38}" fill="#2D6A4F" stroke="#1B314C" stroke-width="1.8"/>
        <circle cx="52" cy="${h - 4}" r="3.4" fill="#FDE047"/><circle cx="64" cy="${h + 2}" r="3" fill="#F87171"/>
        <circle cx="944" cy="${h - 4}" r="3.4" fill="#FDE047"/><circle cx="932" cy="${h + 2}" r="3" fill="#FFFFFF"/>
      </g>
    `;
  }

  /**
   * Background landmarks slot (kept empty on ferris_mine so the Giant Hero Ferris Wheel renders
   * in _renderFerrisMineFrontLandmarks IN FRONT of the northern elevated rail!).
   */
  _renderFerrisMineBackLandmarks() {
    return '';
  }

  /**
   * Foreground Clickable Hero Landmarks (rendered IN FRONT of rails & trains!):
   *  - BIG Giant Illuminated Hero Ferris Wheel (r = 74, grounded at y = 174..187 IN FRONT of the elevated rail!)
   *  - WONDER BAY Entrance Arch cleanly aligned at x=346 (ZERO overlap with Promenaden-Schranke at x=250!)
   *  - Fireworks Pier moored cleanly to Ferris Island's western sandy shore!
   */
  _renderFerrisMineFrontLandmarks(state) {
    const w = (state.track.gridWidth || 10) * TILE_SIZE;
    const h = (state.track.gridHeight || 7) * TILE_SIZE;
    const sx = (w / 1000).toFixed(4);
    const sy = (h / 700).toFixed(4);
    const isDash = this.mode === 'dashboard';
    const clickAttr = (action) =>
      isDash ? `data-map-action="${action}" class="svg-attraction-clickable" style="cursor:pointer"` : '';

    const fCx = 248;
    const fCy = 98;
    const fR = 74;
    const gondolaCols = [
      '#FF595E', '#FFCA3A', '#2FB36D', '#2D8CE0', '#A855F7', '#FF85A1',
      '#FF595E', '#FFCA3A', '#2FB36D', '#2D8CE0', '#A855F7', '#FF85A1',
    ];
    let fSpokes = '';
    let fGondolas = '';
    let fBulbs = '';
    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI * 2) / 12;
      const gx = fCx + fR * Math.cos(ang);
      const gy = fCy + fR * Math.sin(ang);
      fSpokes += `<line x1="${fCx}" y1="${fCy}" x2="${gx.toFixed(1)}" y2="${gy.toFixed(1)}" stroke="#FFFDF8" stroke-width="2" opacity="0.9"/>`;
      fGondolas += `
        <g transform="translate(${gx.toFixed(1)}, ${gy.toFixed(1)})">
          <g class="hero-ferris-gondola">
            <line x1="0" y1="0" x2="0" y2="5.5" stroke="#1B314C" stroke-width="1.6"/>
            <rect x="-7.5" y="5" width="15" height="10.5" rx="3.8" fill="${gondolaCols[i]}" stroke="#1B314C" stroke-width="1.8"/>
            <rect x="-4.5" y="6.8" width="9" height="3.8" rx="1.4" fill="#FFFDF8" opacity="0.76"/>
          </g>
        </g>
      `;
    }
    for (let i = 0; i < 24; i++) {
      const ang = (i * Math.PI * 2) / 24;
      const bx = fCx + (fR - 6) * Math.cos(ang);
      const by = fCy + (fR - 6) * Math.sin(ang);
      const bCol = i % 3 === 0 ? '#FFE066' : i % 3 === 1 ? '#FF85A1' : '#7DD3FC';
      fBulbs += `<circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="3.4" fill="${bCol}" class="hero-ferris-bulb ${i % 2 ? 'fairy-twinkle-a' : 'fairy-twinkle-b'}"/>`;
    }

    return `
      <g class="ferris-mine-front-landmarks" transform="scale(${sx}, ${sy})">
        <!-- BIG GIANT ILLUMINATED HERO FERRIS WHEEL IN FRONT OF THE RAIL (Clickable!) -->
        <g ${clickAttr('ferris')}>
          <ellipse cx="${fCx}" cy="184" rx="64" ry="11" fill="#0D1F33" opacity="0.28"/>
          <path d="M ${fCx - 44},182 L ${fCx},${fCy} L ${fCx + 44},182" fill="none" stroke="#1B314C" stroke-width="8.6" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M ${fCx - 44},182 L ${fCx},${fCy} L ${fCx + 44},182" fill="none" stroke="#E2E8F0" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
          <!-- Festive Ticket & Boarding Deck planted solidly on Ferris Overlook -->
          <rect x="${fCx - 54}" y="174" width="108" height="13" rx="4.5" fill="#D84B55" stroke="#1B314C" stroke-width="2.2"/>
          <rect x="${fCx - 38}" y="177" width="76" height="6" rx="2.5" fill="#F2B705"/>
          <g class="hero-ferris-rotor">
            ${fSpokes}
            <circle cx="${fCx}" cy="${fCy}" r="${fR}" fill="none" stroke="#1B314C" stroke-width="6.6"/>
            <circle cx="${fCx}" cy="${fCy}" r="${fR}" fill="none" stroke="#FFFDF8" stroke-width="3.2"/>
            <circle cx="${fCx}" cy="${fCy}" r="${fR - 14}" fill="none" stroke="#FFCA3A" stroke-width="2.4" stroke-dasharray="6 5"/>
            <circle cx="${fCx}" cy="${fCy}" r="34" fill="none" stroke="#7DD3FC" stroke-width="2"/>
            ${fBulbs}
            ${fGondolas}
          </g>
          <circle cx="${fCx}" cy="${fCy}" r="14" fill="#F2B705" stroke="#1B314C" stroke-width="2.5"/>
          <circle cx="${fCx}" cy="${fCy}" r="6.8" fill="#FFF9C4" class="hero-ferris-bulb fairy-twinkle-a"/>
        </g>

        <!-- WONDER BAY Entrance Arch at Harbor Promenade (x=346, y=640 — completely clear of Schranke!) -->
        <g ${clickAttr('entrance')} transform="translate(346, 638) scale(0.92)">
          <ellipse cx="0" cy="18" rx="72" ry="8.5" fill="#0D1F33" opacity="0.26"/>
          <rect x="-64" y="-19" width="19" height="34" rx="4" fill="#2D5DA1" stroke="#1B314C" stroke-width="2.1"/>
          <rect x="45" y="-19" width="19" height="34" rx="4" fill="#2D5DA1" stroke="#1B314C" stroke-width="2.1"/>
          <polygon points="-68,-19 -54,-35 -41,-19" fill="#D84B55" stroke="#1B314C" stroke-width="1.9" stroke-linejoin="round"/>
          <polygon points="41,-19 54,-35 68,-19" fill="#D84B55" stroke="#1B314C" stroke-width="1.9" stroke-linejoin="round"/>
          <polygon points="-54,-35 -43,-31 -54,-27" fill="#F2B705" stroke="#1B314C" stroke-width="1.1" class="pennant-wave"/>
          <polygon points="54,-35 65,-31 54,-27" fill="#F2B705" stroke="#1B314C" stroke-width="1.1" class="pennant-wave"/>
          <rect x="-56" y="-25" width="112" height="22" rx="7" fill="#1D4ED8" stroke="#F2B705" stroke-width="2.5"/>
          <rect x="-53" y="-22" width="106" height="16" rx="5" fill="#1E3A8A"/>
          <text x="0" y="-10" text-anchor="middle" font-family="Fredoka, sans-serif" font-size="12" font-weight="700" letter-spacing="1" fill="#FFFDF8">WONDER BAY</text>
          <circle cx="-46" cy="-25" r="2.1" fill="#FFF9C4" class="park-light-bulb fairy-twinkle-a"/>
          <circle cx="0"   cy="-25" r="2.1" fill="#FFF9C4" class="park-light-bulb fairy-twinkle-b"/>
          <circle cx="46"  cy="-25" r="2.1" fill="#FFF9C4" class="park-light-bulb fairy-twinkle-a"/>
        </g>

        <!-- Clickable Wooden Fireworks Pier extending cleanly from Ferris Island's West Beach -->
        <g ${clickAttr('fireworks')} transform="translate(86, 266)">
          <rect x="-20" y="-14" width="44" height="28" rx="5" fill="#B87A44" stroke="#1B314C" stroke-width="2"/>
          <path d="M-8,-12 L-8,12 M4,-12 L4,12 M16,-12 L16,12" stroke="#7D4E32" stroke-width="1.6"/>
          <rect x="-13" y="-10" width="22" height="20" rx="4.5" fill="#D84B55" stroke="#1B314C" stroke-width="1.8"/>
          <text x="-2" y="4.5" text-anchor="middle" font-size="13">🎆</text>
        </g>
      </g>
    `;
  }

  _renderChristmasLivingRoomFrontLandmarks() {
    const isDash = this.mode === 'dashboard';
    const clickAttr = (action) =>
      isDash ? `data-map-action="${action}" class="svg-attraction-clickable" style="cursor:pointer"` : '';

    // HUGE Centerpiece Christmas Tree whose trunk base stands centered on the rug (500, 425)
    const tx = 500;
    const ty = 307;

    // Varied balls (glossy & matte) in Gold, Green, and Beige
    const balls = [
      // Tier 1 (top)
      [-14, -184, 6.2, '#D4AF37', '#FFF4C2'], [16, -172, 6.8, '#ECE2CE', '#FFFFFF'],
      [2, -150, 7.2, '#1E6B47', '#74B896'],
      // Tier 2
      [-34, -138, 7.6, '#ECE2CE', '#FFFFFF'], [32, -130, 7.4, '#D4AF37', '#FFF4C2'],
      [-12, -116, 8.6, '#2C5941', '#82B99B'], [18, -104, 8.2, '#D4C2A1', '#FFFDF8'],
      // Tier 3
      [-58, -86, 8.8, '#D4AF37', '#FFF4C2'], [-26, -74, 9.5, '#5E8366', '#B2D1B8'],
      [10, -78, 8.4, '#ECE2CE', '#FFFFFF'], [52, -76, 9.2, '#1E6B47', '#74B896'],
      [-4, -46, 10.2, '#D4AF37', '#FFF4C2'], [38, -44, 8.6, '#D4C2A1', '#FFFDF8'],
      // Tier 4
      [-84, -22, 9.8, '#5E8366', '#B2D1B8'], [-48, -14, 10.6, '#ECE2CE', '#FFFFFF'],
      [-14, -6, 9.4, '#2C5941', '#82B99B'], [26, -10, 11.0, '#D4AF37', '#FFF4C2'],
      [74, -18, 9.6, '#D4C2A1', '#FFFDF8'], [-66, 20, 8.8, '#D4AF37', '#FFF4C2'],
      [56, 22, 10.4, '#1E6B47', '#74B896'],
      // Tier 5 (bottom lush boughs)
      [-108, 46, 10.6, '#D4AF37', '#FFF4C2'], [-68, 58, 11.2, '#1E6B47', '#74B896'],
      [-28, 62, 10.2, '#ECE2CE', '#FFFFFF'], [12, 56, 11.5, '#D4C2A1', '#FFFDF8'],
      [54, 62, 10.8, '#D4AF37', '#FFF4C2'], [98, 48, 10.4, '#5E8366', '#B2D1B8'],
      [-88, 86, 9.6, '#ECE2CE', '#FFFFFF'], [-42, 94, 10.4, '#D4AF37', '#FFF4C2'],
      [34, 92, 10.2, '#2C5941', '#82B99B'], [82, 84, 9.8, '#D4C2A1', '#FFFDF8'],
    ];

    const ballsMarkup = balls
      .map(
        ([bx, by, r, fill, hi]) => `
        <g transform="translate(${tx + bx}, ${ty + by})">
          <rect x="-2.2" y="${(-r - 2.6).toFixed(1)}" width="4.4" height="3.4" rx="1" fill="#B68D2C" stroke="#1B314C" stroke-width="0.9"/>
          <circle cx="0" cy="0" r="${r}" fill="${fill}" stroke="#1B314C" stroke-width="1.5"/>
          <circle cx="${(-r * 0.32).toFixed(1)}" cy="${(-r * 0.32).toFixed(1)}" r="${(r * 0.32).toFixed(1)}" fill="${hi}" opacity="0.72"/>
        </g>`
      )
      .join('');

    // Delicate faceted glass teardrop ornaments (Glastropfen) in gold, emerald green & pearl beige
    const glassTears = [
      [-26, -158, 0.85, 'url(#tear-gold)', '#FFF8DC'],
      [24, -148, 0.85, 'url(#tear-beige)', '#FFFFFF'],
      [-46, -104, 0.95, 'url(#tear-green)', '#D1FAE5'],
      [44, -98, 0.95, 'url(#tear-gold)', '#FFF8DC'],
      [-74, -44, 1.05, 'url(#tear-beige)', '#FFFFFF'],
      [68, -40, 1.05, 'url(#tear-green)', '#D1FAE5'],
      [-98, 18, 1.1, 'url(#tear-gold)', '#FFF8DC'],
      [-18, 28, 1.0, 'url(#tear-beige)', '#FFFFFF'],
      [18, 22, 1.05, 'url(#tear-green)', '#D1FAE5'],
      [92, 16, 1.1, 'url(#tear-gold)', '#FFF8DC'],
      [-122, 74, 1.15, 'url(#tear-green)', '#D1FAE5'],
      [-58, 86, 1.1, 'url(#tear-gold)', '#FFF8DC'],
      [0, 88, 1.15, 'url(#tear-beige)', '#FFFFFF'],
      [68, 86, 1.1, 'url(#tear-gold)', '#FFF8DC'],
      [118, 74, 1.15, 'url(#tear-beige)', '#FFFFFF'],
    ];

    const tearsMarkup = glassTears
      .map(
        ([gx, gy, sc, fillUrl, sheen]) => `
        <g transform="translate(${tx + gx}, ${ty + gy}) scale(${sc})">
          <line x1="0" y1="-9" x2="0" y2="-4" stroke="#D4AF37" stroke-width="1.4"/>
          <path d="M 0,-4 C 3.5,2 6.8,7.5 6.5,12.5 C 6.2,17.2 3.3,20 0,20 C -3.3,20 -6.2,17.2 -6.5,12.5 C -6.8,7.5 -3.5,2 0,-4 Z"
                fill="${fillUrl}" stroke="#1B314C" stroke-width="1.35" stroke-linejoin="round"/>
          <path d="M -2.2,4 C -3.4,8 -3.6,12.5 -2.2,16" fill="none" stroke="${sheen}" stroke-width="1.7" stroke-linecap="round" opacity="0.88"/>
          <circle cx="2" cy="14" r="1.4" fill="${sheen}" opacity="0.7"/>
        </g>`
      )
      .join('');

    // Sculpted satin bows (Schleifen) in gold, champagne beige & sage green
    const bows = [
      [0, -162, 0.78, '#D4AF37', '#F6DC88'],
      [-28, -90, 0.88, '#EFE4CE', '#FFFDF8'],
      [34, -64, 0.88, '#5E8366', '#9DC0A5'],
      [-52, 8, 0.96, '#D4AF37', '#F6DC88'],
      [48, 10, 0.96, '#EFE4CE', '#FFFDF8'],
      [-14, 52, 1.0, '#5E8366', '#9DC0A5'],
      [76, 60, 0.96, '#D4AF37', '#F6DC88'],
      [-76, 62, 0.96, '#EFE4CE', '#FFFDF8'],
    ];

    const bowsMarkup = bows
      .map(
        ([bx, by, sc, mainCol, hiCol]) => `
        <g transform="translate(${tx + bx}, ${ty + by}) scale(${sc})">
          <!-- Hanging ribbon tails -->
          <path d="M -2,2 L -11,18 L -5,15 L -1,3 Z" fill="${mainCol}" stroke="#1B314C" stroke-width="1.2" stroke-linejoin="round"/>
          <path d="M 2,2 L 11,18 L 5,15 L 1,3 Z" fill="${mainCol}" stroke="#1B314C" stroke-width="1.2" stroke-linejoin="round"/>
          <!-- Left & right bow loops -->
          <path d="M 0,0 C -11,-9 -16,-3 -14,3 C -12,7 -5,4 0,1 Z" fill="${mainCol}" stroke="#1B314C" stroke-width="1.3" stroke-linejoin="round"/>
          <path d="M 0,0 C 11,-9 16,-3 14,3 C 12,7 5,4 0,1 Z" fill="${mainCol}" stroke="#1B314C" stroke-width="1.3" stroke-linejoin="round"/>
          <ellipse cx="-6.5" cy="-1.5" rx="3.2" ry="1.5" fill="${hiCol}" opacity="0.7"/>
          <ellipse cx="6.5" cy="-1.5" rx="3.2" ry="1.5" fill="${hiCol}" opacity="0.7"/>
          <circle cx="0" cy="0.5" r="3.1" fill="${hiCol}" stroke="#1B314C" stroke-width="1.2"/>
        </g>`
      )
      .join('');

    // Soft warm champagne-gold micro fairy lights
    const bulbs = [
      [-8, -196, 'a'], [12, -182, 'b'], [-22, -162, 'c'], [22, -156, 'a'],
      [-40, -124, 'b'], [-6, -132, 'c'], [36, -118, 'a'],
      [-62, -72, 'a'], [-20, -64, 'b'], [20, -68, 'c'], [62, -62, 'a'],
      [-86, -12, 'c'], [-38, -24, 'a'], [8, -28, 'b'], [48, -22, 'c'], [84, -8, 'a'],
      [-110, 42, 'a'], [-64, 46, 'b'], [-16, 38, 'c'], [34, 42, 'a'], [84, 38, 'b'], [114, 52, 'c'],
      [-126, 86, 'b'], [-72, 98, 'a'], [-22, 102, 'c'], [26, 100, 'b'], [76, 96, 'a'], [122, 86, 'c'],
    ];

    const bulbMarkup = bulbs
      .map(
        ([bx, by, cls]) =>
          `<circle cx="${tx + bx}" cy="${ty + by}" r="3.4" fill="#FFF4B8" stroke="#B68D2C" stroke-width="0.9" class="xmas-light-bulb xmas-light-${cls}"/>`
      )
      .join('');

    return `
      <g class="christmas-living-room-landmarks">
        <defs>
          <linearGradient id="tear-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#FFF5CC" stop-opacity="0.95"/>
            <stop offset="50%" stop-color="#E8CA6B" stop-opacity="0.82"/>
            <stop offset="100%" stop-color="#9A721C" stop-opacity="0.9"/>
          </linearGradient>
          <linearGradient id="tear-green" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#D1FAE5" stop-opacity="0.92"/>
            <stop offset="50%" stop-color="#2E8B57" stop-opacity="0.78"/>
            <stop offset="100%" stop-color="#12452B" stop-opacity="0.9"/>
          </linearGradient>
          <linearGradient id="tear-beige" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.95"/>
            <stop offset="50%" stop-color="#EFE4CE" stop-opacity="0.84"/>
            <stop offset="100%" stop-color="#B8A37E" stop-opacity="0.9"/>
          </linearGradient>
        </defs>

        <!-- HUGE Centerpiece Interactive Christmas Tree placed directly on the floor rug -->
        <g ${clickAttr('christmas_tree')} transform="translate(500, 425) scale(1.36) translate(-500, -425)">
          <!-- Minimal Dark-Iron Cross Stand + Sturdy Wooden Trunk directly on the Floor Rug -->
          <ellipse cx="${tx}" cy="${ty + 118}" rx="42" ry="12" fill="#132338" opacity="0.28"/>
          <path d="M ${tx - 34},${ty + 118} L ${tx + 34},${ty + 118} M ${tx - 16},${ty + 110} L ${tx + 16},${ty + 124}"
                stroke="#1F3B2C" stroke-width="5.5" stroke-linecap="round"/>
          <rect x="${tx - 15}" y="${ty + 94}" width="30" height="27" rx="5" fill="#5C3A21" stroke="#1B314C" stroke-width="2.2"/>

          <!-- 5 Richly Layered Scalloped Evergreen Pine Tiers -->
          <path d="M ${tx},${ty - 48} C ${tx - 58},${ty + 14} ${tx - 115},${ty + 62} ${tx - 152},${ty + 102}
                   Q ${tx - 110},${ty + 120} ${tx - 74},${ty + 106}
                   Q ${tx - 36},${ty + 124} ${tx},${ty + 112}
                   Q ${tx + 36},${ty + 124} ${tx + 74},${ty + 106}
                   Q ${tx + 110},${ty + 120} ${tx + 152},${ty + 102}
                   C ${tx + 115},${ty + 62} ${tx + 58},${ty + 14} ${tx},${ty - 48} Z"
                fill="#123524" stroke="#1B314C" stroke-width="2.8" stroke-linejoin="round"/>

          <path d="M ${tx},${ty - 96} C ${tx - 48},${ty - 36} ${tx - 98},${ty + 10} ${tx - 132},${ty + 48}
                   Q ${tx - 92},${ty + 65} ${tx - 62},${ty + 52}
                   Q ${tx - 30},${ty + 68} ${tx},${ty + 56}
                   Q ${tx + 30},${ty + 68} ${tx + 62},${ty + 52}
                   Q ${tx + 92},${ty + 65} ${tx + 132},${ty + 48}
                   C ${tx + 98},${ty + 10} ${tx + 48},${ty - 36} ${tx},${ty - 96} Z"
                fill="#184A32" stroke="#1B314C" stroke-width="2.6" stroke-linejoin="round"/>

          <path d="M ${tx},${ty - 144} C ${tx - 40},${ty - 92} ${tx - 78},${ty - 46} ${tx - 108},${ty - 12}
                   Q ${tx - 74},${ty + 4} ${tx - 46},${ty - 8}
                   Q ${tx - 22},${ty + 7} ${tx},${ty - 4}
                   Q ${tx + 22},${ty + 7} ${tx + 46},${ty - 8}
                   Q ${tx + 74},${ty + 4} ${tx + 108},${ty - 12}
                   C ${tx + 78},${ty - 46} ${tx + 40},${ty - 92} ${tx},${ty - 144} Z"
                fill="#1F5E3F" stroke="#1B314C" stroke-width="2.5" stroke-linejoin="round"/>

          <path d="M ${tx},${ty - 190} C ${tx - 30},${ty - 146} ${tx - 58},${ty - 104} ${tx - 82},${ty - 74}
                   Q ${tx - 54},${ty - 60} ${tx - 32},${ty - 70}
                   Q ${tx - 14},${ty - 58} ${tx},${ty - 67}
                   Q ${tx + 14},${ty - 58} ${tx + 32},${ty - 70}
                   Q ${tx + 54},${ty - 60} ${tx + 82},${ty - 74}
                   C ${tx + 58},${ty - 104} ${tx + 30},${ty - 146} ${tx},${ty - 190} Z"
                fill="#2A724D" stroke="#1B314C" stroke-width="2.4" stroke-linejoin="round"/>

          <path d="M ${tx},${ty - 236} C ${tx - 18},${ty - 202} ${tx - 36},${ty - 166} ${tx - 52},${ty - 138}
                   Q ${tx - 26},${ty - 126} ${tx},${ty - 134}
                   Q ${tx + 26},${ty - 126} ${tx + 52},${ty - 138}
                   C ${tx + 36},${ty - 166} ${tx + 18},${ty - 202} ${tx},${ty - 236} Z"
                fill="#36855A" stroke="#1B314C" stroke-width="2.3" stroke-linejoin="round"/>

          <!-- Sweeping Champagne-Beige & Metallic Gold Satin Ribbons -->
          <path d="M ${tx - 34},${ty - 164} Q ${tx + 4},${ty - 134} ${tx + 48},${ty - 138}" fill="none" stroke="#EFE4CE" stroke-width="7.5" stroke-linecap="round" opacity="0.92"/>
          <path d="M ${tx - 34},${ty - 164} Q ${tx + 4},${ty - 134} ${tx + 48},${ty - 138}" fill="none" stroke="#D4AF37" stroke-width="2.4" stroke-linecap="round"/>

          <path d="M ${tx + 56},${ty - 110} Q ${tx},${ty - 68} ${tx - 78},${ty - 74}" fill="none" stroke="#D4AF37" stroke-width="8" stroke-linecap="round" opacity="0.92"/>
          <path d="M ${tx + 56},${ty - 110} Q ${tx},${ty - 68} ${tx - 78},${ty - 74}" fill="none" stroke="#FFF4C2" stroke-width="2.2" stroke-linecap="round"/>

          <path d="M ${tx - 84},${ty - 36} Q ${tx - 6},${ty + 12} ${tx + 104},${ty - 12}" fill="none" stroke="#EFE4CE" stroke-width="9" stroke-linecap="round" opacity="0.92"/>
          <path d="M ${tx - 84},${ty - 36} Q ${tx - 6},${ty + 12} ${tx + 104},${ty - 12}" fill="none" stroke="#D4AF37" stroke-width="2.6" stroke-linecap="round"/>

          <path d="M ${tx + 114},${ty + 26} Q ${tx + 6},${ty + 78} ${tx - 130},${ty + 48}" fill="none" stroke="#D4AF37" stroke-width="9.5" stroke-linecap="round" opacity="0.92"/>
          <path d="M ${tx + 114},${ty + 26} Q ${tx + 6},${ty + 78} ${tx - 130},${ty + 48}" fill="none" stroke="#FFF4C2" stroke-width="2.5" stroke-linecap="round"/>

          <path d="M ${tx - 134},${ty + 84} Q ${tx},${ty + 122} ${tx + 144},${ty + 94}" fill="none" stroke="#EFE4CE" stroke-width="9.5" stroke-linecap="round" opacity="0.92"/>
          <path d="M ${tx - 134},${ty + 84} Q ${tx},${ty + 122} ${tx + 144},${ty + 94}" fill="none" stroke="#D4AF37" stroke-width="2.6" stroke-linecap="round"/>

          <!-- Sculpted Satin Bows, Varied Balls & Glass Tears (Gold, Green, Beige) -->
          ${bowsMarkup}
          ${ballsMarkup}
          ${tearsMarkup}
          ${bulbMarkup}

          <!-- Glowing Champagne-Gold 8-Point Star Topper -->
          <circle cx="${tx}" cy="${ty - 246}" r="24" fill="#FDE047" opacity="0.34" class="xmas-light-bulb xmas-light-a"/>
          <polygon points="${tx},${ty - 269} ${tx + 5},${ty - 253} ${tx + 21},${ty - 252} ${tx + 9},${ty - 242} ${tx + 13},${ty - 226} ${tx},${ty - 235} ${tx - 13},${ty - 226} ${tx - 9},${ty - 242} ${tx - 21},${ty - 252} ${tx - 5},${ty - 253}"
                   fill="#E8CA6B" stroke="#1B314C" stroke-width="2" stroke-linejoin="round" class="xmas-light-bulb xmas-light-a"/>
          <polygon points="${tx},${ty - 260} ${tx + 3},${ty - 249} ${tx + 12},${ty - 246} ${tx + 3},${ty - 243} ${tx},${ty - 232} ${tx - 3},${ty - 243} ${tx - 12},${ty - 246} ${tx - 3},${ty - 249}"
                   fill="#FFF9DB" opacity="0.85"/>
        </g>
      </g>
    `;
  }

  _sceneryGroundPatch(type) {
    if (type === 'quarry_pit' || type === 'quarry_excavator' || type === 'mine_headframe') {
      return `<ellipse cx="50" cy="79" rx="34" ry="11" fill="#3B2516" opacity="0.28" filter="url(#soft-blur)" pointer-events="none"/>`;
    }
    if (type === 'abyss_peak' || type === 'waterfall_cliff' || type === 'green_hill' || type === 'castle_keep' || type === 'skull_rock') {
      return `<ellipse cx="50" cy="86" rx="56" ry="14" fill="#132338" opacity="0.16" filter="url(#soft-blur)" pointer-events="none"/>`;
    }
    return `<ellipse cx="50" cy="78" rx="32" ry="10" fill="#132338" opacity="0.14" filter="url(#soft-blur)" pointer-events="none"/>`;
  }

  /**
   * Renders the interactive Editor Ghost / Shadow Preview, glowing snap-port rings,
   * and directional build arrows extending from open unconnected track ends.
   */
  renderEditorGhost(ghostState, tiles = []) {
    if (!this.layers.editorGhost) return;
    if (this.mode !== 'editor' || !ghostState) {
      this.layers.editorGhost.innerHTML = '';
      return;
    }

    let html = '';

    // 1. Directional build arrows on open unconnected track ends when in place-track mode
    if (ghostState.showOpenArrows && Array.isArray(tiles)) {
      const val = validateTrack(tiles);
      for (const u of val.unconnected) {
        const d = PORT_DELTA[u.port];
        if (!d) continue;
        const ax = u.worldX + d.dx * 16;
        const ay = u.worldY + d.dy * 16;
        const ang = (Math.atan2(d.dy, d.dx) * 180) / Math.PI;
        html += `
          <g transform="translate(${ax.toFixed(1)}, ${ay.toFixed(1)}) rotate(${ang.toFixed(1)})" opacity="0.82">
            <circle cx="0" cy="0" r="8" fill="#F2B705" stroke="#1B314C" stroke-width="1.6"/>
            <path d="M-3,-3.5 L3.5,0 L-3,3.5" fill="none" stroke="#1B314C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </g>
        `;
      }
    }

    // 2. Hovered Ghost Cell Highlight & Semi-transparent Piece Preview
    if (ghostState.x !== null && ghostState.y !== null && ghostState.x >= 0 && ghostState.y >= 0) {
      const tx = ghostState.x * TILE_SIZE;
      const ty = ghostState.y * TILE_SIZE;
      const hasSnap = (ghostState.snappedPorts || []).length > 0;
      const strokeCol = ghostState.invalid ? '#EF4444' : hasSnap ? '#22C55E' : '#2D8CE0';
      const fillCol = ghostState.invalid ? 'rgba(239,68,68,0.14)' : hasSnap ? 'rgba(34,197,94,0.16)' : 'rgba(45,140,224,0.12)';

      html += `<rect x="${tx + 2}" y="${ty + 2}" width="${TILE_SIZE - 4}" height="${TILE_SIZE - 4}" rx="12" fill="${fillCol}" stroke="${strokeCol}" stroke-width="3" stroke-dasharray="${hasSnap ? 'none' : '7 5'}"/>`;

      if (ghostState.kind === 'track' && ghostState.type && TILE_CATALOG[ghostState.type]) {
        const previewTile = {
          type: ghostState.type,
          rotation: ghostState.rotation || 0,
          state: { branch: 'straight', open: false },
        };
        html += `
          <g transform="translate(${tx}, ${ty})" opacity="0.58">
            <g transform="rotate(${ghostState.rotation || 0}, 50, 50)">
              ${renderTrackPieceMarkup(previewTile, { isPreview: true })}
            </g>
          </g>
        `;
        // Glowing green snap rings on connected ports
        for (const p of ghostState.snappedPorts || []) {
          const lp = PORT_LOCAL_POINT[p];
          if (!lp) continue;
          html += `
            <circle cx="${tx + lp.x}" cy="${ty + lp.y}" r="10" fill="rgba(34,197,94,0.35)" stroke="#16A34A" stroke-width="3"/>
            <circle cx="${tx + lp.x}" cy="${ty + lp.y}" r="4" fill="#FFFFFF"/>
          `;
        }
        // Small status badge showing Auto-Align or rotation hint
        const badgeText = hasSnap
          ? `Auto · ${ghostState.rotation || 0}°`
          : `${ghostState.rotation || 0}° (R / Rad)`;
        html += `
          <g transform="translate(${tx + 50}, ${ty + 90})">
            <rect x="-36" y="-8" width="72" height="16" rx="8" fill="${hasSnap ? '#15803D' : '#1B314C'}" opacity="0.92"/>
            <text x="0" y="3" text-anchor="middle" font-family="Fredoka, sans-serif" font-size="9" font-weight="700" fill="#FFFFFF">${badgeText}</text>
          </g>
        `;
      } else if (ghostState.kind === 'scenery' && ghostState.type && SCENERY_CATALOG[ghostState.type]) {
        const ghostSc = {
          type: ghostState.type,
          rotation: ghostState.rotation || 0,
          scale: ghostState.scale || 1,
        };
        html += `<g transform="translate(${tx}, ${ty})" opacity="0.62">${renderUprightScenerySVG(ghostSc)}</g>`;
      }
    }

    this.layers.editorGhost.innerHTML = html;
  }

  _escape(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
}
