/**
 * Animated 60fps First-Person Track View (Führerstands-Perspektive)
 *
 * Upgraded multi-environment 3D engine featuring:
 *  - Support for ALL 6 themed worlds:
 *      christmas_living_room, pirate_island, knight_castle, alpine_hills, ferris_mine, meadow
 *  - Heading-locked parallax distant silhouettes (islands, castle skyline, snow-capped Alps, Ferris wheel)
 *  - True 3D world-projected scenery landmarks (`state.track.scenery`) depth-sorted with track segments
 *  - 3D track architecture (trestle pillars, stone arches, steel trusses, pirate rope cables, castle chains,
 *    castle walls, alpine fences, tunnel portals, and streaming tunnel interior ribs + glowing lanterns)
 *  - Smooth look-ahead curve yaw anticipation, elevation pitch tilt & 'cab' / 'free' camera toggle
 *  - Dynamic headlight beam color matching `rt.lightEffect` + battery gauge on cab desk
 */

import {
  TILE_CATALOG,
  TILE_SIZE,
  evaluateTilePosition,
  getNeighborTile,
  getSwitchWorldPorts,
  getTileElevationForPort,
  getTileWorldPorts,
  oppositePort,
  rotatePort,
  traceTrackOffsetPx,
} from './track-graph.js?v=2.29';

const ELEV_SCALE = 4.2;
const Z_NEAR = 6.0;
const TRACK_THICK = 2.2;

const SCENERY_BASE_HALF_W = {
  abyss_peak: 108,
  green_hill: 94,
  karst_hill: 80,
  treehouse_hill: 78,
  waterfall_cliff: 82,
  castle_keep: 92,
  castle_wall: 84,
  pirate_tavern: 68,
  oak_trees: 50,
  forest: 48,
  medieval_house: 50,
  watchtower: 30,
  windmill: 34,
  beacon_tower: 30,
  pirate_camp: 46,
  fireplace: 42,
  gift_boxes: 32,
  ferris_wheel: 84,
  christmas_tree: 64,
  basalt_stacks: 36,
  lake_pond: 76,
};

function getSceneryBaseHalfW(type) {
  return SCENERY_BASE_HALF_W[type] || 38;
}

function wrapRad(a) {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r <= -Math.PI) r += Math.PI * 2;
  return r;
}

function damp(cur, target, rate, dt) {
  const k = 1 - Math.exp(-rate * dt);
  return cur + (target - cur) * k;
}

function dampAngle(cur, target, rate, dt) {
  const k = 1 - Math.exp(-rate * dt);
  return cur + wrapRad(target - cur) * k;
}

function isEnclosedTunnelTile(tile) {
  if (!tile) return false;
  return (
    tile.type === 'tunnel' ||
    tile.type === 'pirate_cave' ||
    tile.type === 'quarry_tunnel' ||
    Boolean(tile.state?.underground)
  );
}

function getEffectiveTileElev(tile, port, theme) {
  if (theme === 'ferris_mine' && tile?.state?.seaCauseway) return 0.15;
  return getTileElevationForPort(tile, port);
}

function elevToWorldZ(elevCm, theme, posScale) {
  if (theme === 'ferris_mine') {
    return (elevCm >= 0 ? elevCm * 5.2 : elevCm * 17.5) + TRACK_THICK;
  }
  return elevCm * posScale + TRACK_THICK;
}

function getSharedPortElev(tiles, tile, port, theme = '') {
  if (port === null || port === undefined) return getEffectiveTileElev(tile, null, theme);
  const own = getEffectiveTileElev(tile, port, theme);
  const nb = getNeighborTile(tiles, tile, port);
  if (!nb) return own;
  if (theme === 'ferris_mine' && (tile?.state?.seaCauseway || nb.tile?.state?.seaCauseway)) {
    return Math.max(0.15, own, getEffectiveTileElev(nb.tile, nb.entryPort, theme));
  }
  return (own + getEffectiveTileElev(nb.tile, nb.entryPort, theme)) * 0.5;
}

function sampleSmoothElev(tiles, tile, entryPort, exitPort, u, theme = '') {
  const t = Math.max(0, Math.min(1, u ?? 0.5));
  const eMid = getEffectiveTileElev(tile, entryPort, theme);
  const eA = getSharedPortElev(tiles, tile, entryPort, theme);
  const eB = exitPort !== null && exitPort !== undefined ? getSharedPortElev(tiles, tile, exitPort, theme) : eMid;
  const inv = 1 - t;
  return inv * inv * eA + 2 * inv * t * eMid + t * t * eB;
}

export class FirstPersonCabinRenderer {
  constructor(canvasEl) {
    this.canvas = canvasEl;
    this.ctx = canvasEl ? canvasEl.getContext('2d') : null;
    this.cameraMode = 'cab'; // 'cab' | 'free'
    this._steamPuffs = [];
    this._steamTimer = 0;
    this._clock = 0;
    this._worldTrackCache = { key: '', segments: [], props: [] };
    this._camSmooth = null;
    this._bokehSeeds = Array.from({ length: 18 }, (_, i) => ({
      u: (i * 0.6180339887) % 1,
      v: 0.14 + ((i * 0.371) % 0.72),
      r: 10 + (i % 5) * 7,
      hue: i % 3 === 0 ? '255, 224, 130' : i % 3 === 1 ? '255, 200, 100' : '240, 228, 195',
      phase: i * 1.17,
    }));
    this._cloudSeeds = Array.from({ length: 9 }, (_, i) => ({
      u: (i * 0.317 + 0.12) % 1,
      v: 0.12 + ((i * 0.23) % 0.42),
      w: 58 + (i % 4) * 28,
      h: 22 + (i % 3) * 8,
    }));
  }

  toggleCameraMode() {
    this.cameraMode = this.cameraMode === 'cab' ? 'free' : 'cab';
    return this.cameraMode;
  }

  render(state, dt = 0.016) {
    if (!this.canvas || !this.ctx || !state) return;
    const ctx = this.ctx;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = Math.max(320, this.canvas.clientWidth || 640);
    const cssH = Math.max(200, this.canvas.clientHeight || 400);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    const W = cssW;
    const H = cssH;

    this._clock += dt;
    const tiles = state.track?.tiles || [];
    const train = state.trains.find((t) => t.id === state.selectedTrainId) || state.trains[0];
    if (!train || !train.runtimeState?.position) {
      ctx.fillStyle = '#141B26';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      return;
    }

    const rt = train.runtimeState;
    const pos = rt.position;
    const curTile = tiles.find((t) => t.id === pos.tileId) || tiles[0];
    if (!curTile) {
      ctx.restore();
      return;
    }

    const theme = state.track?.theme || 'christmas_living_room';
    const elevScale = (theme === 'pirate_island' || theme === 'knight_castle' || theme === 'alpine_hills') ? 5.6 : ELEV_SCALE;

    const clampedDt = Math.max(0.001, Math.min(0.08, Number.isFinite(dt) && dt > 0 ? dt : 0.016));
    const travelDir = (rt.direction || 1) < 0 ? -1 : 1;
    const basePose = evaluateTilePosition(curTile, pos.entryPort, pos.exitPort, pos.progress);
    const camElev = sampleSmoothElev(tiles, curTile, pos.entryPort, pos.exitPort, pos.progress, theme);

    // Rigid wheelbase chord using exact world-space arc-length offsets (consistent on straights & curves!)
    const rearPos = traceTrackOffsetPx(tiles, pos, -18.5 * travelDir);
    const rearTile = tiles.find((t) => t.id === rearPos.tileId) || curTile;
    const rearPose = evaluateTilePosition(rearTile, rearPos.entryPort, rearPos.exitPort, rearPos.progress);

    const frontPos = traceTrackOffsetPx(tiles, pos, 67.0 * travelDir);
    const frontTile = tiles.find((t) => t.id === frontPos.tileId) || curTile;
    const frontPose = evaluateTilePosition(frontTile, frontPos.entryPort, frontPos.exitPort, frontPos.progress);

    const nearAheadPos = traceTrackOffsetPx(tiles, pos, 46.0 * travelDir);
    const nearAheadTile = tiles.find((t) => t.id === nearAheadPos.tileId) || curTile;
    const nearAheadElev = sampleSmoothElev(tiles, nearAheadTile, nearAheadPos.entryPort, nearAheadPos.exitPort, nearAheadPos.progress, theme);

    const lookPos = traceTrackOffsetPx(tiles, pos, 111.0 * travelDir);
    const lookTile = tiles.find((t) => t.id === lookPos.tileId) || curTile;
    const lookElev = sampleSmoothElev(tiles, lookTile, lookPos.entryPort, lookPos.exitPort, lookPos.progress, theme);

    const chordDx = frontPose.x - rearPose.x;
    const chordDy = frontPose.y - rearPose.y;
    const rawDeg = travelDir < 0 ? basePose.angleDeg + 180 : basePose.angleDeg;
    const frontDeg = travelDir < 0 ? frontPose.angleDeg + 180 : frontPose.angleDeg;
    const targetHeadingRad = Math.hypot(chordDx, chordDy) > 0.5
      ? Math.atan2(chordDy, chordDx)
      : (rawDeg * Math.PI) / 180;

    const speedRatio = Math.max(0, Math.min(1, (rt.speed || 0) / 100));
    const isMoving = speedRatio > 0.01 && !rt.holdReason;
    const isWobbly = curTile.type === 'wobbly_straight';
    const bobAmp = isMoving ? (isWobbly ? 2.2 : 0.65) * (0.4 + speedRatio * 0.6) : 0;
    const bobY = isMoving ? Math.sin(this._clock * (6.2 + speedRatio * 13)) * bobAmp : 0;
    const baseWobbleRoll = isMoving && isWobbly
      ? Math.sin(this._clock * 9) * 0.030
      : isMoving
      ? Math.sin(this._clock * 6.2) * 0.0025
      : 0;
    const curveAheadRad = wrapRad(((frontDeg - rawDeg) * Math.PI) / 180);
    const targetRoll = baseWobbleRoll - Math.max(-0.015, Math.min(0.015, curveAheadRad * 0.032));

    // Smooth continuous tunnel/cave darkness (5-point world-space window along track, zero abrupt pop!)
    const darkSamples = [
      { distPx: -46, w: 0.12 },
      { distPx: -23, w: 0.20 },
      { distPx: 0,   w: 0.36 },
      { distPx: 23,  w: 0.20 },
      { distPx: 46,  w: 0.12 },
    ];
    let targetDark = 0.0;
    for (const ds of darkSamples) {
      let sTile = curTile;
      if (ds.distPx !== 0) {
        const sp = traceTrackOffsetPx(tiles, pos, ds.distPx * travelDir);
        sTile = tiles.find((t) => t.id === sp.tileId) || curTile;
      }
      if (isEnclosedTunnelTile(sTile)) targetDark += ds.w;
    }
    if (curTile.type === 'burgtor' && pos.progress > 0.25 && pos.progress < 0.75) {
      targetDark = Math.max(targetDark, 0.22);
    }
    targetDark = Math.max(0, Math.min(1, targetDark));

    const camX = basePose.x;
    const camY = basePose.y;
    const baseZ = elevToWorldZ(camElev, theme, elevScale);
    const lookZ = elevToWorldZ(lookElev, theme, elevScale);
    const targetCamZ = baseZ + (this.cameraMode === 'free' ? 38 : 31);
    const slopeTilt = Math.max(-0.22, Math.min(0.20, (lookZ - baseZ) / 160));
    const targetPitchRad = -0.072 + slopeTilt * 0.58;

    const mapKey = `${train.id}|${state.track?.id || ''}|${theme}|${travelDir}`;
    const jumped = !this._camSmooth ||
      this._camSmooth.mapKey !== mapKey ||
      dt > 0.25 ||
      Math.hypot(camX - this._camSmooth.lastX, camY - this._camSmooth.lastY) > 75;

    if (jumped) {
      this._camSmooth = {
        mapKey,
        lastX: camX,
        lastY: camY,
        headingRad: targetHeadingRad,
        camZ: targetCamZ,
        pitchRad: targetPitchRad,
        roll: targetRoll,
        cabSwayX: 0,
        tunnelDarkness: targetDark,
      };
    } else {
      const s = this._camSmooth;
      s.lastX = camX;
      s.lastY = camY;
      s.headingRad = dampAngle(s.headingRad, targetHeadingRad, 18.0, clampedDt);
      s.camZ = damp(s.camZ, targetCamZ, 14.0, clampedDt);
      s.pitchRad = damp(s.pitchRad, targetPitchRad, 8.0, clampedDt);
      s.roll = damp(s.roll, targetRoll, 10.0, clampedDt);
      s.tunnelDarkness = damp(s.tunnelDarkness, targetDark, 8.5, clampedDt);
    }

    const targetCabSwayX = Math.max(-7, Math.min(7, -curveAheadRad * 14));
    this._camSmooth.cabSwayX = jumped ? targetCabSwayX : damp(this._camSmooth.cabSwayX, targetCabSwayX, 10.0, clampedDt);

    const headingRad = this._camSmooth.headingRad;
    const pitchRad = this._camSmooth.pitchRad;
    const rollAngle = this._camSmooth.roll;
    const cabSwayX = this._camSmooth.cabSwayX;
    const tunnelDarkness = this._camSmooth.tunnelDarkness;
    const camZ = this._camSmooth.camZ + bobY;

    const fx = Math.cos(headingRad);
    const fy = Math.sin(headingRad);
    const rx = -fy;
    const ry = fx;

    const cosP = Math.cos(pitchRad);
    const sinP = Math.sin(pitchRad);

    const horizonY = H * 0.42;
    const focal = Math.max(W * 0.68, H * 0.92);
    const trueHorizonY = horizonY + Math.tan(pitchRad) * focal;

    const toCam = (wx, wy, wz) => {
      const dx = wx - camX;
      const dy = wy - camY;
      const d = dx * fx + dy * fy;
      const lat = dx * rx + dy * ry;
      const up = wz - camZ;
      return {
        x: lat,
        y: up * cosP - d * sinP,
        z: d * cosP + up * sinP,
        rawD: d,
      };
    };

    const projectCam = (c) => ({
      x: W * 0.5 + (c.x / c.z) * focal,
      y: horizonY - (c.y / c.z) * focal,
      scale: focal / c.z,
      z: c.z,
    });

    const project = (wx, wy, wz) => {
      const c = toCam(wx, wy, wz);
      if (c.z <= Z_NEAR) return null;
      return projectCam(c);
    };

    const clipPolyNear = (worldPts, zNear = Z_NEAR) => {
      const camPts = worldPts.map((p) => toCam(p.x, p.y, p.z));
      const out = [];
      for (let i = 0; i < camPts.length; i++) {
        const a = camPts[i];
        const b = camPts[(i + 1) % camPts.length];
        const aIn = a.z >= zNear;
        const bIn = b.z >= zNear;
        if (aIn && bIn) out.push(b);
        else if (aIn && !bIn) {
          const t = (zNear - a.z) / (b.z - a.z);
          out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: zNear });
        } else if (!aIn && bIn) {
          const t = (zNear - a.z) / (b.z - a.z);
          out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: zNear });
          out.push(b);
        }
      }
      if (out.length < 3) return null;
      return out.map(projectCam);
    };

    const clipSegmentNear = (pA, pB, zNear = Z_NEAR) => {
      let a = toCam(pA.x, pA.y, pA.z);
      let b = toCam(pB.x, pB.y, pB.z);
      const aIn = a.z >= zNear;
      const bIn = b.z >= zNear;
      if (!aIn && !bIn) return null;
      if (!aIn) {
        const t = (zNear - a.z) / (b.z - a.z);
        a = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: zNear };
      } else if (!bIn) {
        const t = (zNear - b.z) / (a.z - b.z);
        b = { x: b.x + (a.x - b.x) * t, y: b.y + (a.y - b.y) * t, z: zNear };
      }
      return [projectCam(a), projectCam(b)];
    };

    const lightsOn = state.mapEffects?.christmasLights !== false;
    const gridW = state.track?.gridWidth || 10;
    const gridH = state.track?.gridHeight || 8;
    const treeCx = Math.min(gridW * TILE_SIZE * 0.5, 500);
    const treeCy = Math.min(gridH * TILE_SIZE * 0.48, 365);

    // Update HUD pills
    const hudTrain = document.getElementById('fpv-train-name');
    const hudTile = document.getElementById('fpv-tile-label');
    const hudSpeed = document.getElementById('fpv-speed-val');
    if (hudTrain) hudTrain.textContent = `🚂 ${train.name}`;
    if (hudTile) hudTile.textContent = curTile.label || TILE_CATALOG[curTile.type]?.name || 'Strecke';
    if (hudSpeed) hudSpeed.textContent = `${Math.round(rt.speed || 0)} %`;

    ctx.save();
    if (Math.abs(rollAngle) > 0.0004) {
      ctx.translate(W / 2, H / 2);
      ctx.rotate(rollAngle);
      ctx.translate(-W / 2, -H / 2);
    }

    // 1. Environment Sky, Clouds, Parallax Silhouettes & Ground Plane (always visible through portals!)
    this._drawEnvironment(
      ctx, W, H, trueHorizonY, theme, false, curTile.type,
      headingRad, camX, camY, treeCx, treeCy, clipPolyNear, clipSegmentNear
    );

    // 1b. 3D Projected World Geography (islands, lagoon, moat, bailey, canyon gorge & alpine lake!)
    this._drawWorldTerrain3D(ctx, theme, clipPolyNear, clipSegmentNear, camZ);

    // 2. Full-World Cached Track/Wall/Prop Pipeline + Track-Cleared, Smoothly Fading Scenery
    const worldGeo = this._getWorldTrackGeometry(tiles, theme, elevScale);
    const drawables = [];
    const camInOrNearMine =
      theme === 'ferris_mine' &&
      (camZ < 14 || isEnclosedTunnelTile(curTile) || curTile.id === 't_6_5' || curTile.id === 't_6_3' || curTile.id === 't_5_3');

    for (const seg of worldGeo.segments) {
      if (seg.isMineDeepBuried && !camInOrNearMine) continue;
      const segNear = seg.isTunnel ? 2.0 : Z_NEAR;
      const c0 = toCam(seg.s0.x, seg.s0.y, seg.s0.z);
      const c1 = toCam(seg.s1.x, seg.s1.y, seg.s1.z);
      if (c0.z <= segNear && c1.z <= segNear) continue;
      const depth = (Math.max(segNear, c0.z) + Math.max(segNear, c1.z)) * 0.5;
      drawables.push({
        kind: 'track_seg',
        depth,
        avgElev: (seg.s0.z + seg.s1.z) * 0.5,
        order: 0,
        seg,
      });
    }

    for (const prop of worldGeo.props) {
      const c = toCam(prop.x, prop.y, prop.z);
      if (c.z <= Z_NEAR + 2) continue;
      const p = projectCam(c);
      const screenHalfW = 48 * p.scale;
      if (p.x + screenHalfW < -24 || p.x - screenHalfW > W + 24) continue;
      const nearFade = Math.max(0, Math.min(1, (c.z - (Z_NEAR + 2)) / 20));
      const farFade = Math.max(0, Math.min(1, (1450 - c.z) / 450));
      const alpha = Math.min(nearFade, farFade);
      if (alpha < 0.02) continue;
      drawables.push({
        kind: 'tile_prop',
        depth: c.z,
        avgElev: prop.z,
        order: 1,
        alpha,
        prop,
      });
    }

    if (theme === 'christmas_living_room') {
      const tc = toCam(treeCx, treeCy, 0);
      if (tc.z > Z_NEAR + 8) {
        const nearFade = Math.max(0, Math.min(1, (tc.z - (Z_NEAR + 8)) / 22));
        const farFade = Math.max(0, Math.min(1, (1450 - tc.z) / 450));
        drawables.push({ kind: 'xmas_hero', depth: tc.z, avgElev: 0, order: 2, alpha: Math.min(nearFade, farFade), proj: projectCam(tc), lightsOn });
      }
    }
    if (theme === 'ferris_mine') {
      const fc = toCam(320, 75, 0);
      if (fc.z > Z_NEAR + 12) {
        const nearFade = Math.max(0, Math.min(1, (fc.z - (Z_NEAR + 12)) / 22));
        const farFade = Math.max(0, Math.min(1, (1450 - fc.z) / 450));
        drawables.push({ kind: 'ferris_hero', depth: fc.z, avgElev: 0, order: 2, alpha: Math.min(nearFade, farFade), proj: projectCam(fc) });
      }
    }
    for (const sc of state.track?.scenery || []) {
      if (sc.type === 'river') continue;
      const sx = sc.x * TILE_SIZE + 50 + (Number(sc.offsetX) || 0);
      const sy = sc.y * TILE_SIZE + 50 + (Number(sc.offsetY) || 0);
      const c = toCam(sx, sy, 0);
      if (c.rawD <= Z_NEAR + 2 || c.z <= Z_NEAR + 2 || c.z >= 1450) continue;
      const p = projectCam(c);
      const baseHalfW = getSceneryBaseHalfW(sc.type);
      const clearScale = this._computeSceneryClearScale(sx, sy, sc.scale, worldGeo.trackPts, baseHalfW);
      const screenHalfW = baseHalfW * clearScale * p.scale;
      if (p.x + screenHalfW < -24 || p.x - screenHalfW > W + 24) continue;
      const nearFade = Math.max(0, Math.min(1, (c.z - (Z_NEAR + 2)) / 22));
      const farFade = Math.max(0, Math.min(1, (1450 - c.z) / 450));
      const alpha = Math.min(nearFade, farFade);
      if (alpha < 0.02) continue;
      drawables.push({
        kind: 'scenery',
        depth: c.z,
        avgElev: 0,
        order: 2,
        alpha,
        clearScale,
        proj: p,
        sc,
        lightsOn,
      });
    }
    for (const other of state.trains || []) {
      if (other.id === train.id || !other.runtimeState?.position) continue;
      const otPos = other.runtimeState.position;
      const otTile = tiles.find((t) => t.id === otPos.tileId);
      if (!otTile) continue;
      const op = evaluateTilePosition(otTile, otPos.entryPort, otPos.exitPort, otPos.progress);
      const oz = sampleSmoothElev(tiles, otTile, otPos.entryPort, otPos.exitPort, otPos.progress) * elevScale + TRACK_THICK;
      const oc = toCam(op.x, op.y, oz);
      if (oc.rawD > Z_NEAR + 4 && oc.z > Z_NEAR + 4) {
        drawables.push({ kind: 'train', depth: oc.z, avgElev: oz, order: 3, alpha: 1, proj: projectCam(oc), train: other });
      }
    }

    // Continuous back-to-front depth sort; only tie-break elevation when BOTH items are overlapping track_seg
    drawables.sort((a, b) => {
      if (a.kind === 'track_seg' && b.kind === 'track_seg' && Math.abs(b.depth - a.depth) < 1.2) {
        const ea = a.avgElev ?? 0;
        const eb = b.avgElev ?? 0;
        if (Math.abs(ea - eb) >= 0.4) return ea - eb;
      }
      return b.depth - a.depth;
    });

    for (let i = 0; i < drawables.length; i++) {
      const d = drawables[i];
      if (d.kind === 'track_seg') {
        this._drawTrackSegment3D(ctx, clipPolyNear, clipSegmentNear, project, toCam, d.seg, state, camX, camY);
      } else if (d.kind === 'tile_prop') {
        ctx.save();
        ctx.globalAlpha = d.alpha ?? 1;
        this._drawTileProp3D(ctx, project, clipSegmentNear, clipPolyNear, d.prop, state);
        ctx.restore();
      } else {
        this._drawDrawable(ctx, d);
      }
    }

    // 3. Gentle Atmospheric Tunnel Vignette (keeps real 3D bore, lanterns & sunlit exit portal visible!)
    if (tunnelDarkness > 0.03) {
      ctx.save();
      ctx.fillStyle = `rgba(5, 8, 16, ${(0.22 * tunnelDarkness).toFixed(3)})`;
      ctx.fillRect(-30, -30, W + 60, H + 60);
      const vGrad = ctx.createRadialGradient(
        W * 0.5, trueHorizonY + H * 0.06, W * 0.22,
        W * 0.5, trueHorizonY + H * 0.06, W * 0.72
      );
      vGrad.addColorStop(0, 'rgba(4, 6, 12, 0)');
      vGrad.addColorStop(1, `rgba(4, 6, 12, ${(0.62 * tunnelDarkness).toFixed(3)})`);
      ctx.fillStyle = vGrad;
      ctx.fillRect(-30, -30, W + 60, H + 60);
      ctx.restore();
    }

    // 4. Dynamic Volumetric Headlight Beam matching `rt.lightEffect` (cuts dramatically through dark tunnels!)
    if (train.features?.light && rt.lightOn) {
      const darkBoost = 1 + tunnelDarkness * 0.65;
      const bri = Math.max(0.18, Math.min(0.88, ((rt.lightBrightness ?? 85) / 100) * 0.50 * darkBoost));
      const beamRGB = this._getHeadlightRGB(rt.lightEffect);
      const beamShiftX = Math.max(-24, Math.min(24, curveAheadRad * 55));
      const beamOriginX = W * 0.5 + cabSwayX * 0.4;
      const beamTargetX = W * 0.5 + beamShiftX;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const beamGrad = ctx.createRadialGradient(beamOriginX, H * 0.67, 8, beamTargetX, trueHorizonY + H * 0.14, W * (0.36 + tunnelDarkness * 0.08));
      beamGrad.addColorStop(0, `rgba(${beamRGB}, ${bri.toFixed(2)})`);
      beamGrad.addColorStop(0.55, `rgba(${beamRGB}, ${(bri * 0.36).toFixed(2)})`);
      beamGrad.addColorStop(1, `rgba(${beamRGB}, 0)`);
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(beamOriginX - W * 0.08, H * 0.70);
      ctx.lineTo(beamTargetX - W * 0.28, trueHorizonY + 8);
      ctx.lineTo(beamTargetX + W * 0.28, trueHorizonY + 8);
      ctx.lineTo(beamOriginX + W * 0.08, H * 0.70);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore(); // end world roll

    // 5. Rigid Steam Locomotive Front & Brass Control Desk (hidden in 'free' panoramic mode!)
    if (this.cameraMode === 'cab') {
      const gradePct = Math.round(((lookElev - camElev) / 24.0) * 100) / 10;
      this._drawLocomotiveAndCab(ctx, W, H, train, isMoving, bobY, cabSwayX, curveAheadRad, clampedDt, gradePct);
    }

    ctx.restore();
  }

  _getHeadlightRGB(effect) {
    switch (effect) {
      case 'Blaulicht':
        return Math.floor(this._clock * 6) % 2 === 0 ? '96, 165, 250' : '248, 113, 113';
      case 'Warnblinker':
        return '251, 146, 60';
      case 'Regenbogen': {
        const colors = ['244, 114, 182', '129, 140, 248', '56, 189, 248', '74, 222, 128', '250, 204, 21'];
        return colors[Math.floor(this._clock * 2.5) % colors.length];
      }
      case 'Fernlicht':
        return '255, 252, 230';
      default:
        return '255, 238, 155';
    }
  }

  _getWorldTrackGeometry(tiles, theme, elevScale = ELEV_SCALE) {
    let key = `${theme}|${elevScale}|`;
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      key += `${t.id},${t.type},${t.x},${t.y},${t.rotation || 0},${t.elevationCm ?? ''},${t.lowerElevationCm ?? ''},${t.upperElevationCm ?? ''},${t.state?.style || ''};`;
    }
    if (this._worldTrackCache.key === key) {
      return this._worldTrackCache;
    }

    const STEPS = 8;
    const halfW = 19.5;
    const segments = [];
    const props = [];
    const trackPts = [];

    const hasPropType = (tile, def) => (
      Boolean(def?.isSwitch) ||
      (tile.type === 'tunnel' && tile.state?.style === 'castle_bastion') ||
      tile.type === 'station' ||
      tile.type === 'burgtor' ||
      tile.type === 'crossing' ||
      tile.type === 'construction' ||
      tile.type === 'bridge'
    );

    for (const tile of tiles) {
      const def = TILE_CATALOG[tile.type];
      if (!def) continue;
      const pairs = [];

      if (def.isSwitch) {
        const sw = getSwitchWorldPorts(tile);
        if (sw) {
          pairs.push([sw.trunk, sw.straight, 1.0]);
          pairs.push([sw.trunk, sw.diverge, 1.0]);
        }
      } else if (def.isOverpass || def.isFlatCrossing) {
        const ports = getTileWorldPorts(tile);
        const used = new Set();
        for (const p of ports) {
          const opp = oppositePort(p);
          if (opp === null || opp === undefined || !ports.includes(opp)) continue;
          const pk = p < opp ? `${p}-${opp}` : `${opp}-${p}`;
          if (used.has(pk)) continue;
          used.add(pk);
          pairs.push([p, opp, 1.0]);
        }
      } else if (def.isStub) {
        const ports = getTileWorldPorts(tile);
        if (ports.length > 0) pairs.push([ports[0], null, 0.62]);
      } else {
        const ports = getTileWorldPorts(tile);
        if (ports.length >= 2) pairs.push([ports[0], ports[1], 1.0]);
      }

      for (let pi = 0; pi < pairs.length; pi++) {
        const [entryPort, exitPort, uMax] = pairs[pi];
        const isTunnel = isEnclosedTunnelTile(tile);
        const nbStart = isTunnel ? getNeighborTile(tiles, tile, entryPort) : null;
        const nbEnd = (isTunnel && exitPort !== null && exitPort !== undefined) ? getNeighborTile(tiles, tile, exitPort) : null;
        const openStart = isTunnel && (!nbStart || !isEnclosedTunnelTile(nbStart.tile));
        const openEnd = isTunnel && (!nbEnd || !isEnclosedTunnelTile(nbEnd.tile));
        const tunnelStyle = (tile.type === 'quarry_tunnel' || tile.state?.underground)
          ? 'mine'
          : tile.type === 'pirate_cave'
          ? 'karst'
          : tile.state?.style === 'castle_bastion'
          ? 'bastion'
          : 'alpine';
        for (let k = 0; k < STEPS; k++) {
          const u0 = (k / STEPS) * uMax;
          const u1 = ((k + 1) / STEPS) * uMax;
          const uMid = (u0 + u1) * 0.5;
          const dStart = openStart ? uMid : 1;
          const dEnd = openEnd ? (1 - uMid) : 1;
          const interiorAO = isTunnel ? Math.min(1, Math.min(dStart, dEnd) / 0.35) : 0;
          const p0 = evaluateTilePosition(tile, entryPort, exitPort, u0);
          const p1 = evaluateTilePosition(tile, entryPort, exitPort, u1);
          const z0 = elevToWorldZ(sampleSmoothElev(tiles, tile, entryPort, exitPort, u0, theme), theme, elevScale);
          const z1 = elevToWorldZ(sampleSmoothElev(tiles, tile, entryPort, exitPort, u1, theme), theme, elevScale);
          const a0 = (p0.angleDeg * Math.PI) / 180;
          const a1 = (p1.angleDeg * Math.PI) / 180;
          const n0x = -Math.sin(a0), n0y = Math.cos(a0);
          const n1x = -Math.sin(a1), n1y = Math.cos(a1);
          if (k % 2 === 0) trackPts.push({ x: (p0.x + p1.x) * 0.5, y: (p0.y + p1.y) * 0.5 });
          segments.push({
            s0: { x: p0.x, y: p0.y, z: z0, angleDeg: p0.angleDeg, tile, u: u0 },
            s1: { x: p1.x, y: p1.y, z: z1, angleDeg: p1.angleDeg, tile, u: u1 },
            n0x, n0y, n1x, n1y,
            w0L: { x: p0.x + n0x * halfW, y: p0.y + n0y * halfW, z: z0 },
            w0R: { x: p0.x - n0x * halfW, y: p0.y - n0y * halfW, z: z0 },
            w1L: { x: p1.x + n1x * halfW, y: p1.y + n1y * halfW, z: z1 },
            w1R: { x: p1.x - n1x * halfW, y: p1.y - n1y * halfW, z: z1 },
            stepIdx: k,
            isTunnel,
            tunnelStyle,
            isMineDeepBuried: isTunnel && tunnelStyle === 'mine' && !openStart && !openEnd,
            hasStartPortal: openStart && k === 0,
            hasEndPortal: openEnd && k === STEPS - 1,
            interiorAO,
            hasSupport: def.isSwitch && pi > 0 ? k === 5 : (k === 1 || k === 4 || k === 7),
          });
        }
      }

      if (pairs.length > 0 && hasPropType(tile, def)) {
        const [entryPort, exitPort] = pairs[0];
        const pu = def.isStub ? 0.62 : 0.5;
        const ep = evaluateTilePosition(tile, entryPort, exitPort, pu);
        const pz = elevToWorldZ(sampleSmoothElev(tiles, tile, entryPort, exitPort, pu, theme), theme, elevScale);
        props.push({ tile, x: ep.x, y: ep.y, z: pz, angleDeg: ep.angleDeg });
      }
    }

    this._worldTrackCache = { key, segments, props, trackPts };
    return this._worldTrackCache;
  }

  _computeSceneryClearScale(sx, sy, rawScale, trackPts, baseHalfW) {
    const baseUser = Math.min(1.05, Number(rawScale) || 1) * 0.68;
    if (!trackPts || trackPts.length === 0 || baseHalfW <= 1) return baseUser;
    let minDist = Infinity;
    for (let i = 0; i < trackPts.length; i++) {
      const dx = sx - trackPts[i].x;
      const dy = sy - trackPts[i].y;
      const d2 = dx * dx + dy * dy;
      if (d2 < minDist) minDist = d2;
    }
    const dist = Math.sqrt(minDist);
    const maxAllowedHalfW = Math.max(20, dist - 26);
    const wantedHalfW = baseHalfW * baseUser;
    if (wantedHalfW <= maxAllowedHalfW) return baseUser;
    return maxAllowedHalfW / baseHalfW;
  }

  _drawSoftGroundShadow(ctx, bx, by, halfW, depthH, alpha = 1) {
    const rw = Math.max(6, halfW);
    const rh = Math.max(3, depthH);
    ctx.save();
    // Wide feathered ambient shadow centered right underneath the object base
    ctx.translate(bx, by + rh * 0.10);
    ctx.scale(1, rh / rw);
    const g = ctx.createRadialGradient(0, 0, rw * 0.08, 0, 0, rw);
    g.addColorStop(0, `rgba(8, 16, 26, ${(0.34 * alpha).toFixed(3)})`);
    g.addColorStop(0.55, `rgba(8, 16, 26, ${(0.15 * alpha).toFixed(3)})`);
    g.addColorStop(1, 'rgba(8, 16, 26, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rw, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Tight dark AO contact seam anchoring base edge directly onto the floor
    ctx.save();
    ctx.fillStyle = `rgba(6, 12, 20, ${(0.36 * alpha).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(bx, by, rw * 0.68, Math.max(1.5, rh * 0.24), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawEnvironment(ctx, W, H, horizonY, theme, inTunnel, tileType, headingRad, camX, camY, treeCx, treeCy, clipPolyNear, clipSegmentNear) {
    if (inTunnel) {
      const isCave = tileType === 'pirate_cave';
      ctx.fillStyle = isCave ? '#0E151B' : '#120C08';
      ctx.fillRect(-30, -30, W + 60, H + 60);
      const glow = ctx.createRadialGradient(W * 0.5, horizonY, 8, W * 0.5, horizonY, W * 0.58);
      glow.addColorStop(0, isCave ? 'rgba(56, 189, 248, 0.24)' : 'rgba(251, 191, 36, 0.26)');
      glow.addColorStop(1, 'rgba(12, 9, 7, 0.96)');
      ctx.fillStyle = glow;
      ctx.fillRect(-30, -30, W + 60, H + 60);
      return;
    }

    if (theme === 'christmas_living_room') {
      const wallGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
      wallGrad.addColorStop(0, '#121826');
      wallGrad.addColorStop(0.55, '#251E20');
      wallGrad.addColorStop(1, '#3D2E25');
      ctx.fillStyle = wallGrad;
      ctx.fillRect(-30, -30, W + 60, horizonY + 32);

      const roomWarmth = ctx.createRadialGradient(W * 0.5, horizonY * 0.72, 10, W * 0.5, horizonY * 0.85, W * 0.55);
      roomWarmth.addColorStop(0, 'rgba(255, 210, 120, 0.16)');
      roomWarmth.addColorStop(1, 'rgba(255, 210, 120, 0)');
      ctx.fillStyle = roomWarmth;
      ctx.fillRect(-30, -30, W + 60, horizonY + 30);

      for (const b of this._bokehSeeds) {
        const pan = (((b.u - headingRad / (Math.PI * 2)) % 1) + 1) % 1;
        const bx = pan * (W + 80) - 40;
        const by = b.v * (horizonY - 14);
        const tw = 0.22 + 0.16 * Math.sin(this._clock * 1.4 + b.phase);
        const g = ctx.createRadialGradient(bx, by, 1, bx, by, b.r);
        g.addColorStop(0, `rgba(${b.hue}, ${(tw * 1.2).toFixed(2)})`);
        g.addColorStop(0.6, `rgba(${b.hue}, ${(tw * 0.45).toFixed(2)})`);
        g.addColorStop(1, `rgba(${b.hue}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, b.r, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = '#5B3D26';
      ctx.fillRect(-30, horizonY - 5, W + 60, 6);
      const floorGrad = ctx.createLinearGradient(0, horizonY, 0, H);
      floorGrad.addColorStop(0, '#8E663E');
      floorGrad.addColorStop(0.28, '#B88D5B');
      floorGrad.addColorStop(1, '#DCB784');
      ctx.fillStyle = floorGrad;
      ctx.fillRect(-30, horizonY, W + 60, H - horizonY + 40);

      const step = 46;
      const x0 = Math.floor((camX - 240) / step) * step;
      const x1 = Math.ceil((camX + 240) / step) * step;
      const y0 = Math.floor((camY - 240) / step) * step;
      const y1 = Math.ceil((camY + 240) / step) * step;
      ctx.strokeStyle = 'rgba(92, 58, 28, 0.24)';
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      for (let py = y0; py <= y1; py += step) {
        const seg = clipSegmentNear({ x: x0, y: py, z: -0.4 }, { x: x1, y: py, z: -0.4 });
        if (seg) {
          ctx.moveTo(seg[0].x, seg[0].y);
          ctx.lineTo(seg[1].x, seg[1].y);
        }
      }
      ctx.stroke();

      const rugOuter = [];
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        rugOuter.push({ x: treeCx + Math.cos(a) * 238, y: treeCy + Math.sin(a) * 212, z: -0.25 });
      }
      const pOuter = clipPolyNear(rugOuter);
      if (pOuter) {
        ctx.save();
        ctx.beginPath();
        pOuter.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.closePath();
        ctx.fillStyle = '#F2EADE';
        ctx.fill();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = '#C4B08D';
        ctx.stroke();
        ctx.restore();
      }
      return;
    }

    // Outdoor Sky Palettes
    const skyPal = {
      pirate_island: ['#0284C7', '#38BDF8', '#FEF3C7'],
      knight_castle: ['#2563EB', '#60A5FA', '#E0F2FE'],
      alpine_hills: ['#1D4ED8', '#60A5FA', '#DBEAFE'],
      ferris_mine: ['#0284C7', '#7DD3FC', '#E0F2FE'],
      meadow: ['#2B8FD4', '#7DD3FC', '#E0F2FE'],
    }[theme] || ['#2B8FD4', '#7DD3FC', '#E0F2FE'];

    const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
    skyGrad.addColorStop(0, skyPal[0]);
    skyGrad.addColorStop(0.65, skyPal[1]);
    skyGrad.addColorStop(1, skyPal[2]);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-30, -30, W + 60, horizonY + 32);

    // Sun Disc
    const sunPan = (((0.18 - headingRad / (Math.PI * 2)) % 1) + 1) % 1;
    const sunX = sunPan * (W + 120) - 60;
    const sunY = horizonY * (theme === 'pirate_island' ? 0.62 : 0.42);
    const sunG = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, 62);
    sunG.addColorStop(0, 'rgba(255, 250, 210, 0.95)');
    sunG.addColorStop(0.4, 'rgba(254, 240, 138, 0.36)');
    sunG.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = sunG;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 62, 0, Math.PI * 2);
    ctx.fill();

    // Soft Drifting Clouds (heading-locked parallax!)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    for (const c of this._cloudSeeds) {
      const pan = (((c.u - headingRad / (Math.PI * 2) + this._clock * 0.004) % 1) + 1) % 1;
      const cx = pan * (W + 160) - 80;
      const cy = c.v * horizonY;
      ctx.beginPath();
      ctx.ellipse(cx, cy, c.w * 0.5, c.h * 0.5, 0, 0, Math.PI * 2);
      ctx.ellipse(cx - c.w * 0.25, cy + 4, c.w * 0.34, c.h * 0.4, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + c.w * 0.26, cy + 5, c.w * 0.32, c.h * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Heading-Locked Parallax Horizon Mountain / Island / Castle Silhouettes
    const shift = ((((headingRad / (Math.PI * 2)) % 1) + 1) % 1) * W;
    const drawHorizonRange = (color, baseY, amp, peaks, offsetMult = 1) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(-40, baseY + 6);
      for (let sx = -40; sx <= W + 60; sx += 18) {
        const ang = ((sx + shift * offsetMult) / W) * Math.PI * 2;
        const h = Math.max(0, Math.sin(ang * peaks) * 0.5 + 0.5) * amp + Math.max(0, Math.cos(ang * (peaks * 0.6) + 1.2)) * (amp * 0.45);
        ctx.lineTo(sx, baseY - h);
      }
      ctx.lineTo(W + 60, baseY + 6);
      ctx.closePath();
      ctx.fill();
    };

    if (theme === 'alpine_hills') {
      drawHorizonRange('#7A92AD', horizonY, 108, 5, 0.72);
      drawHorizonRange('#E8F1F8', horizonY - 58, 38, 5, 0.72);
      drawHorizonRange('#475569', horizonY, 82, 4, 1.0);
      drawHorizonRange('#F8FAFC', horizonY - 48, 30, 4, 1.0);
      drawHorizonRange('#2D6A4F', horizonY, 34, 6, 1.38);
      // Soft atmospheric blue mountain mist
      const mistG = ctx.createLinearGradient(0, horizonY - 26, 0, horizonY + 8);
      mistG.addColorStop(0, 'rgba(219, 234, 254, 0)');
      mistG.addColorStop(1, 'rgba(219, 234, 254, 0.42)');
      ctx.fillStyle = mistG;
      ctx.fillRect(0, horizonY - 26, W, 34);
    } else if (theme === 'pirate_island') {
      // Towering Ha-Long-Bay karst sea-stack silhouettes on the horizon + misty turquoise sea haze
      drawHorizonRange('#155E75', horizonY, 96, 5, 0.72);
      drawHorizonRange('#0E7490', horizonY, 64, 3, 1.05);
      drawHorizonRange('#0F4C64', horizonY, 34, 4, 1.38);
      const mistG = ctx.createLinearGradient(0, horizonY - 24, 0, horizonY + 8);
      mistG.addColorStop(0, 'rgba(165, 243, 252, 0)');
      mistG.addColorStop(1, 'rgba(165, 243, 252, 0.36)');
      ctx.fillStyle = mistG;
      ctx.fillRect(0, horizonY - 24, W, 32);
      // Distant multi-sail galleon silhouette on horizon
      const shipPan = (((0.62 - headingRad / (Math.PI * 2)) % 1) + 1) % 1;
      const sx = shipPan * (W + 120) - 60;
      ctx.fillStyle = '#0F4C64';
      ctx.beginPath(); ctx.moveTo(sx - 20, horizonY); ctx.lineTo(sx + 20, horizonY); ctx.lineTo(sx + 15, horizonY - 8); ctx.lineTo(sx - 15, horizonY - 8); ctx.closePath(); ctx.fill();
      ctx.fillRect(sx - 1, horizonY - 34, 2.2, 26);
      ctx.beginPath(); ctx.moveTo(sx - 12, horizonY - 28); ctx.quadraticCurveTo(sx, horizonY - 32, sx + 12, horizonY - 28); ctx.lineTo(sx + 10, horizonY - 11); ctx.lineTo(sx - 10, horizonY - 11); ctx.closePath(); ctx.fill();
      // Warm sun-path shimmer across ocean
      const sunShimmer = ctx.createRadialGradient(sunX, horizonY + 6, 4, sunX, horizonY + 26, 95);
      sunShimmer.addColorStop(0, 'rgba(254, 240, 138, 0.42)');
      sunShimmer.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = sunShimmer;
      ctx.fillRect(sunX - 100, horizonY, 200, 56);
    } else if (theme === 'knight_castle') {
      drawHorizonRange('#6E8E6E', horizonY, 56, 4, 0.86);
      // Distant Gray-Brick Castle & Abbey skyline silhouette
      const csPan = (((0.45 - headingRad / (Math.PI * 2)) % 1) + 1) % 1;
      const cxK = csPan * (W + 160) - 80;
      ctx.fillStyle = '#64748B';
      ctx.fillRect(cxK - 54, horizonY - 34, 108, 34);
      ctx.fillStyle = '#7C8A9B';
      ctx.fillRect(cxK - 18, horizonY - 58, 36, 58);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cxK - 54, horizonY - 22); ctx.lineTo(cxK + 54, horizonY - 22);
      ctx.moveTo(cxK - 54, horizonY - 11); ctx.lineTo(cxK + 54, horizonY - 11);
      ctx.stroke();
      ctx.fillStyle = '#993D32';
      ctx.beginPath(); ctx.moveTo(cxK - 60, horizonY - 34); ctx.lineTo(cxK - 44, horizonY - 62); ctx.lineTo(cxK - 28, horizonY - 34); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(cxK + 28, horizonY - 34); ctx.lineTo(cxK + 44, horizonY - 62); ctx.lineTo(cxK + 60, horizonY - 34); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(cxK - 22, horizonY - 58); ctx.lineTo(cxK, horizonY - 82); ctx.lineTo(cxK + 22, horizonY - 58); ctx.closePath(); ctx.fill();
      drawHorizonRange('#4E7C4E', horizonY, 32, 3, 1.3);
    } else {
      drawHorizonRange('#5B9169', horizonY, 46, 4, 0.9);
    }

    // Ground Plane
    const groundPal = {
      pirate_island: ['#0891B2', '#06B6D4'],
      knight_castle: ['#4E8447', '#74A85B'],
      alpine_hills: ['#3B7C4B', '#5CA364'],
      ferris_mine: ['#0284C7', '#3C8D4A'],
      meadow: ['#3C7E48', '#6DBA66'],
    }[theme] || ['#3C7E48', '#6DBA66'];

    const gGrad = ctx.createLinearGradient(0, horizonY, 0, H);
    gGrad.addColorStop(0, groundPal[0]);
    gGrad.addColorStop(0.28, groundPal[1]);
    gGrad.addColorStop(1, groundPal[1]);
    ctx.fillStyle = gGrad;
    ctx.fillRect(-30, horizonY, W + 60, H - horizonY + 40);

    // Subtle ground shimmer stripes for ocean / grass perspective
    if (theme === 'pirate_island') {
      ctx.strokeStyle = 'rgba(224, 247, 250, 0.25)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const y = horizonY + 12 + i * 28 + Math.sin(this._clock * 1.8 + i) * 3;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
    }
  }

  _drawWorldTerrain3D(ctx, theme, clipPolyNear, clipSegmentNear, camZ = 30) {
    const fillPoly = (pts, color, stroke = null, lw = 1.5) => {
      const poly = clipPolyNear(pts);
      if (!poly) return;
      ctx.save();
      ctx.beginPath();
      poly.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lw;
        ctx.stroke();
      }
      ctx.restore();
    };
    const ellipsePts = (cx, cy, rx, ry, z, n = 22) => {
      const arr = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        arr.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry, z });
      }
      return arr;
    };
    const rectPts = (x0, y0, x1, y1, z) => [
      { x: x0, y: y0, z },
      { x: x1, y: y0, z },
      { x: x1, y: y1, z },
      { x: x0, y: y1, z },
    ];

    if (theme === 'pirate_island') {
      // Secluded karst island: turquoise lagoon, white-sand karst coves, limestone cliff plateaus & boardwalk jetty
      fillPoly(ellipsePts(645, 355, 265, 245, -0.35), 'rgba(34, 211, 238, 0.48)');
      fillPoly(ellipsePts(315, 355, 255, 268, -0.15), '#F2D794', '#C29B3F', 2);
      fillPoly(ellipsePts(600, 604, 125, 42, -0.12), '#F2D794', '#C29B3F', 1.6);
      fillPoly(ellipsePts(315, 320, 210, 195, 0.0), '#94A3B8', '#475569', 1.8);
      fillPoly(ellipsePts(315, 315, 196, 182, 0.25), '#2D8A4E');
      fillPoly(ellipsePts(910, 355, 165, 240, -0.15), '#F2D794', '#C29B3F', 2);
      fillPoly(ellipsePts(906, 348, 122, 185, 0.12), '#94A3B8', '#475569', 1.6);
      fillPoly(ellipsePts(906, 344, 112, 174, 0.28), '#2D8A4E');
      // Wooden Lagoon Jetty
      fillPoly(rectPts(478, 348, 568, 372, 0.8), '#8B5A2B', '#451A03', 1.5);
      // Red treasure map trail
      const seg = clipSegmentNear({ x: 770, y: 384, z: 0.35 }, { x: 838, y: 484, z: 0.35 });
      if (seg) {
        ctx.save();
        ctx.strokeStyle = '#DC2626';
        ctx.lineWidth = 3.5;
        ctx.setLineDash([8, 6]);
        ctx.beginPath(); ctx.moveTo(seg[0].x, seg[0].y); ctx.lineTo(seg[1].x, seg[1].y); ctx.stroke();
        ctx.restore();
      }
      return;
    }

    if (theme === 'knight_castle') {
      // Perspective ground grass strips so floor plane reads cleanly in 3D
      for (let gy = -200; gy <= 900; gy += 160) {
        fillPoly(rectPts(-200, gy, 1200, gy + 80, -0.02), 'rgba(54, 102, 52, 0.16)');
      }
      // Grand 10x7 Fortress: Big Organic Castle Lake (Burgsee) — West & East Drawbridge Basins
      fillPoly(ellipsePts(204, 136, 114, 58, -0.25), '#0EA5E9', '#64748B', 2.2);
      fillPoly(ellipsePts(426, 102, 132, 26, -0.25), '#0EA5E9');
      fillPoly(ellipsePts(676, 140, 142, 58, -0.25), '#0EA5E9', '#64748B', 2.4);
      fillPoly(ellipsePts(842, 106, 74, 24, -0.25), '#0EA5E9');
      // Huge double-ring gray-brick acropolis & paved cobblestone courtyard flat on z = 0!
      fillPoly(rectPts(130, 126, 875, 535, 0), '#7C8A9B', '#475569', 2.6);
      fillPoly(rectPts(164, 160, 840, 502, 0), '#94A3B8', '#64748B', 2.0);
      // Royal Approach Road into burgtor at (3,5)
      fillPoly(rectPts(296, 540, 406, 720, 0), '#94A3B8', '#475569', 1.8);
      // Far-Southern Meadow Brook (y=612..662) passing underneath Gray-Brick Road Bridge
      fillPoly(rectPts(240, 612, 985, 662, -0.25), '#0EA5E9', '#64748B', 2);
      fillPoly(rectPts(286, 604, 414, 668, 0.15), '#94A3B8', '#475569', 2);
      // Golden Wheat Field near Windmill (0,4)
      fillPoly(ellipsePts(64, 446, 86, 58, 0.05), '#EAB308', '#A16207', 1.5);
      // Royal Jousting Tournament Tilt List
      fillPoly(rectPts(372, 388, 620, 440, 0.18), '#EFE4CE', '#B6874A', 1.8);
      return;
    }

    if (theme === 'alpine_hills') {
      // Perspective ground grass strips so floor plane reads clearly in 3D
      for (let gy = -200; gy <= 900; gy += 160) {
        fillPoly(rectPts(-200, gy, 1200, gy + 80, -0.02), 'rgba(42, 92, 54, 0.16)');
      }
      // Elevated terraced green hills & rocky mountain plateau + split glacier brook (no river behind peaks or waterfall!)
      fillPoly(ellipsePts(520, 310, 440, 210, 0.08), '#63B469');
      fillPoly(ellipsePts(595, 225, 290, 125, 0.25), '#76C275');
      // Upper rocky gorge & glacier brook (y = 116..262, stopping cleanly at waterfall crest)
      fillPoly([
        { x: 638, y: 116, z: -0.45 }, { x: 676, y: 116, z: -0.45 },
        { x: 686, y: 196, z: -0.45 }, { x: 678, y: 262, z: -0.45 },
        { x: 622, y: 262, z: -0.45 }, { x: 620, y: 196, z: -0.45 },
      ], '#334155');
      fillPoly([
        { x: 649, y: 119, z: -0.35 }, { x: 664, y: 119, z: -0.35 },
        { x: 673, y: 196, z: -0.35 }, { x: 666, y: 260, z: -0.35 },
        { x: 636, y: 260, z: -0.35 }, { x: 633, y: 196, z: -0.35 },
      ], '#0EA5E9');
      // Lower meandering canyon & valley river (plunge pool -> h_6_5 -> footbridge -> south edge)
      fillPoly([
        { x: 610, y: 400, z: -0.45 }, { x: 688, y: 400, z: -0.45 },
        { x: 664, y: 474, z: -0.45 }, { x: 668, y: 554, z: -0.45 },
        { x: 650, y: 636, z: -0.45 }, { x: 632, y: 720, z: -0.45 },
        { x: 572, y: 720, z: -0.45 }, { x: 590, y: 636, z: -0.45 },
        { x: 604, y: 554, z: -0.45 }, { x: 600, y: 474, z: -0.45 },
      ], '#334155');
      fillPoly([
        { x: 622, y: 404, z: -0.35 }, { x: 676, y: 404, z: -0.35 },
        { x: 654, y: 474, z: -0.35 }, { x: 656, y: 554, z: -0.35 },
        { x: 639, y: 636, z: -0.35 }, { x: 621, y: 720, z: -0.35 },
        { x: 583, y: 720, z: -0.35 }, { x: 601, y: 636, z: -0.35 },
        { x: 615, y: 554, z: -0.35 }, { x: 612, y: 474, z: -0.35 },
      ], '#0EA5E9');
      // Foaming Waterfall Plunge Pool below h_sc_waterfall at (650, 404)
      fillPoly(ellipsePts(650, 404, 34, 14, 0), '#38BDF8', '#E0F2FE', 1.6);
      // Crystal Alpine Lake (Bergsee) near (2.2, 2.1)
      fillPoly(ellipsePts(272, 258, 76, 44, -0.05), '#0EA5E9', '#94A3B8', 2.2);
      return;
    }

    if (theme === 'ferris_mine') {
      fillPoly(ellipsePts(255, 345, 200, 275, -0.15), '#F3CA6F');
      fillPoly(ellipsePts(255, 345, 165, 235, 0.0), '#5AC482');
      fillPoly(rectPts(382, 50, 442, 640, -0.35), '#2BBCE0');
      // Only draw flat Mountain Rock Island surface when camera is above ground (avoid overhead flat sheet inside mine!)
      if (camZ >= 2) {
        fillPoly(ellipsePts(765, 345, 185, 255, -0.1), '#62524A');
      }
    }
  }

  _drawDrawable(ctx, d) {
    ctx.save();
    ctx.globalAlpha = d.alpha ?? 1;
    if (d.kind === 'xmas_hero') this._drawShadedChristmasTree(ctx, d.proj, d.lightsOn);
    else if (d.kind === 'ferris_hero') this._draw3DFerrisWheel(ctx, d.proj, 1.35);
    else if (d.kind === 'train') this._drawDistantTrain(ctx, d);
    else if (d.kind === 'scenery') this._drawScenery3D(ctx, d.sc, d.proj, d.lightsOn, d.clearScale);
    ctx.restore();
  }

  _drawScenery3D(ctx, sc, p, lightsOn, clearScale = null) {
    const s = p.scale * (clearScale !== null ? clearScale : Math.min(1.05, Number(sc.scale) || 1) * 0.68);
    const bx = p.x;
    const by = p.y;
    if (s < 0.015) return;

    ctx.save();
    // Soft feathered AO contact shadow anchoring every 3D object firmly onto the floor!
    const baseHalfW = getSceneryBaseHalfW(sc.type);
    if (sc.type === 'pirate_ship') {
      ctx.fillStyle = 'rgba(103, 232, 249, 0.34)';
      ctx.beginPath(); ctx.ellipse(bx, by, 58 * s, 12 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.beginPath(); ctx.ellipse(bx, by + 2 * s, 46 * s, 6 * s, 0, 0, Math.PI * 2); ctx.fill();
    } else if (sc.type !== 'lake_pond') {
      this._drawSoftGroundShadow(ctx, bx, by, baseHalfW * s, Math.max(4, baseHalfW * 0.26 * s), 1);
    }
    switch (sc.type) {
      case 'abyss_peak': {
        const w = 195 * s, h = 230 * s;
        // Left shoulder peak
        ctx.fillStyle = '#64748B';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.56, by); ctx.lineTo(bx - w * 0.28, by - h * 0.72); ctx.lineTo(bx, by); ctx.closePath(); ctx.fill();
        // Right shoulder peak
        ctx.fillStyle = '#475569';
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + w * 0.30, by - h * 0.68); ctx.lineTo(bx + w * 0.56, by); ctx.closePath(); ctx.fill();
        // Center hero granite massif
        ctx.fillStyle = '#73859B';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.44, by); ctx.lineTo(bx, by - h); ctx.lineTo(bx + w * 0.44, by); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#3E4C5E';
        ctx.beginPath(); ctx.moveTo(bx, by - h); ctx.lineTo(bx + w * 0.44, by); ctx.lineTo(bx + w * 0.04, by); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath(); ctx.moveTo(bx, by - h); ctx.lineTo(bx + w * 0.18, by - h * 0.62); ctx.lineTo(bx + w * 0.02, by - h * 0.68); ctx.lineTo(bx - w * 0.18, by - h * 0.58); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#1F5E3F';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.36, by); ctx.lineTo(bx - w * 0.28, by - 36 * s); ctx.lineTo(bx - w * 0.20, by); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(bx + w * 0.20, by); ctx.lineTo(bx + w * 0.28, by - 34 * s); ctx.lineTo(bx + w * 0.36, by); ctx.closePath(); ctx.fill();
        break;
      }
      case 'green_hill': {
        // Multi-tiered Duplo/Playmobil 3D stepped hill with vertical limestone/earth cliff risers
        const w = 185 * s, h = 108 * s;
        ctx.fillStyle = '#8B6F4E';
        ctx.fillRect(bx - w * 0.48, by - h * 0.28, w * 0.96, h * 0.28);
        ctx.fillStyle = '#3D9A4E';
        ctx.beginPath(); ctx.ellipse(bx, by - h * 0.26, w * 0.50, h * 0.34, 0, Math.PI, 0); ctx.fill();
        ctx.fillStyle = '#9E8362';
        ctx.fillRect(bx - w * 0.34, by - h * 0.58, w * 0.68, h * 0.24);
        ctx.fillStyle = '#52C06B';
        ctx.beginPath(); ctx.ellipse(bx, by - h * 0.56, w * 0.36, h * 0.34, 0, Math.PI, 0); ctx.fill();
        ctx.fillStyle = '#1F5E3F';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.22, by - h * 0.56); ctx.lineTo(bx - w * 0.16, by - h * 1.02); ctx.lineTo(bx - w * 0.10, by - h * 0.56); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#5C3A21'; ctx.lineWidth = Math.max(1.5, 3 * s);
        ctx.beginPath(); ctx.moveTo(bx + w * 0.12, by - h * 0.80); ctx.lineTo(bx + w * 0.12, by - h * 1.08); ctx.moveTo(bx + w * 0.05, by - h * 0.98); ctx.lineTo(bx + w * 0.19, by - h * 0.98); ctx.stroke();
        break;
      }
      case 'oak_trees': {
        for (const [ox, scT] of [[-24, 0.9], [4, 1.15], [30, 0.88]]) {
          const tx = bx + ox * s, ts = s * scT;
          ctx.fillStyle = '#6F472B'; ctx.fillRect(tx - 5 * ts, by - 28 * ts, 10 * ts, 28 * ts);
          ctx.fillStyle = '#1F6E43';
          ctx.beginPath(); ctx.arc(tx - 12 * ts, by - 44 * ts, 20 * ts, 0, Math.PI * 2); ctx.arc(tx + 12 * ts, by - 42 * ts, 19 * ts, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#38A169';
          ctx.beginPath(); ctx.arc(tx, by - 58 * ts, 24 * ts, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#7AE582';
          ctx.beginPath(); ctx.arc(tx - 6 * ts, by - 64 * ts, 11 * ts, 0, Math.PI * 2); ctx.fill();
        }
        break;
      }
      case 'karst_hill': {
        const w = 158 * s, h = 245 * s;
        // Towering faceted pale-limestone karst pillars
        ctx.fillStyle = '#475569';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.48, by); ctx.lineTo(bx - w * 0.36, by - h * 0.88); ctx.lineTo(bx + w * 0.06, by - h); ctx.lineTo(bx + w * 0.14, by); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#94A3B8';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.42, by); ctx.lineTo(bx - w * 0.30, by - h * 0.84); ctx.lineTo(bx - w * 0.08, by - h * 0.94); ctx.lineTo(bx - w * 0.08, by); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#64748B';
        ctx.beginPath(); ctx.moveTo(bx + w * 0.04, by); ctx.lineTo(bx + w * 0.10, by - h * 0.72); ctx.lineTo(bx + w * 0.44, by - h * 0.68); ctx.lineTo(bx + w * 0.50, by); ctx.closePath(); ctx.fill();
        // Vertical dark shadow clefts
        ctx.fillStyle = '#0F172A';
        ctx.beginPath(); ctx.arc(bx, by, 24 * s, Math.PI, 0); ctx.fill();
        // Lush jungle canopy cap & swaying summit palms
        ctx.fillStyle = '#2D8A4E';
        ctx.beginPath(); ctx.ellipse(bx - w * 0.16, by - h * 0.94, w * 0.30, 18 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(bx + w * 0.26, by - h * 0.70, w * 0.24, 15 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#7D4E32'; ctx.lineWidth = Math.max(2, 5 * s);
        ctx.beginPath(); ctx.moveTo(bx - w * 0.18, by - h * 0.96); ctx.quadraticCurveTo(bx - w * 0.24, by - h * 1.12, bx - w * 0.28, by - h * 1.22); ctx.stroke();
        ctx.strokeStyle = '#2FB36D'; ctx.lineWidth = Math.max(2, 4.5 * s);
        const px = bx - w * 0.28, py = by - h * 1.22;
        for (const [fx, fy] of [[-22, 8], [-6, -16], [18, 6]]) {
          ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + fx * s, py + fy * s); ctx.stroke();
        }
        break;
      }
      case 'treehouse_hill': {
        const w = 152 * s, h = 250 * s;
        // Stepped limestone & emerald jungle hill
        ctx.fillStyle = '#64748B';
        ctx.fillRect(bx - w * 0.48, by - h * 0.24, w * 0.96, h * 0.24);
        ctx.fillStyle = '#2D8A4E';
        ctx.beginPath(); ctx.ellipse(bx, by - h * 0.24, w * 0.50, h * 0.14, 0, Math.PI, 0); ctx.fill();
        ctx.fillStyle = '#7E8E9F';
        ctx.fillRect(bx - w * 0.34, by - h * 0.44, w * 0.68, h * 0.20);
        ctx.fillStyle = '#52C06B';
        ctx.beginPath(); ctx.ellipse(bx, by - h * 0.44, w * 0.36, h * 0.10, 0, Math.PI, 0); ctx.fill();
        // Gnarled banyan trunk
        ctx.fillStyle = '#6B3E26'; ctx.fillRect(bx - 12 * s, by - h * 0.66, 24 * s, h * 0.24);
        // Tall bamboo stilts & X-braces
        ctx.strokeStyle = '#A39B43'; ctx.lineWidth = Math.max(1.8, 5 * s);
        ctx.beginPath();
        ctx.moveTo(bx - 36 * s, by - h * 0.42); ctx.lineTo(bx - 30 * s, by - h * 0.64);
        ctx.moveTo(bx + 36 * s, by - h * 0.42); ctx.lineTo(bx + 30 * s, by - h * 0.64);
        ctx.moveTo(bx - 34 * s, by - h * 0.46); ctx.lineTo(bx + 32 * s, by - h * 0.62);
        ctx.moveTo(bx + 34 * s, by - h * 0.46); ctx.lineTo(bx - 32 * s, by - h * 0.62);
        ctx.stroke();
        // Elevated deck & hanging rope ladder
        ctx.fillStyle = '#8C5A3C'; ctx.fillRect(bx - 48 * s, by - h * 0.66, 96 * s, 10 * s);
        ctx.strokeStyle = '#B88830'; ctx.lineWidth = Math.max(1.2, 2.2 * s);
        ctx.beginPath(); ctx.moveTo(bx + 28 * s, by - h * 0.62); ctx.lineTo(bx + 28 * s, by - h * 0.40); ctx.moveTo(bx + 36 * s, by - h * 0.62); ctx.lineTo(bx + 36 * s, by - h * 0.40); ctx.stroke();
        // Cabin & glowing amber windows
        ctx.fillStyle = '#7D4E32'; ctx.fillRect(bx - 32 * s, by - h * 0.84, 64 * s, 46 * s);
        ctx.fillStyle = '#FDE047';
        ctx.beginPath(); ctx.arc(bx - 16 * s, by - h * 0.76, 6 * s, 0, Math.PI * 2); ctx.arc(bx + 16 * s, by - h * 0.76, 6 * s, 0, Math.PI * 2); ctx.fill();
        // Golden-straw thatch pitched roof & grounded Jolly Roger flagpole
        ctx.fillStyle = '#E2AD46';
        ctx.beginPath(); ctx.moveTo(bx - 46 * s, by - h * 0.82); ctx.lineTo(bx, by - h); ctx.lineTo(bx + 46 * s, by - h * 0.82); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#451A03'; ctx.fillRect(bx - 1.5 * s, by - h - 24 * s, Math.max(1.5, 3 * s), 25 * s);
        ctx.fillStyle = '#0F172A'; ctx.fillRect(bx, by - h - 22 * s, 22 * s, 14 * s);
        break;
      }
      case 'pirate_tavern': {
        const w = 132 * s, h = 112 * s;
        ctx.fillStyle = '#4A2D19';
        ctx.fillRect(bx - w * 0.44, by - 16 * s, 9 * s, 16 * s);
        ctx.fillRect(bx + w * 0.36, by - 16 * s, 9 * s, 16 * s);
        ctx.fillStyle = '#8C5A3C'; ctx.fillRect(bx - w * 0.5, by - 22 * s, w, 10 * s);
        ctx.fillStyle = '#EFE4CE'; ctx.fillRect(bx - w * 0.42, by - 64 * s, w * 0.84, 42 * s);
        ctx.strokeStyle = '#5C3A21'; ctx.lineWidth = Math.max(1.2, 2.5 * s);
        ctx.strokeRect(bx - w * 0.42, by - 64 * s, w * 0.84, 42 * s);
        ctx.fillStyle = '#FDE047';
        ctx.fillRect(bx - w * 0.28, by - 52 * s, 14 * s, 14 * s);
        ctx.fillRect(bx + w * 0.14, by - 52 * s, 14 * s, 14 * s);
        ctx.fillStyle = '#D9A441';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.52, by - 62 * s); ctx.lineTo(bx, by - h); ctx.lineTo(bx + w * 0.52, by - 62 * s); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#451A03'; ctx.fillRect(bx + w * 0.26 - 1.5 * s, by - h - 20 * s, Math.max(1.5, 3 * s), h * 0.35 + 20 * s);
        ctx.fillStyle = '#0F172A'; ctx.fillRect(bx + w * 0.26, by - h - 18 * s, 18 * s, 12 * s);
        break;
      }
      case 'beacon_tower': {
        ctx.strokeStyle = '#6F4324'; ctx.lineWidth = Math.max(2, 5.5 * s);
        ctx.beginPath();
        ctx.moveTo(bx - 28 * s, by); ctx.lineTo(bx - 10 * s, by - 110 * s);
        ctx.moveTo(bx + 28 * s, by); ctx.lineTo(bx + 10 * s, by - 110 * s);
        ctx.moveTo(bx - 22 * s, by - 36 * s); ctx.lineTo(bx + 18 * s, by - 66 * s);
        ctx.moveTo(bx + 22 * s, by - 36 * s); ctx.lineTo(bx - 18 * s, by - 66 * s);
        ctx.stroke();
        ctx.fillStyle = '#7D4E32'; ctx.fillRect(bx - 22 * s, by - 118 * s, 44 * s, 10 * s);
        ctx.fillStyle = '#EA580C'; ctx.beginPath(); ctx.arc(bx, by - 130 * s, (13 + Math.sin(this._clock * 10) * 2) * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#FACC15'; ctx.beginPath(); ctx.arc(bx, by - 130 * s, 7 * s, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'pirate_camp': {
        ctx.fillStyle = '#E5D5B5';
        ctx.beginPath(); ctx.moveTo(bx - 42 * s, by); ctx.lineTo(bx - 22 * s, by - 46 * s); ctx.lineTo(bx - 2 * s, by); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#52525B';
        ctx.beginPath(); ctx.moveTo(bx + 8 * s, by); ctx.lineTo(bx + 28 * s, by - 42 * s); ctx.lineTo(bx + 48 * s, by); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#F97316'; ctx.beginPath(); ctx.arc(bx + 2 * s, by - 8 * s, 8 * s, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'castle_wall': {
        // Monumental battered gray-brick outer fortress curtain wall + towering corner bastion turret
        const w = 156 * s, h = 152 * s;
        ctx.fillStyle = '#7C8A9B';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.54, by); ctx.lineTo(bx - w * 0.48, by - h * 0.72); ctx.lineTo(bx + w * 0.48, by - h * 0.72); ctx.lineTo(bx + w * 0.54, by); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#475569'; ctx.lineWidth = Math.max(0.8, 1.5 * s);
        for (let row = 1; row <= 4; row++) {
          const ry = by - h * 0.72 * (row / 5);
          ctx.beginPath(); ctx.moveTo(bx - w * 0.50, ry); ctx.lineTo(bx + w * 0.50, ry); ctx.stroke();
        }
        ctx.fillStyle = '#94A3B8';
        ctx.fillRect(bx - w * 0.40, by - h * 0.68, 18 * s, h * 0.68);
        ctx.fillRect(bx - w * 0.08, by - h * 0.68, 18 * s, h * 0.68);
        ctx.fillStyle = '#1E293B';
        ctx.fillRect(bx - w * 0.22, by - h * 0.52, 5 * s, 22 * s);
        ctx.fillStyle = '#DC2626';
        ctx.fillRect(bx - w * 0.25, by - h * 0.34, 14 * s, 18 * s);
        ctx.fillStyle = '#7D4E32'; ctx.fillRect(bx - w * 0.52, by - h * 0.80, w * 1.04, h * 0.12);
        ctx.fillStyle = '#D9483B';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.56, by - h * 0.78); ctx.lineTo(bx - w * 0.46, by - h * 1.02); ctx.lineTo(bx + w * 0.46, by - h * 1.02); ctx.lineTo(bx + w * 0.56, by - h * 0.78); ctx.closePath(); ctx.fill();
        // Towering corner bastion turret (h * 1.44)
        ctx.fillStyle = '#94A3B8'; ctx.fillRect(bx + w * 0.22, by - h * 1.04, 42 * s, h * 1.04);
        ctx.strokeStyle = '#475569';
        for (let row = 1; row <= 4; row++) {
          const ry = by - h * 1.04 * (row / 5);
          ctx.beginPath(); ctx.moveTo(bx + w * 0.22, ry); ctx.lineTo(bx + w * 0.22 + 42 * s, ry); ctx.stroke();
        }
        ctx.fillStyle = '#7D4E32'; ctx.fillRect(bx + w * 0.20, by - h * 1.10, 46 * s, 10 * s);
        ctx.fillStyle = '#D9483B';
        ctx.beginPath(); ctx.moveTo(bx + w * 0.16, by - h * 1.08); ctx.lineTo(bx + w * 0.22 + 21 * s, by - h * 1.44); ctx.lineTo(bx + w * 0.22 + 48 * s, by - h * 1.08); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#451A03'; ctx.fillRect(bx + w * 0.22 + 19.5 * s, by - h * 1.44 - 22 * s, Math.max(1.5, 3 * s), 22 * s);
        ctx.fillStyle = '#DC2626'; ctx.fillRect(bx + w * 0.22 + 21 * s, by - h * 1.44 - 20 * s, 20 * s, 12 * s);
        break;
      }
      case 'medieval_house': {
        const w = 96 * s, h = 104 * s;
        ctx.fillStyle = '#B8A992'; ctx.fillRect(bx - w * 0.44, by - 32 * s, w * 0.88, 32 * s);
        ctx.fillStyle = '#F6EEE0'; ctx.fillRect(bx - w * 0.48, by - 64 * s, w * 0.96, 34 * s);
        ctx.strokeStyle = '#5C3A21'; ctx.lineWidth = Math.max(1.2, 2.5 * s);
        ctx.strokeRect(bx - w * 0.48, by - 64 * s, w * 0.96, 34 * s);
        ctx.fillStyle = '#FDE047'; ctx.fillRect(bx - 22 * s, by - 54 * s, 13 * s, 13 * s); ctx.fillRect(bx + 10 * s, by - 54 * s, 13 * s, 13 * s);
        ctx.fillStyle = '#D9483B';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.54, by - 62 * s); ctx.lineTo(bx, by - h); ctx.lineTo(bx + w * 0.54, by - 62 * s); ctx.closePath(); ctx.fill();
        break;
      }
      case 'lake_pond': {
        ctx.fillStyle = '#94A3B8'; ctx.beginPath(); ctx.ellipse(bx, by, 76 * s, 20 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0EA5E9'; ctx.beginPath(); ctx.ellipse(bx, by, 66 * s, 14 * s, 0, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'basalt_stacks': {
        ctx.fillStyle = '#334155'; ctx.fillRect(bx - 32 * s, by - 82 * s, 26 * s, 82 * s);
        ctx.fillStyle = '#1E293B'; ctx.fillRect(bx, by - 110 * s, 32 * s, 110 * s);
        ctx.fillStyle = '#65A30D';
        ctx.beginPath(); ctx.ellipse(bx - 19 * s, by - 82 * s, 15 * s, 6 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(bx + 16 * s, by - 110 * s, 18 * s, 7 * s, 0, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'village': {
        const w = 90 * s, h = 92 * s;
        ctx.fillStyle = '#EAE2D3'; ctx.fillRect(bx - w * 0.44, by - 36 * s, w * 0.88, 36 * s);
        ctx.fillStyle = '#9C6B43'; ctx.fillRect(bx - w * 0.46, by - 60 * s, w * 0.92, 26 * s);
        ctx.fillStyle = '#6F472B'; ctx.fillRect(bx - w * 0.50, by - 40 * s, w, 7 * s);
        ctx.fillStyle = '#FDE047'; ctx.fillRect(bx - 20 * s, by - 54 * s, 11 * s, 11 * s); ctx.fillRect(bx + 10 * s, by - 54 * s, 11 * s, 11 * s);
        ctx.fillStyle = '#B45309';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.56, by - 58 * s); ctx.lineTo(bx, by - h); ctx.lineTo(bx + w * 0.56, by - 58 * s); ctx.closePath(); ctx.fill();
        break;
      }
      case 'waterfall_cliff': {
        const w = 160 * s, h = 155 * s;
        ctx.fillStyle = '#334155';
        ctx.fillRect(bx - w * 0.5, by - h, w, h);
        ctx.fillStyle = '#40916C';
        ctx.fillRect(bx - w * 0.52, by - h - 10 * s, w * 1.04, 16 * s);
        ctx.fillStyle = '#7DD3FC';
        const shimmer = (this._clock * 30 * s) % (18 * s);
        ctx.fillRect(bx - w * 0.28, by - h, w * 0.18, h);
        ctx.fillRect(bx + w * 0.08, by - h, w * 0.16, h);
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.fillRect(bx - w * 0.22, by - h + shimmer, w * 0.05, 16 * s);
        ctx.fillRect(bx + w * 0.13, by - h + shimmer, w * 0.05, 16 * s);
        ctx.fillStyle = 'rgba(255,255,255,0.82)';
        ctx.beginPath(); ctx.ellipse(bx, by, w * 0.46, 12 * s, 0, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'volcano_crater': {
        const w = 175 * s, h = 165 * s;
        ctx.fillStyle = '#572616';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.5, by); ctx.lineTo(bx - w * 0.16, by - h); ctx.lineTo(bx + w * 0.16, by - h); ctx.lineTo(bx + w * 0.5, by); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#F97316';
        ctx.beginPath(); ctx.ellipse(bx, by - h, w * 0.16, 8 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(203, 213, 225, 0.5)';
        const smokeY = by - h - (22 + Math.sin(this._clock * 2) * 8) * s;
        ctx.beginPath(); ctx.arc(bx, smokeY, 22 * s, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'forest': {
        for (const [ox, scT] of [[-26, 0.85], [0, 1.1], [28, 0.9]]) {
          const tx = bx + ox * s, ts = s * scT;
          ctx.fillStyle = '#5C3A21'; ctx.fillRect(tx - 4 * ts, by - 22 * ts, 8 * ts, 22 * ts);
          ctx.fillStyle = '#1F5E3F';
          ctx.beginPath(); ctx.moveTo(tx - 24 * ts, by - 18 * ts); ctx.lineTo(tx, by - 88 * ts); ctx.lineTo(tx + 24 * ts, by - 18 * ts); ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#2D6A4F';
          ctx.beginPath(); ctx.moveTo(tx - 18 * ts, by - 46 * ts); ctx.lineTo(tx, by - 102 * ts); ctx.lineTo(tx + 18 * ts, by - 46 * ts); ctx.closePath(); ctx.fill();
        }
        break;
      }
      case 'palm_grove': {
        for (const [ox, lean] of [[-18, -14], [18, 12]]) {
          const tx = bx + ox * s;
          ctx.strokeStyle = '#7D4E32'; ctx.lineWidth = Math.max(2, 7 * s); ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(tx, by); ctx.quadraticCurveTo(tx + lean * 0.5 * s, by - 48 * s, tx + lean * s, by - 86 * s); ctx.stroke();
          ctx.strokeStyle = '#2FB36D'; ctx.lineWidth = Math.max(2, 6 * s);
          const lx = tx + lean * s, ly = by - 86 * s;
          for (const [fx, fy] of [[-28, 10], [-14, -18], [16, -16], [28, 12]]) {
            ctx.beginPath(); ctx.moveTo(lx, ly); ctx.quadraticCurveTo(lx + fx * 0.5 * s, ly + fy * 0.3 * s - 8 * s, lx + fx * s, ly + fy * s); ctx.stroke();
          }
        }
        break;
      }
      case 'pirate_ship': {
        const w = 110 * s, h = 115 * s;
        ctx.fillStyle = '#6B3E26';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.5, by - 24 * s); ctx.lineTo(bx + w * 0.5, by - 24 * s); ctx.lineTo(bx + w * 0.38, by); ctx.lineTo(bx - w * 0.38, by); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#451A03'; ctx.fillRect(bx - 3 * s, by - h, 6 * s, h - 22 * s);
        ctx.fillStyle = '#FEF3C7';
        ctx.beginPath(); ctx.moveTo(bx - 32 * s, by - h * 0.78); ctx.quadraticCurveTo(bx, by - h * 0.88, bx + 32 * s, by - h * 0.78); ctx.lineTo(bx + 28 * s, by - 34 * s); ctx.lineTo(bx - 28 * s, by - 34 * s); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#0F172A';
        ctx.beginPath(); ctx.moveTo(bx, by - h); ctx.lineTo(bx + 24 * s, by - h + 8 * s); ctx.lineTo(bx, by - h + 16 * s); ctx.closePath(); ctx.fill();
        break;
      }
      case 'skull_rock': {
        const w = 135 * s, h = 140 * s;
        ctx.fillStyle = '#334155';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.5, by); ctx.quadraticCurveTo(bx - w * 0.45, by - h, bx, by - h); ctx.quadraticCurveTo(bx + w * 0.45, by - h, bx + w * 0.5, by); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#0F172A';
        ctx.beginPath(); ctx.arc(bx - 20 * s, by - h * 0.56, 13 * s, 0, Math.PI * 2); ctx.arc(bx + 20 * s, by - h * 0.56, 13 * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#FACC15';
        ctx.beginPath(); ctx.arc(bx - 20 * s, by - h * 0.54, 5 * s, 0, Math.PI * 2); ctx.arc(bx + 20 * s, by - h * 0.54, 5 * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0B1320';
        ctx.beginPath(); ctx.arc(bx, by, 26 * s, Math.PI, 0); ctx.fill();
        break;
      }
      case 'lighthouse': {
        // Stepped grey basalt sea-stack rock outcrop & white surf halo anchoring the tower
        ctx.fillStyle = 'rgba(224, 247, 250, 0.52)';
        ctx.beginPath(); ctx.ellipse(bx, by, 38 * s, 9 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#475569';
        ctx.beginPath(); ctx.moveTo(bx - 30 * s, by); ctx.lineTo(bx - 22 * s, by - 24 * s); ctx.lineTo(bx + 22 * s, by - 24 * s); ctx.lineTo(bx + 30 * s, by); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#FFFDF8';
        ctx.beginPath(); ctx.moveTo(bx - 18 * s, by - 16 * s); ctx.lineTo(bx - 11 * s, by - 115 * s); ctx.lineTo(bx + 11 * s, by - 115 * s); ctx.lineTo(bx + 18 * s, by - 16 * s); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#DC2626';
        ctx.fillRect(bx - 15 * s, by - 48 * s, 30 * s, 22 * s);
        ctx.fillRect(bx - 13 * s, by - 88 * s, 26 * s, 20 * s);
        ctx.fillStyle = '#FEF08A'; ctx.fillRect(bx - 10 * s, by - 132 * s, 20 * s, 17 * s);
        ctx.fillStyle = '#DC2626';
        ctx.beginPath(); ctx.moveTo(bx - 15 * s, by - 132 * s); ctx.lineTo(bx, by - 150 * s); ctx.lineTo(bx + 15 * s, by - 132 * s); ctx.closePath(); ctx.fill();
        break;
      }
      case 'castle_keep': {
        const w = 165 * s, h = 152 * s;
        ctx.fillStyle = '#7C8A9B'; ctx.fillRect(bx - w * 0.5, by - h * 0.62, w, h * 0.62);
        ctx.fillStyle = '#94A3B8'; ctx.fillRect(bx - w * 0.28, by - h * 0.90, w * 0.56, h * 0.90);
        ctx.strokeStyle = '#475569'; ctx.lineWidth = Math.max(0.8, 1.4 * s);
        for (let row = 1; row <= 4; row++) {
          const ry = by - h * 0.62 * (row / 5);
          ctx.beginPath(); ctx.moveTo(bx - w * 0.5, ry); ctx.lineTo(bx + w * 0.5, ry); ctx.stroke();
        }
        // Gothic Rose Window
        ctx.fillStyle = '#FDE047'; ctx.beginPath(); ctx.arc(bx, by - h * 0.72, 11 * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#D9483B';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.30, by - h * 0.90); ctx.lineTo(bx, by - h * 1.18); ctx.lineTo(bx + w * 0.30, by - h * 0.90); ctx.closePath(); ctx.fill();
        // Twin Flanking Gray-Brick Turrets with Terracotta-Red Cones
        ctx.fillStyle = '#94A3B8';
        ctx.fillRect(bx - w * 0.56, by - h * 0.86, 36 * s, h * 0.86);
        ctx.fillRect(bx + w * 0.56 - 36 * s, by - h * 0.86, 36 * s, h * 0.86);
        ctx.fillStyle = '#D9483B';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.60, by - h * 0.86); ctx.lineTo(bx - w * 0.56 + 18 * s, by - h * 1.24); ctx.lineTo(bx - w * 0.56 + 40 * s, by - h * 0.86); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(bx + w * 0.56 - 40 * s, by - h * 0.86); ctx.lineTo(bx + w * 0.56 - 18 * s, by - h * 1.24); ctx.lineTo(bx + w * 0.60, by - h * 0.86); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#1E293B'; ctx.beginPath(); ctx.arc(bx, by, 20 * s, Math.PI, 0); ctx.fill();
        break;
      }
      case 'watchtower': {
        ctx.fillStyle = '#94A3B8'; ctx.fillRect(bx - 24 * s, by - 110 * s, 48 * s, 110 * s);
        ctx.strokeStyle = '#475569'; ctx.lineWidth = Math.max(0.8, 1.3 * s);
        for (let row = 1; row <= 4; row++) {
          const ry = by - 110 * s * (row / 5);
          ctx.beginPath(); ctx.moveTo(bx - 24 * s, ry); ctx.lineTo(bx + 24 * s, ry); ctx.stroke();
        }
        ctx.fillStyle = '#7D4E32'; ctx.fillRect(bx - 28 * s, by - 118 * s, 56 * s, 12 * s);
        ctx.fillStyle = '#D9483B';
        ctx.beginPath(); ctx.moveTo(bx - 32 * s, by - 118 * s); ctx.lineTo(bx, by - 158 * s); ctx.lineTo(bx + 32 * s, by - 118 * s); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#FDE047'; ctx.fillRect(bx - 7 * s, by - 82 * s, 14 * s, 20 * s);
        break;
      }
      case 'windmill': {
        ctx.fillStyle = '#E2E8F0';
        ctx.beginPath(); ctx.moveTo(bx - 26 * s, by); ctx.lineTo(bx - 16 * s, by - 88 * s); ctx.lineTo(bx + 16 * s, by - 88 * s); ctx.lineTo(bx + 26 * s, by); ctx.closePath(); ctx.fill();
        ctx.save(); ctx.translate(bx, by - 78 * s); ctx.rotate(this._clock * 0.8);
        ctx.strokeStyle = '#5C3A21'; ctx.lineWidth = Math.max(2, 4 * s);
        ctx.beginPath(); ctx.moveTo(-42 * s, 0); ctx.lineTo(42 * s, 0); ctx.moveTo(0, -42 * s); ctx.lineTo(0, 42 * s); ctx.stroke();
        ctx.fillStyle = '#FFFDF8';
        ctx.fillRect(10 * s, 2 * s, 30 * s, 10 * s); ctx.fillRect(-40 * s, -12 * s, 30 * s, 10 * s);
        ctx.fillRect(2 * s, -40 * s, 10 * s, 30 * s); ctx.fillRect(-12 * s, 10 * s, 10 * s, 30 * s);
        ctx.restore();
        break;
      }
      case 'ferris_wheel':
        this._draw3DFerrisWheel(ctx, p, Math.max(0.6, Math.min(2.2, Number(sc.scale) || 1)));
        break;
      case 'christmas_tree':
        this._drawShadedChristmasTree(ctx, { ...p, scale: s * 0.42 }, lightsOn);
        break;
      case 'fireplace': {
        const w = 80 * s, h = 72 * s;
        ctx.fillStyle = '#B45309'; ctx.fillRect(bx - w * 0.5, by - h, w, h);
        ctx.fillStyle = '#5C3A21'; ctx.fillRect(bx - w * 0.55, by - h, w * 1.1, 10 * s);
        ctx.fillStyle = '#1E293B'; ctx.fillRect(bx - 18 * s, by - 36 * s, 36 * s, 36 * s);
        ctx.fillStyle = '#FACC15'; ctx.beginPath(); ctx.arc(bx, by - 14 * s, (10 + Math.sin(this._clock * 12) * 2) * s, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'gift_boxes': {
        ctx.fillStyle = '#DC2626'; ctx.fillRect(bx - 28 * s, by - 32 * s, 28 * s, 32 * s);
        ctx.fillStyle = '#15803D'; ctx.fillRect(bx, by - 44 * s, 30 * s, 44 * s);
        ctx.fillStyle = '#FACC15'; ctx.fillRect(bx - 16 * s, by - 32 * s, 5 * s, 32 * s); ctx.fillRect(bx + 12 * s, by - 44 * s, 5 * s, 44 * s);
        break;
      }
      default: {
        // Generic storybook house/pavilion silhouette for depot, village, circus_tent, knight_camp, etc.
        const w = 68 * s, h = 58 * s;
        ctx.fillStyle = sc.type === 'circus_tent' || sc.type === 'knight_camp' ? '#DC2626' : '#FFFDF8';
        ctx.fillRect(bx - w * 0.5, by - h * 0.6, w, h * 0.6);
        ctx.fillStyle = sc.type === 'depot' ? '#D84B55' : '#6E8CA0';
        ctx.beginPath(); ctx.moveTo(bx - w * 0.58, by - h * 0.6); ctx.lineTo(bx, by - h * 1.05); ctx.lineTo(bx + w * 0.58, by - h * 0.6); ctx.closePath(); ctx.fill();
        break;
      }
    }
    ctx.restore();
  }

  _draw3DFerrisWheel(ctx, p, mult = 1) {
    const s = p.scale * mult;
    const r = 82 * s;
    const cy = p.y - 110 * s;
    if (r < 8) return;
    ctx.save();
    ctx.strokeStyle = '#334155'; ctx.lineWidth = Math.max(2, 5 * s);
    ctx.beginPath(); ctx.moveTo(p.x - r * 0.55, p.y); ctx.lineTo(p.x, cy); ctx.lineTo(p.x + r * 0.55, p.y); ctx.stroke();
    ctx.save(); ctx.translate(p.x, cy); ctx.rotate(this._clock * 0.35);
    ctx.strokeStyle = '#FFFDF8'; ctx.lineWidth = Math.max(2, 4 * s);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); ctx.stroke();
      ctx.fillStyle = ['#D84B55', '#F2B705', '#2FB36D', '#2D8CE0'][i % 4];
      ctx.beginPath(); ctx.arc(Math.cos(a) * r, Math.sin(a) * r, Math.max(2.5, 8 * s), 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.restore();
  }

  _drawTunnelInteriorOverlay(ctx, W, H, horizonY, tileType, isBastion = false, darkness = 1) {
    const isCave = tileType === 'pirate_cave';
    const isMine = tileType === 'quarry_tunnel';
    const boreW = W * 0.44;
    const boreH = H * 0.56;
    const boreCy = horizonY + H * 0.06;

    // Solid enclosing dark tunnel walls & vaulted ceiling framing the track bore
    ctx.save();
    ctx.fillStyle = `rgba(4, 6, 12, ${(0.96 * darkness).toFixed(3)})`;
    ctx.beginPath();
    ctx.rect(-30, -30, W + 60, H + 60);
    ctx.ellipse(W * 0.5, boreCy, boreW, boreH, 0, 0, Math.PI * 2, true);
    ctx.fill('evenodd');
    ctx.restore();

    const ribColor = isBastion ? '#64748B' : isCave ? '#243040' : isMine ? '#4A2E19' : '#475569';
    for (let i = 0; i < 4; i++) {
      const t = ((i * 0.25 + this._clock * 0.35) % 1);
      const scale = 0.35 + t * 0.9;
      ctx.save();
      ctx.strokeStyle = ribColor;
      ctx.lineWidth = (isMine || isBastion ? 12 : 8) + t * 18;
      ctx.globalAlpha = (0.34 + t * 0.54) * darkness;
      ctx.beginPath();
      ctx.ellipse(W * 0.5, horizonY + 45 * t, W * 0.48 * scale, H * 0.62 * scale, 0, Math.PI, 0);
      ctx.stroke();
      if (isCave || isMine || isBastion) {
        const lx = W * 0.5 - W * 0.32 * scale;
        const rx = W * 0.5 + W * 0.32 * scale;
        const ly = horizonY - H * 0.08 * scale;
        ctx.fillStyle = isMine ? (i % 2 === 0 ? '#34D399' : '#F59E0B') : '#EA580C';
        ctx.globalAlpha = 0.62 * darkness;
        ctx.beginPath(); ctx.arc(lx, ly, 3.5 + t * 6, 0, Math.PI * 2); ctx.arc(rx, ly, 3.5 + t * 6, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawTrackSegment3D(ctx, clipPolyNear, clipSegmentNear, project, toCam, seg, state, camX = 0, camY = 0) {
    const { s0, s1, n0x, n0y, n1x, n1y, w0L, w0R, w1L, w1R, hasSupport } = seg;
    const halfW = 19.5;
    const drop0 = Math.min(5.2, Math.max(1.2, s0.z * 0.55 + 1.2));
    const drop1 = Math.min(5.2, Math.max(1.2, s1.z * 0.55 + 1.2));
    const skirtBot0 = s0.z >= 0 ? Math.max(0, s0.z - drop0) : s0.z - drop0;
    const skirtBot1 = s1.z >= 0 ? Math.max(0, s1.z - drop1) : s1.z - drop1;

    const tType = s0.tile.type;
    const theme = state.track?.theme || '';
    const maxZ = Math.max(s0.z, s1.z);
    const isBridgeSpan =
      tType === 'bridge' ||
      tType === 'steel_bridge' ||
      tType === 'stone_viaduct' ||
      tType === 'pirate_bridge' ||
      tType === 'castle_bridge';

    const fillWall = (p0, p1, top0, top1, color) => {
      const poly = clipPolyNear([
        { x: p0.x, y: p0.y, z: top0 },
        { x: p1.x, y: p1.y, z: top1 },
        { x: p1.x, y: p1.y, z: 0 },
        { x: p0.x, y: p0.y, z: 0 },
      ]);
      if (!poly) return;
      ctx.fillStyle = color;
      ctx.beginPath();
      poly.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
    };

    const drawSkirt = (p0, p1, bot0, bot1, color) => {
      const poly = clipPolyNear([
        p0,
        p1,
        { x: p1.x, y: p1.y, z: bot1 },
        { x: p0.x, y: p0.y, z: bot0 },
      ]);
      if (!poly) return;
      ctx.fillStyle = color;
      ctx.beginPath();
      poly.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
    };

    // Camera-depth-ordered walls & skirts (farther side first, nearer side second) for clean sideways occlusion
    const dL = toCam(w0L.x, w0L.y, w0L.z).z + toCam(w1L.x, w1L.y, w1L.z).z;
    const dR = toCam(w0R.x, w0R.y, w0R.z).z + toCam(w1R.x, w1R.y, w1R.z).z;
    const sideOrder = dL >= dR ? ['L', 'R'] : ['R', 'L'];
    const zNearTrack = seg.isTunnel ? 2.0 : Z_NEAR;

    const drawDeckAndRails = () => {
      // Soft floor contact shadow (ground-level tracks) or cast shadow on z = 0 (elevated viaducts/bridges)
      if (!seg.isTunnel && (s0.z >= 0 || s1.z >= 0)) {
        const padW = maxZ <= TRACK_THICK + 3.5 ? halfW + 5.5 : halfW + 2.0;
        const shPoly = clipPolyNear([
          { x: s0.x + n0x * padW, y: s0.y + n0y * padW, z: 0 },
          { x: s1.x + n1x * padW, y: s1.y + n1y * padW, z: 0 },
          { x: s1.x - n1x * padW, y: s1.y - n1y * padW, z: 0 },
          { x: s0.x - n0x * padW, y: s0.y - n0y * padW, z: 0 },
        ]);
        if (shPoly) {
          ctx.fillStyle = maxZ <= TRACK_THICK + 3.5 ? 'rgba(12, 22, 18, 0.24)' : 'rgba(10, 20, 32, 0.18)';
          ctx.beginPath();
          shPoly.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.closePath();
          ctx.fill();
        }
      }

      const wallCols = theme === 'knight_castle'
        ? { L: '#94A3B8', R: '#64748B' }
        : theme === 'alpine_hills'
        ? { L: '#64748B', R: '#475569' }
        : theme === 'pirate_island'
        ? { L: '#8B7355', R: '#6E5A43' }
        : { L: '#7C512A', R: '#633F20' };
      const skirtCols = tType === 'steel_bridge'
        ? { L: '#475569', R: '#334155' }
        : { L: '#9D6C3E', R: '#7C512A' };

      // Continuous embankments (smoothly overlapping pier thresholds — no sudden step at z = 8!)
      const drawEmbankment = !seg.isTunnel && !isBridgeSpan && (
        (theme === 'knight_castle' && maxZ > 0.25) ||
        (theme === 'pirate_island' && maxZ > 0.25 && maxZ <= 14) ||
        (theme !== 'knight_castle' && theme !== 'pirate_island' && maxZ > 0.25 && maxZ <= 16)
      );

      if (drawEmbankment) {
        for (const side of sideOrder) {
          const p0 = side === 'L' ? w0L : w0R;
          const p1 = side === 'L' ? w1L : w1R;
          fillWall(p0, p1, Math.max(0, skirtBot0), Math.max(0, skirtBot1), wallCols[side]);
        }
      }

      // World-anchored piers, bamboo stilts & sandstone buttresses (never tied to moving sampleIdx % 3!)
      if (!seg.isTunnel && hasSupport && s0.z > 0) {
        const supportTopZ = Math.max(0, skirtBot0);
        if (isBridgeSpan && s0.z > 3.5) {
          if (theme === 'pirate_island' || tType === 'pirate_bridge') {
            const pLT = project(s0.x + n0x * halfW * 0.85, s0.y + n0y * halfW * 0.85, supportTopZ);
            const pLB = project(s0.x + n0x * halfW * 0.85, s0.y + n0y * halfW * 0.85, 0);
            const pRT = project(s0.x - n0x * halfW * 0.85, s0.y - n0y * halfW * 0.85, supportTopZ);
            const pRB = project(s0.x - n0x * halfW * 0.85, s0.y - n0y * halfW * 0.85, 0);
            if (pLT && pLB && pRT && pRB) {
              const sc = Math.max(0.2, (pLT.scale + pRT.scale) * 0.5);
              ctx.strokeStyle = '#A39B43';
              ctx.lineWidth = Math.max(1.5, 5.4 * sc);
              ctx.beginPath(); ctx.moveTo(pLT.x, pLT.y); ctx.lineTo(pLB.x, pLB.y); ctx.moveTo(pRT.x, pRT.y); ctx.lineTo(pRB.x, pRB.y); ctx.stroke();
              ctx.strokeStyle = '#C8B968';
              ctx.lineWidth = Math.max(1.0, 2.6 * sc);
              ctx.beginPath(); ctx.moveTo(pLT.x, pLT.y); ctx.lineTo(pRB.x, pRB.y); ctx.moveTo(pRT.x, pRT.y); ctx.lineTo(pLB.x, pLB.y);
              const midY = (pLT.y + pLB.y) * 0.5;
              ctx.moveTo((pLT.x + pLB.x) * 0.5, midY); ctx.lineTo((pRT.x + pRB.x) * 0.5, midY);
              ctx.stroke();
            }
          } else {
            const pTop = project(s0.x, s0.y, supportTopZ);
            const pBot = project(s0.x, s0.y, 0);
            if (pTop && pBot) {
              ctx.strokeStyle = (theme === 'alpine_hills' || tType === 'stone_viaduct' || tType === 'castle_bridge') ? '#94A3B8' : tType === 'steel_bridge' ? '#475569' : '#6B3F25';
              ctx.lineWidth = Math.max(1.8, 10.5 * pTop.scale);
              ctx.beginPath(); ctx.moveTo(pTop.x, pTop.y); ctx.lineTo(pBot.x, pBot.y); ctx.stroke();
              ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
              ctx.beginPath(); ctx.ellipse(pBot.x, pBot.y, Math.max(2.5, 9.5 * pBot.scale), Math.max(1.2, 3.0 * pBot.scale), 0, 0, Math.PI * 2); ctx.fill();
            }
          }
        } else if (!isBridgeSpan && theme === 'knight_castle' && s0.z > 10) {
          for (const side of [-1, 1]) {
            const bx = s0.x + n0x * (halfW + 1.8) * side;
            const by = s0.y + n0y * (halfW + 1.8) * side;
            const pTop = project(bx, by, supportTopZ);
            const pBot = project(bx, by, 0);
            if (pTop && pBot) {
              ctx.strokeStyle = side === -1 ? '#475569' : '#CBD5E1';
              ctx.lineWidth = Math.max(1.5, 6.2 * pTop.scale);
              ctx.beginPath(); ctx.moveTo(pTop.x, pTop.y); ctx.lineTo(pBot.x, pBot.y); ctx.stroke();
            }
          }
        } else if (!isBridgeSpan && theme === 'pirate_island' && s0.z > 4.5) {
          const pLT = project(s0.x + n0x * halfW * 0.85, s0.y + n0y * halfW * 0.85, supportTopZ);
          const pLB = project(s0.x + n0x * halfW * 0.85, s0.y + n0y * halfW * 0.85, 0);
          const pRT = project(s0.x - n0x * halfW * 0.85, s0.y - n0y * halfW * 0.85, supportTopZ);
          const pRB = project(s0.x - n0x * halfW * 0.85, s0.y - n0y * halfW * 0.85, 0);
          if (pLT && pLB && pRT && pRB) {
            const sc = Math.max(0.2, (pLT.scale + pRT.scale) * 0.5);
            ctx.strokeStyle = '#A39B43';
            ctx.lineWidth = Math.max(1.5, 5.4 * sc);
            ctx.beginPath(); ctx.moveTo(pLT.x, pLT.y); ctx.lineTo(pLB.x, pLB.y); ctx.moveTo(pRT.x, pRT.y); ctx.lineTo(pRB.x, pRB.y); ctx.stroke();
            ctx.strokeStyle = '#C8B968';
            ctx.lineWidth = Math.max(1.0, 2.6 * sc);
            ctx.beginPath(); ctx.moveTo(pLT.x, pLT.y); ctx.lineTo(pRB.x, pRB.y); ctx.moveTo(pRT.x, pRT.y); ctx.lineTo(pLB.x, pLB.y);
            const midY = (pLT.y + pLB.y) * 0.5;
            ctx.moveTo((pLT.x + pLB.x) * 0.5, midY); ctx.lineTo((pRT.x + pRB.x) * 0.5, midY);
            ctx.stroke();
          }
        } else if (!isBridgeSpan && (theme === 'alpine_hills' || tType === 'elevated') && s0.z > 7) {
          const pTop = project(s0.x, s0.y, supportTopZ);
          const pBot = project(s0.x, s0.y, 0);
          if (pTop && pBot) {
            ctx.strokeStyle = theme === 'alpine_hills' ? '#94A3B8' : '#6B3F25';
            ctx.lineWidth = Math.max(1.8, 10.5 * pTop.scale);
            ctx.beginPath(); ctx.moveTo(pTop.x, pTop.y); ctx.lineTo(pBot.x, pBot.y); ctx.stroke();
            ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
            ctx.beginPath(); ctx.ellipse(pBot.x, pBot.y, Math.max(2.5, 9.5 * pBot.scale), Math.max(1.2, 3.0 * pBot.scale), 0, 0, Math.PI * 2); ctx.fill();
          }
        }
      }

      if (!seg.isTunnel) {
        for (const side of sideOrder) {
          const p0 = side === 'L' ? w0L : w0R;
          const p1 = side === 'L' ? w1L : w1R;
          drawSkirt(p0, p1, skirtBot0, skirtBot1, skirtCols[side]);
        }
      }

      const topPoly = clipPolyNear([w0L, w1L, w1R, w0R], zNearTrack);
      if (!topPoly) return;
      const isCharger = tType === 'charger';
      let deckCol = tType === 'bridge' && state.bridgeOpen ? '#F59E0B' : isCharger ? '#DFB87E' : '#ECCB93';
      if (seg.isTunnel && seg.interiorAO > 0.01) {
        const ao = seg.interiorAO;
        const rC = Math.round(236 + (122 - 236) * ao);
        const gC = Math.round(203 + (102 - 203) * ao);
        const bC = Math.round(147 + (75 - 147) * ao);
        deckCol = `rgb(${rC},${gC},${bC})`;
      }
      ctx.fillStyle = deckCol;
      ctx.beginPath();
      topPoly.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();

      // Crisp wooden edge bevels along track borders
      for (const side of [-1, 1]) {
        const bev = clipSegmentNear(
          { x: s0.x + n0x * halfW * side, y: s0.y + n0y * halfW * side, z: s0.z + 0.08 },
          { x: s1.x + n1x * halfW * side, y: s1.y + n1y * halfW * side, z: s1.z + 0.08 },
          zNearTrack
        );
        if (bev) {
          ctx.strokeStyle = '#7A4F28';
          ctx.lineWidth = Math.max(1.0, 2.0 * ((bev[0].scale + bev[1].scale) * 0.5));
          ctx.beginPath(); ctx.moveTo(bev[0].x, bev[0].y); ctx.lineTo(bev[1].x, bev[1].y); ctx.stroke();
        }
      }

      // Two crisp wooden sleeper cross-ties per segment (at u = 0.0 and u = 0.5)
      for (const f of [0.0, 0.5]) {
        const sx = s0.x + (s1.x - s0.x) * f;
        const sy = s0.y + (s1.y - s0.y) * f;
        const sz = s0.z + (s1.z - s0.z) * f;
        const nxT = n0x + (n1x - n0x) * f;
        const nyT = n0y + (n1y - n0y) * f;
        const tie = clipSegmentNear(
          { x: sx + nxT * 16.5, y: sy + nyT * 16.5, z: sz + 0.06 },
          { x: sx - nxT * 16.5, y: sy - nyT * 16.5, z: sz + 0.06 },
          zNearTrack
        );
        if (tie) {
          ctx.strokeStyle = seg.isTunnel ? 'rgba(62, 42, 24, 0.45)' : 'rgba(130, 88, 48, 0.36)';
          ctx.lineWidth = Math.max(1, 2.4 * ((tie[0].scale + tie[1].scale) * 0.5));
          ctx.beginPath(); ctx.moveTo(tie[0].x, tie[0].y); ctx.lineTo(tie[1].x, tie[1].y); ctx.stroke();
        }
      }

      // Recessed rail grooves + subtle specular railhead glint
      for (const gOff of [-8.5, 8.5]) {
        const groove = clipSegmentNear(
          { x: s0.x + n0x * gOff, y: s0.y + n0y * gOff, z: s0.z + 0.12 },
          { x: s1.x + n1x * gOff, y: s1.y + n1y * gOff, z: s1.z + 0.12 },
          zNearTrack
        );
        if (groove) {
          const scMid = (groove[0].scale + groove[1].scale) * 0.5;
          ctx.strokeStyle = '#4A2C14';
          ctx.lineWidth = Math.max(1.8, 4.4 * scMid);
          ctx.beginPath(); ctx.moveTo(groove[0].x, groove[0].y); ctx.lineTo(groove[1].x, groove[1].y); ctx.stroke();
        }
        const glint = clipSegmentNear(
          { x: s0.x + n0x * gOff, y: s0.y + n0y * gOff, z: s0.z + 0.35 },
          { x: s1.x + n1x * gOff, y: s1.y + n1y * gOff, z: s1.z + 0.35 },
          zNearTrack
        );
        if (glint) {
          const scMid = (glint[0].scale + glint[1].scale) * 0.5;
          ctx.strokeStyle = seg.isTunnel ? 'rgba(220, 230, 240, 0.38)' : 'rgba(220, 230, 240, 0.62)';
          ctx.lineWidth = Math.max(0.7, 1.2 * scMid);
          ctx.beginPath(); ctx.moveTo(glint[0].x, glint[0].y); ctx.lineTo(glint[1].x, glint[1].y); ctx.stroke();
        }
      }

      if (isCharger) {
        for (const cOff of [-3.6, 3.6]) {
          const cSeg = clipSegmentNear(
            { x: s0.x + n0x * cOff, y: s0.y + n0y * cOff, z: s0.z + 0.25 },
            { x: s1.x + n1x * cOff, y: s1.y + n1y * cOff, z: s1.z + 0.25 },
            zNearTrack
          );
          if (cSeg) {
            ctx.strokeStyle = '#D97706';
            ctx.lineWidth = Math.max(1.4, 2.8 * ((cSeg[0].scale + cSeg[1].scale) * 0.5));
            ctx.beginPath(); ctx.moveTo(cSeg[0].x, cSeg[0].y); ctx.lineTo(cSeg[1].x, cSeg[1].y); ctx.stroke();
          }
        }
      }
    };

    // Real 3D Enclosed Tunnel Tube & Solid Mountain Portal Facades
    if (seg.isTunnel) {
      this._drawTunnelSegment3D(ctx, clipPolyNear, clipSegmentNear, project, toCam, seg, camX, camY, drawDeckAndRails);
      return;
    }

    // Open-top Deep Rocky Canyon Trench Walls for ferris_mine descent & exit gorge (below surface, no roof!)
    const isMineTrench = theme === 'ferris_mine' && Math.min(s0.z, s1.z) < -0.5;
    if (isMineTrench) {
      const trenchHalfW = 32;
      const trenchTopZ = 5;
      const fillTrenchQuad = (pts, col) => {
        const poly = clipPolyNear(pts, 2.0);
        if (!poly) return;
        ctx.save();
        ctx.fillStyle = col;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.0;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        poly.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      };
      const tSides = dL >= dR ? [1, -1] : [-1, 1];
      const drawTrenchWall = (side) => {
        fillTrenchQuad([
          { x: s0.x + n0x * trenchHalfW * side, y: s0.y + n0y * trenchHalfW * side, z: s0.z - 4 },
          { x: s1.x + n1x * trenchHalfW * side, y: s1.y + n1y * trenchHalfW * side, z: s1.z - 4 },
          { x: s1.x + n1x * trenchHalfW * side, y: s1.y + n1y * trenchHalfW * side, z: trenchTopZ },
          { x: s0.x + n0x * trenchHalfW * side, y: s0.y + n0y * trenchHalfW * side, z: trenchTopZ },
        ], side === 1 ? '#3D3439' : '#2E272B');
        const rim = clipSegmentNear(
          { x: s0.x + n0x * trenchHalfW * side, y: s0.y + n0y * trenchHalfW * side, z: trenchTopZ },
          { x: s1.x + n1x * trenchHalfW * side, y: s1.y + n1y * trenchHalfW * side, z: trenchTopZ },
          2.0
        );
        if (rim) {
          ctx.strokeStyle = '#62524A';
          ctx.lineWidth = Math.max(1.2, 2.8 * ((rim[0].scale + rim[1].scale) * 0.5));
          ctx.beginPath(); ctx.moveTo(rim[0].x, rim[0].y); ctx.lineTo(rim[1].x, rim[1].y); ctx.stroke();
        }
      };
      drawTrenchWall(tSides[0]);
      fillTrenchQuad([
        { x: s0.x + n0x * trenchHalfW, y: s0.y + n0y * trenchHalfW, z: s0.z - 2.5 },
        { x: s1.x + n1x * trenchHalfW, y: s1.y + n1y * trenchHalfW, z: s1.z - 2.5 },
        { x: s1.x - n1x * trenchHalfW, y: s1.y - n1y * trenchHalfW, z: s1.z - 2.5 },
        { x: s0.x - n0x * trenchHalfW, y: s0.y - n0y * trenchHalfW, z: s0.z - 2.5 },
      ], '#231D22');
      drawDeckAndRails();
      drawTrenchWall(tSides[1]);
    } else {
      drawDeckAndRails();
    }

    // Grounded, Non-Floating Railings & Solid Masonry Parapets (depth-ordered far side -> near side!)
    const isDedicatedRail =
      tType === 'pirate_bridge' ||
      tType === 'castle_bridge' ||
      tType === 'castle_wall_track' ||
      tType === 'alpine_pass' ||
      tType === 'steel_bridge' ||
      tType === 'stone_viaduct';
    const isElevPirateRail = theme === 'pirate_island' && !isDedicatedRail;
    const isElevKnightRail = theme === 'knight_castle' && tType !== 'castle_bridge' && !isDedicatedRail;

    if (isDedicatedRail || isElevPirateRail || isElevKnightRail) {
      const baseH = isElevKnightRail
        ? 16
        : tType === 'castle_wall_track'
        ? 15
        : tType === 'steel_bridge'
        ? 24
        : tType === 'stone_viaduct'
        ? 10.5
        : 9.5;
      const railH0 = isDedicatedRail ? baseH : baseH * Math.max(0, Math.min(1, (s0.z - 2) / 12));
      const railH1 = isDedicatedRail ? baseH : baseH * Math.max(0, Math.min(1, (s1.z - 2) / 12));
      if (Math.max(railH0, railH1) > 0.6) {
        const railSides = dL >= dR ? [1, -1] : [-1, 1];
        const isSolidParapet = tType === 'castle_wall_track' || tType === 'stone_viaduct' || isElevKnightRail;
        const isCastleWall = tType === 'castle_wall_track' || isElevKnightRail;
        const isSteelTruss = tType === 'steel_bridge';

        const midX = (s0.x + s1.x) * 0.5;
        const midY = (s0.y + s1.y) * 0.5;
        const midNx = (n0x + n1x) * 0.5;
        const midNy = (n0y + n1y) * 0.5;
        const nLen = Math.hypot(midNx, midNy) || 1;
        const camLat = (camX - midX) * (midNx / nLen) + (camY - midY) * (midNy / nLen);

        const fillStoneQuad = (pts, fillCol, strokeCol = null) => {
          const poly = clipPolyNear(pts);
          if (!poly) return;
          ctx.fillStyle = fillCol;
          ctx.beginPath();
          poly.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.closePath();
          ctx.fill();
          if (strokeCol) {
            ctx.strokeStyle = strokeCol;
            ctx.lineWidth = 0.9;
            ctx.stroke();
          }
        };

        for (const side of railSides) {
          const p0x = s0.x + n0x * (halfW - 0.5) * side;
          const p0y = s0.y + n0y * (halfW - 0.5) * side;
          const p1x = s1.x + n1x * (halfW - 0.5) * side;
          const p1y = s1.y + n1y * (halfW - 0.5) * side;

          if (isSolidParapet) {
            const wallThick = isCastleWall ? 5.6 : 4.2;
            const latIn = halfW - 1.0;
            const latOut = latIn + wallThick;
            const viewFromOutside = camLat * side > latOut;

            const in0x = s0.x + n0x * latIn * side, in0y = s0.y + n0y * latIn * side;
            const in1x = s1.x + n1x * latIn * side, in1y = s1.y + n1y * latIn * side;
            const out0x = s0.x + n0x * latOut * side, out0y = s0.y + n0y * latOut * side;
            const out1x = s1.x + n1x * latOut * side, out1y = s1.y + n1y * latOut * side;
            const outBot0 = Math.max(0, s0.z - 2.0);
            const outBot1 = Math.max(0, s1.z - 2.0);

            const innerCol = side === 1 ? '#94A3B8' : '#7C8A9B';
            const outerCol = side === 1 ? '#6E7D90' : '#58677A';
            const drawInnerFace = () => {
              fillStoneQuad([
                { x: in0x, y: in0y, z: s0.z },
                { x: in1x, y: in1y, z: s1.z },
                { x: in1x, y: in1y, z: s1.z + railH1 },
                { x: in0x, y: in0y, z: s0.z + railH0 },
              ], innerCol, innerCol);
            };
            const drawOuterFace = () => {
              fillStoneQuad([
                { x: out0x, y: out0y, z: outBot0 },
                { x: out1x, y: out1y, z: outBot1 },
                { x: out1x, y: out1y, z: s1.z + railH1 },
                { x: out0x, y: out0y, z: s0.z + railH0 },
              ], outerCol, outerCol);
            };
            const drawTopCoping = () => {
              fillStoneQuad([
                { x: in0x, y: in0y, z: s0.z + railH0 },
                { x: in1x, y: in1y, z: s1.z + railH1 },
                { x: out1x, y: out1y, z: s1.z + railH1 },
                { x: out0x, y: out0y, z: s0.z + railH0 },
              ], '#CBD5E1', '#64748B');
            };

            if (!viewFromOutside) {
              drawOuterFace();
              drawInnerFace();
              drawTopCoping();
            } else {
              drawInnerFace();
              drawOuterFace();
              drawTopCoping();
            }

            // Ashlar stone seams on the camera-facing vertical wall face
            const f0x = viewFromOutside ? out0x : in0x;
            const f0y = viewFromOutside ? out0y : in0y;
            const f1x = viewFromOutside ? out1x : in1x;
            const f1y = viewFromOutside ? out1y : in1y;
            const baseSeam = clipSegmentNear(
              { x: f0x, y: f0y, z: s0.z + 0.2 },
              { x: f1x, y: f1y, z: s1.z + 0.2 }
            );
            if (baseSeam) {
              ctx.strokeStyle = '#334155';
              ctx.lineWidth = Math.max(1.0, 2.0 * ((baseSeam[0].scale + baseSeam[1].scale) * 0.5));
              ctx.beginPath(); ctx.moveTo(baseSeam[0].x, baseSeam[0].y); ctx.lineTo(baseSeam[1].x, baseSeam[1].y); ctx.stroke();
            }
            const midCourse = clipSegmentNear(
              { x: f0x, y: f0y, z: s0.z + railH0 * 0.52 },
              { x: f1x, y: f1y, z: s1.z + railH1 * 0.52 }
            );
            if (midCourse) {
              ctx.strokeStyle = 'rgba(51, 65, 85, 0.58)';
              ctx.lineWidth = Math.max(0.8, 1.3 * ((midCourse[0].scale + midCourse[1].scale) * 0.5));
              ctx.beginPath(); ctx.moveTo(midCourse[0].x, midCourse[0].y); ctx.lineTo(midCourse[1].x, midCourse[1].y); ctx.stroke();
            }
            const joint = clipSegmentNear(
              { x: f0x, y: f0y, z: s0.z },
              { x: f0x, y: f0y, z: s0.z + railH0 }
            );
            if (joint) {
              ctx.strokeStyle = '#475569';
              ctx.lineWidth = Math.max(0.8, 1.5 * ((joint[0].scale + joint[1].scale) * 0.5));
              ctx.beginPath(); ctx.moveTo(joint[0].x, joint[0].y); ctx.lineTo(joint[1].x, joint[1].y); ctx.stroke();
            }

            // Full 3D chunky stone merlon block on alternating castle wall segments
            if (isCastleWall && railH0 >= 9 && seg.stepIdx % 2 === 0) {
              const fA = 0.14, fB = 0.86;
              const lerp = (a, b, f) => a + (b - a) * f;
              const mIn0x = lerp(in0x, in1x, fA), mIn0y = lerp(in0y, in1y, fA);
              const mIn1x = lerp(in0x, in1x, fB), mIn1y = lerp(in0y, in1y, fB);
              const mOut0x = lerp(out0x, out1x, fA), mOut0y = lerp(out0y, out1y, fA);
              const mOut1x = lerp(out0x, out1x, fB), mOut1y = lerp(out0y, out1y, fB);
              const zb0 = lerp(s0.z + railH0, s1.z + railH1, fA);
              const zb1 = lerp(s0.z + railH0, s1.z + railH1, fB);
              const zt0 = zb0 + 5.4;
              const zt1 = zb1 + 5.4;

              const drawCapA = () => fillStoneQuad([
                { x: mIn0x, y: mIn0y, z: zb0 }, { x: mOut0x, y: mOut0y, z: zb0 },
                { x: mOut0x, y: mOut0y, z: zt0 }, { x: mIn0x, y: mIn0y, z: zt0 },
              ], '#7C8A9B', '#475569');
              const drawCapB = () => fillStoneQuad([
                { x: mIn1x, y: mIn1y, z: zb1 }, { x: mOut1x, y: mOut1y, z: zb1 },
                { x: mOut1x, y: mOut1y, z: zt1 }, { x: mIn1x, y: mIn1y, z: zt1 },
              ], '#7C8A9B', '#475569');
              const dA = toCam((mIn0x + mOut0x) * 0.5, (mIn0y + mOut0y) * 0.5, (zb0 + zt0) * 0.5).z;
              const dB = toCam((mIn1x + mOut1x) * 0.5, (mIn1y + mOut1y) * 0.5, (zb1 + zt1) * 0.5).z;

              if (dA >= dB) drawCapA(); else drawCapB();
              if (!viewFromOutside) {
                fillStoneQuad([
                  { x: mOut0x, y: mOut0y, z: zb0 }, { x: mOut1x, y: mOut1y, z: zb1 },
                  { x: mOut1x, y: mOut1y, z: zt1 }, { x: mOut0x, y: mOut0y, z: zt0 },
                ], '#64748B', '#475569');
                fillStoneQuad([
                  { x: mIn0x, y: mIn0y, z: zb0 }, { x: mIn1x, y: mIn1y, z: zb1 },
                  { x: mIn1x, y: mIn1y, z: zt1 }, { x: mIn0x, y: mIn0y, z: zt0 },
                ], '#94A3B8', '#475569');
              } else {
                fillStoneQuad([
                  { x: mIn0x, y: mIn0y, z: zb0 }, { x: mIn1x, y: mIn1y, z: zb1 },
                  { x: mIn1x, y: mIn1y, z: zt1 }, { x: mIn0x, y: mIn0y, z: zt0 },
                ], '#94A3B8', '#475569');
                fillStoneQuad([
                  { x: mOut0x, y: mOut0y, z: zb0 }, { x: mOut1x, y: mOut1y, z: zb1 },
                  { x: mOut1x, y: mOut1y, z: zt1 }, { x: mOut0x, y: mOut0y, z: zt0 },
                ], '#64748B', '#475569');
              }
              if (dA >= dB) drawCapB(); else drawCapA();
              // Sunlit horizontal stone top cap
              fillStoneQuad([
                { x: mIn0x, y: mIn0y, z: zt0 }, { x: mIn1x, y: mIn1y, z: zt1 },
                { x: mOut1x, y: mOut1y, z: zt1 }, { x: mOut0x, y: mOut0y, z: zt0 },
              ], '#E2E8F0', '#64748B');
            }
          } else if (isSteelTruss) {
            // Solid steel bottom girder chord
            const botChord = clipPolyNear([
              { x: p0x, y: p0y, z: s0.z },
              { x: p1x, y: p1y, z: s1.z },
              { x: p1x, y: p1y, z: s1.z + 2.8 },
              { x: p0x, y: p0y, z: s0.z + 2.8 },
            ]);
            if (botChord) {
              ctx.fillStyle = '#334155';
              ctx.beginPath();
              botChord.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
              ctx.closePath();
              ctx.fill();
            }
            // Vertical steel post at s0
            const post = clipSegmentNear(
              { x: p0x, y: p0y, z: s0.z },
              { x: p0x, y: p0y, z: s0.z + railH0 }
            );
            if (post) {
              ctx.strokeStyle = '#334155';
              ctx.lineWidth = Math.max(1.5, 3.6 * ((post[0].scale + post[1].scale) * 0.5));
              ctx.beginPath(); ctx.moveTo(post[0].x, post[0].y); ctx.lineTo(post[1].x, post[1].y); ctx.stroke();
            }
            // Diagonal steel truss brace
            const diag = clipSegmentNear(
              { x: p0x, y: p0y, z: s0.z + 1 },
              { x: p1x, y: p1y, z: s1.z + railH1 }
            );
            if (diag) {
              ctx.strokeStyle = '#64748B';
              ctx.lineWidth = Math.max(1.2, 2.5 * ((diag[0].scale + diag[1].scale) * 0.5));
              ctx.beginPath(); ctx.moveTo(diag[0].x, diag[0].y); ctx.lineTo(diag[1].x, diag[1].y); ctx.stroke();
            }
            // Top chord
            const topChord = clipSegmentNear(
              { x: p0x, y: p0y, z: s0.z + railH0 },
              { x: p1x, y: p1y, z: s1.z + railH1 }
            );
            if (topChord) {
              ctx.strokeStyle = '#475569';
              ctx.lineWidth = Math.max(1.6, 3.6 * ((topChord[0].scale + topChord[1].scale) * 0.5));
              ctx.beginPath(); ctx.moveTo(topChord[0].x, topChord[0].y); ctx.lineTo(topChord[1].x, topChord[1].y); ctx.stroke();
            }
          } else {
            // Open timber / bamboo / drawbridge railing anchored solidly with chunky 3D curb beam
            const isPirateRail = isElevPirateRail || tType === 'pirate_bridge';
            const postCol = isPirateRail ? '#8A8334' : tType === 'castle_bridge' ? '#5C3A21' : '#6B4423';
            const railCol = isPirateRail ? '#C8B968' : tType === 'castle_bridge' ? '#8C5A3C' : '#A06D3E';
            const curbThick = 2.6;
            const cIn0x = s0.x + n0x * (halfW - 1.2) * side, cIn0y = s0.y + n0y * (halfW - 1.2) * side;
            const cIn1x = s1.x + n1x * (halfW - 1.2) * side, cIn1y = s1.y + n1y * (halfW - 1.2) * side;
            const cOut0x = s0.x + n0x * (halfW - 1.2 + curbThick) * side, cOut0y = s0.y + n0y * (halfW - 1.2 + curbThick) * side;
            const cOut1x = s1.x + n1x * (halfW - 1.2 + curbThick) * side, cOut1y = s1.y + n1y * (halfW - 1.2 + curbThick) * side;

            // Chunky 3D wooden base curb (inner face + sunlit top curb face)
            fillStoneQuad([
              { x: cIn0x, y: cIn0y, z: s0.z },
              { x: cIn1x, y: cIn1y, z: s1.z },
              { x: cIn1x, y: cIn1y, z: s1.z + 2.2 },
              { x: cIn0x, y: cIn0y, z: s0.z + 2.2 },
            ], postCol, postCol);
            fillStoneQuad([
              { x: cIn0x, y: cIn0y, z: s0.z + 2.2 },
              { x: cIn1x, y: cIn1y, z: s1.z + 2.2 },
              { x: cOut1x, y: cOut1y, z: s1.z + 2.2 },
              { x: cOut0x, y: cOut0y, z: s0.z + 2.2 },
            ], railCol, postCol);

            // Vertical stanchion post physically anchoring rails down into track deck
            const post = clipSegmentNear(
              { x: p0x, y: p0y, z: s0.z },
              { x: p0x, y: p0y, z: s0.z + railH0 }
            );
            if (post) {
              ctx.strokeStyle = postCol;
              ctx.lineWidth = Math.max(1.6, 4.0 * ((post[0].scale + post[1].scale) * 0.5));
              ctx.beginPath(); ctx.moveTo(post[0].x, post[0].y); ctx.lineTo(post[1].x, post[1].y); ctx.stroke();
            }
            // Mid-rail
            const midRail = clipSegmentNear(
              { x: p0x, y: p0y, z: s0.z + railH0 * 0.50 },
              { x: p1x, y: p1y, z: s1.z + railH1 * 0.50 }
            );
            if (midRail) {
              ctx.strokeStyle = postCol;
              ctx.lineWidth = Math.max(1.1, 2.5 * ((midRail[0].scale + midRail[1].scale) * 0.5));
              ctx.beginPath(); ctx.moveTo(midRail[0].x, midRail[0].y); ctx.lineTo(midRail[1].x, midRail[1].y); ctx.stroke();
            }
            // Top handrail
            const topRail = clipSegmentNear(
              { x: p0x, y: p0y, z: s0.z + railH0 },
              { x: p1x, y: p1y, z: s1.z + railH1 }
            );
            if (topRail) {
              ctx.strokeStyle = railCol;
              ctx.lineWidth = Math.max(1.5, 3.4 * ((topRail[0].scale + topRail[1].scale) * 0.5));
              ctx.beginPath(); ctx.moveTo(topRail[0].x, topRail[0].y); ctx.lineTo(topRail[1].x, topRail[1].y); ctx.stroke();
            }
          }
        }
        if (isSteelTruss && seg.stepIdx % 2 === 0) {
          const topBeam = clipSegmentNear(
            { x: s0.x + n0x * (halfW - 0.5), y: s0.y + n0y * (halfW - 0.5), z: s0.z + railH0 },
            { x: s0.x - n0x * (halfW - 0.5), y: s0.y - n0y * (halfW - 0.5), z: s0.z + railH0 }
          );
          if (topBeam) {
            ctx.strokeStyle = '#334155';
            ctx.lineWidth = Math.max(1.8, 3.8 * ((topBeam[0].scale + topBeam[1].scale) * 0.5));
            ctx.beginPath(); ctx.moveTo(topBeam[0].x, topBeam[0].y); ctx.lineTo(topBeam[1].x, topBeam[1].y); ctx.stroke();
          }
        }
      }
    }
  }

  _drawTunnelSegment3D(ctx, clipPolyNear, clipSegmentNear, project, toCam, seg, camX, camY, drawTrackFn) {
    const { s0, s1, n0x, n0y, n1x, n1y, stepIdx, tunnelStyle, hasStartPortal, hasEndPortal } = seg;
    const isMine = tunnelStyle === 'mine';
    const isKarst = tunnelStyle === 'karst';
    const boreHalfW = isMine ? 42 : 29;
    const wallH = isMine ? 44 : 42;
    const crownH = isMine ? 74 : 68;
    const shellHalfW = isMine ? 54 : 68;
    const outerH = isMine ? 88 : 122;
    const tNear = 2.0;

    const pal = isMine
      ? {
          extL: '#4A3F3B', extR: '#382F2D', ridge: '#5A4A42',
          inL: '#2B252C', inR: '#201B22', ceil: '#141118', ceilSide: '#1C1720',
          floor: '#191418',
          rib: '#5C3A21', trim: '#6B4423', cap: null,
          lightA: '#F59E0B', lightB: '#FDE047',
        }
      : isKarst
      ? {
          extL: '#94A3B8', extR: '#64748B', ridge: '#475569',
          inL: '#253344', inR: '#1D2836', ceil: '#141D28', ceilSide: '#1C2836',
          floor: null,
          rib: '#334155', trim: '#475569', cap: '#2D8A4E',
          lightA: '#F59E0B', lightB: '#FDE047',
        }
      : {
          extL: '#6E7F94', extR: '#526072', ridge: '#475569',
          inL: '#202B3A', inR: '#18202B', ceil: '#111822', ceilSide: '#1B2533',
          floor: null,
          rib: '#334155', trim: '#475569', cap: '#387D4E',
          lightA: '#F59E0B', lightB: '#FDE047',
        };

    const fillSolidQuad = (pts, col) => {
      const poly = clipPolyNear(pts, tNear);
      if (!poly) return;
      ctx.save();
      ctx.fillStyle = col;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      poly.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    const pt = (s, nx, ny, lat, z) => ({ x: s.x + nx * lat, y: s.y + ny * lat, z });
    const midX = (s0.x + s1.x) * 0.5;
    const midY = (s0.y + s1.y) * 0.5;
    const midZ = (s0.z + s1.z) * 0.5;
    const midNx = (n0x + n1x) * 0.5;
    const midNy = (n0y + n1y) * 0.5;
    const nLen = Math.hypot(midNx, midNy) || 1;
    const camLat = (camX - midX) * (midNx / nLen) + (camY - midY) * (midNy / nLen);
    const isOutsideSide = Math.abs(camLat) >= boreHalfW + 10;

    const dL = toCam(s0.x + n0x * boreHalfW, s0.y + n0y * boreHalfW, s0.z + wallH * 0.5).z +
               toCam(s1.x + n1x * boreHalfW, s1.y + n1y * boreHalfW, s1.z + wallH * 0.5).z;
    const dR = toCam(s0.x - n0x * boreHalfW, s0.y - n0y * boreHalfW, s0.z + wallH * 0.5).z +
               toCam(s1.x - n1x * boreHalfW, s1.y - n1y * boreHalfW, s1.z + wallH * 0.5).z;
    const sideOrder = dL >= dR ? [1, -1] : [-1, 1]; // far side first, near side second

    const drawPortalFace = (endPt, nx, ny) => {
      const zBase = Math.min(0, endPt.z - 6);
      const outerTopZ = isMine ? Math.max(26, endPt.z + crownH + 14) : endPt.z + outerH;
      const wingTop = isMine ? Math.min(outerTopZ - 6, endPt.z + crownH + 2) : endPt.z + outerH * 0.70;
      const haunchX = isMine ? 22 : 15;
      // 1. Left & right solid mountain/rock wings flanking the portal
      fillSolidQuad([
        pt(endPt, nx, ny, -shellHalfW, zBase),
        pt(endPt, nx, ny, -boreHalfW, zBase),
        pt(endPt, nx, ny, -boreHalfW, wingTop),
        pt(endPt, nx, ny, -shellHalfW, wingTop),
      ], pal.extR);
      fillSolidQuad([
        pt(endPt, nx, ny, boreHalfW, zBase),
        pt(endPt, nx, ny, shellHalfW, zBase),
        pt(endPt, nx, ny, shellHalfW, wingTop),
        pt(endPt, nx, ny, boreHalfW, wingTop),
      ], pal.extL);
      // 2. Rugged mountain brow / cliff header above crownH
      fillSolidQuad([
        pt(endPt, nx, ny, -shellHalfW, wingTop),
        pt(endPt, nx, ny, -boreHalfW, endPt.z + crownH),
        pt(endPt, nx, ny, boreHalfW, endPt.z + crownH),
        pt(endPt, nx, ny, shellHalfW, wingTop),
        pt(endPt, nx, ny, 0, outerTopZ),
      ], pal.extL);
      // Green vegetation ridge cap on alpine & karst portals
      if (pal.cap) {
        fillSolidQuad([
          pt(endPt, nx, ny, -shellHalfW, wingTop),
          pt(endPt, nx, ny, 0, outerTopZ),
          pt(endPt, nx, ny, shellHalfW, wingTop),
          pt(endPt, nx, ny, 0, outerTopZ + 10),
        ], pal.cap);
      }
      // 3. Left & right upper arch haunch spandrels rounding the portal opening
      fillSolidQuad([
        pt(endPt, nx, ny, -boreHalfW, endPt.z + wallH),
        pt(endPt, nx, ny, -boreHalfW, endPt.z + crownH),
        pt(endPt, nx, ny, -haunchX, endPt.z + crownH),
      ], isMine ? pal.extR : pal.trim);
      fillSolidQuad([
        pt(endPt, nx, ny, boreHalfW, endPt.z + wallH),
        pt(endPt, nx, ny, boreHalfW, endPt.z + crownH),
        pt(endPt, nx, ny, haunchX, endPt.z + crownH),
      ], isMine ? pal.extL : pal.trim);
      // 4. Bold stone/timber arch trim framing the bore
      const archPts = [
        pt(endPt, nx, ny, -boreHalfW, zBase),
        pt(endPt, nx, ny, -boreHalfW, endPt.z + wallH),
        pt(endPt, nx, ny, -haunchX, endPt.z + crownH),
        pt(endPt, nx, ny, haunchX, endPt.z + crownH),
        pt(endPt, nx, ny, boreHalfW, endPt.z + wallH),
        pt(endPt, nx, ny, boreHalfW, zBase),
      ];
      for (let i = 0; i < archPts.length - 1; i++) {
        const segL = clipSegmentNear(archPts[i], archPts[i + 1], tNear);
        if (segL) {
          ctx.strokeStyle = pal.trim;
          ctx.lineWidth = Math.max(2.5, (isMine ? 8.5 : 7.5) * ((segL[0].scale + segL[1].scale) * 0.5));
          ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(segL[0].x, segL[0].y); ctx.lineTo(segL[1].x, segL[1].y); ctx.stroke();
        }
      }
      // 5. Twin glowing warm amber portal lanterns
      for (const side of [-1, 1]) {
        const lp = project(endPt.x + nx * (boreHalfW + 2) * side, endPt.y + ny * (boreHalfW + 2) * side, endPt.z + 28);
        if (lp) {
          const r = Math.max(2.2, 5.2 * lp.scale);
          ctx.fillStyle = 'rgba(253, 224, 71, 0.35)';
          ctx.beginPath(); ctx.arc(lp.x, lp.y, r * 2.2, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#FDE047';
          ctx.beginPath(); ctx.arc(lp.x, lp.y, r, 0, Math.PI * 2); ctx.fill();
        }
      }
    };

    const drawOuterSlope = (side) => {
      // Never draw boxy above-ground roofs over deep buried subterranean mine segments
      if (isMine && !hasStartPortal && !hasEndPortal) return;
      const zBot0 = Math.min(0, s0.z - 6);
      const zBot1 = Math.min(0, s1.z - 6);
      const top0 = isMine ? Math.max(26, s0.z + crownH + 14) : s0.z + outerH;
      const top1 = isMine ? Math.max(26, s1.z + crownH + 14) : s1.z + outerH;
      const midTop0 = isMine ? Math.min(top0 - 6, s0.z + crownH + 2) : s0.z + outerH * 0.72;
      const midTop1 = isMine ? Math.min(top1 - 6, s1.z + crownH + 2) : s1.z + outerH * 0.72;
      fillSolidQuad([
        pt(s0, n0x, n0y, shellHalfW * side, zBot0),
        pt(s1, n1x, n1y, shellHalfW * side, zBot1),
        pt(s1, n1x, n1y, shellHalfW * 0.55 * side, midTop1),
        pt(s0, n0x, n0y, shellHalfW * 0.55 * side, midTop0),
      ], side === 1 ? pal.extL : pal.extR);
      fillSolidQuad([
        pt(s0, n0x, n0y, shellHalfW * 0.55 * side, midTop0),
        pt(s1, n1x, n1y, shellHalfW * 0.55 * side, midTop1),
        pt(s1, n1x, n1y, 0, top1),
        pt(s0, n0x, n0y, 0, top0),
      ], pal.cap || pal.ridge);
    };

    const drawInnerFloor = () => {
      if (!pal.floor) return;
      fillSolidQuad([
        pt(s0, n0x, n0y, -boreHalfW, s0.z - 2.5),
        pt(s1, n1x, n1y, -boreHalfW, s1.z - 2.5),
        pt(s1, n1x, n1y, boreHalfW, s1.z - 2.5),
        pt(s0, n0x, n0y, boreHalfW, s0.z - 2.5),
      ], pal.floor);
    };

    const drawInnerWall = (side) => {
      fillSolidQuad([
        pt(s0, n0x, n0y, boreHalfW * side, s0.z - 4),
        pt(s1, n1x, n1y, boreHalfW * side, s1.z - 4),
        pt(s1, n1x, n1y, boreHalfW * side, s1.z + wallH),
        pt(s0, n0x, n0y, boreHalfW * side, s0.z + wallH),
      ], side === 1 ? pal.inL : pal.inR);
    };

    const drawInnerCeiling = () => {
      const haunchX = isMine ? 22 : 15;
      // 3-panel vaulted ceiling (far haunch -> flat crown -> near haunch)
      const sFar = sideOrder[0];
      const sNear = sideOrder[1];
      fillSolidQuad([
        pt(s0, n0x, n0y, boreHalfW * sFar, s0.z + wallH),
        pt(s1, n1x, n1y, boreHalfW * sFar, s1.z + wallH),
        pt(s1, n1x, n1y, haunchX * sFar, s1.z + crownH),
        pt(s0, n0x, n0y, haunchX * sFar, s0.z + crownH),
      ], pal.ceilSide);
      fillSolidQuad([
        pt(s0, n0x, n0y, haunchX, s0.z + crownH),
        pt(s1, n1x, n1y, haunchX, s1.z + crownH),
        pt(s1, n1x, n1y, -haunchX, s1.z + crownH),
        pt(s0, n0x, n0y, -haunchX, s0.z + crownH),
      ], pal.ceil);
      fillSolidQuad([
        pt(s0, n0x, n0y, boreHalfW * sNear, s0.z + wallH),
        pt(s1, n1x, n1y, boreHalfW * sNear, s1.z + wallH),
        pt(s1, n1x, n1y, haunchX * sNear, s1.z + crownH),
        pt(s0, n0x, n0y, haunchX * sNear, s0.z + crownH),
      ], pal.ceilSide);
    };

    const drawInteriorDetails = () => {
      const haunchX = isMine ? 21.5 : 14.5;
      if (stepIdx % 2 === 0) {
        const ribPts = [
          pt(s0, n0x, n0y, -boreHalfW + 0.8, s0.z),
          pt(s0, n0x, n0y, -boreHalfW + 0.8, s0.z + wallH),
          pt(s0, n0x, n0y, -haunchX, s0.z + crownH - 0.8),
          pt(s0, n0x, n0y, haunchX, s0.z + crownH - 0.8),
          pt(s0, n0x, n0y, boreHalfW - 0.8, s0.z + wallH),
          pt(s0, n0x, n0y, boreHalfW - 0.8, s0.z),
        ];
        for (let i = 0; i < ribPts.length - 1; i++) {
          const rSeg = clipSegmentNear(ribPts[i], ribPts[i + 1], tNear);
          if (rSeg) {
            ctx.strokeStyle = pal.rib;
            ctx.lineWidth = Math.max(1.8, (isMine ? 6.5 : 4.2) * ((rSeg[0].scale + rSeg[1].scale) * 0.5));
            ctx.beginPath(); ctx.moveTo(rSeg[0].x, rSeg[0].y); ctx.lineTo(rSeg[1].x, rSeg[1].y); ctx.stroke();
          }
        }
      }
      if (stepIdx === 2 || stepIdx === 6) {
        if (isMine && stepIdx === 2) {
          // Glowing faceted subterranean ore crystal clusters jutting from the rocky walls
          const crystalPalette = ['#34D399', '#FACC15', '#A855F7', '#38BDF8'];
          const cCol = crystalPalette[(s0.tile.x + s0.tile.y) % crystalPalette.length];
          for (const side of [-1, 1]) {
            const cp = project(s0.x + n0x * (boreHalfW - 2.6) * side, s0.y + n0y * (boreHalfW - 2.6) * side, s0.z + 20);
            if (cp && cp.z >= tNear) {
              const r = Math.max(2.6, 6.2 * cp.scale);
              ctx.save();
              ctx.globalAlpha = 0.28;
              ctx.fillStyle = cCol;
              ctx.beginPath(); ctx.arc(cp.x, cp.y, r * 2.6, 0, Math.PI * 2); ctx.fill();
              ctx.globalAlpha = 0.94;
              const inward = -side;
              ctx.beginPath();
              ctx.moveTo(cp.x, cp.y - r * 1.1);
              ctx.lineTo(cp.x + inward * r * 1.5, cp.y - r * 0.2);
              ctx.lineTo(cp.x, cp.y + r * 0.8);
              ctx.closePath();
              ctx.fill();
              ctx.beginPath();
              ctx.moveTo(cp.x, cp.y - r * 0.3);
              ctx.lineTo(cp.x + inward * r * 1.1, cp.y + r * 0.7);
              ctx.lineTo(cp.x - inward * r * 0.2, cp.y + r * 1.2);
              ctx.closePath();
              ctx.fill();
              ctx.restore();
            }
          }
        } else {
          const lCol = stepIdx === 2 ? pal.lightA : pal.lightB;
          for (const side of [-1, 1]) {
            const lp = project(s0.x + n0x * (boreHalfW - 2.2) * side, s0.y + n0y * (boreHalfW - 2.2) * side, s0.z + 26);
            if (lp && lp.z >= tNear) {
              const r = Math.max(2.0, 4.4 * lp.scale);
              ctx.save();
              ctx.globalAlpha = 0.34;
              ctx.fillStyle = lCol;
              ctx.beginPath(); ctx.arc(lp.x, lp.y, r * 2.4, 0, Math.PI * 2); ctx.fill();
              ctx.globalAlpha = 0.96;
              ctx.beginPath(); ctx.arc(lp.x, lp.y, r, 0, Math.PI * 2); ctx.fill();
              ctx.restore();
            }
          }
        }
      }
    };

    const midCamZ = toCam(midX, midY, midZ).z;
    const startIsFar = hasStartPortal && toCam(s0.x, s0.y, s0.z).z > midCamZ;
    const endIsFar = hasEndPortal && toCam(s1.x, s1.y, s1.z).z > midCamZ;

    // 1. Far portal face
    if (startIsFar) drawPortalFace(s0, n0x, n0y);
    if (endIsFar) drawPortalFace(s1, n1x, n1y);

    // 2. Tunnel tube body (depth-aware for inside vs outside-side views)
    if (!isOutsideSide) {
      drawOuterSlope(sideOrder[0]);
      drawOuterSlope(sideOrder[1]);
      drawInnerFloor();
      drawTrackFn();
      drawInnerWall(sideOrder[0]);
      drawInnerWall(sideOrder[1]);
      drawInnerCeiling();
      drawInteriorDetails();
    } else {
      drawOuterSlope(sideOrder[0]);
      drawInnerWall(sideOrder[0]);
      drawInnerFloor();
      drawTrackFn();
      drawInnerCeiling();
      drawInnerWall(sideOrder[1]);
      drawOuterSlope(sideOrder[1]);
    }

    // 3. Near portal face
    if (hasStartPortal && !startIsFar) drawPortalFace(s0, n0x, n0y);
    if (hasEndPortal && !endIsFar) drawPortalFace(s1, n1x, n1y);
  }

  _drawTileProp3D(ctx, project, clipSegmentNear, clipPolyNear, sample, state) {
    const t = sample.tile;
    if (!t) return;
    const rad = (sample.angleDeg * Math.PI) / 180;
    const nx = -Math.sin(rad), ny = Math.cos(rad);
    const z0 = sample.z;

    if (TILE_CATALOG[t.type]?.isSwitch) {
      const side = t.type === 'switch_45_left' ? -27 : 27;
      const base = project(t.x * 100 + 50 + nx * side, t.y * 100 + 50 + ny * side, z0 - 2);
      const top = project(t.x * 100 + 50 + nx * side, t.y * 100 + 50 + ny * side, z0 + 30);
      if (base && top) {
        const isDiv = t.state?.branch === 'diverge';
        ctx.strokeStyle = '#1E293B'; ctx.lineWidth = Math.max(2.5, 4.5 * top.scale);
        ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
        ctx.fillStyle = isDiv ? '#F59E0B' : '#22C55E';
        ctx.beginPath(); ctx.arc(top.x, top.y, Math.max(3, 5.5 * top.scale), 0, Math.PI * 2); ctx.fill();
      }
    } else if (t.type === 'tunnel' && t.state?.style === 'castle_bastion') {
      // Massive twin gray-brick bastion towers from z = 0 up to z0 + 76 spanning above the rails!
      const pLB = project(sample.x + nx * 32, sample.y + ny * 32, 0);
      const pLT = project(sample.x + nx * 32, sample.y + ny * 32, z0 + 76);
      const pRB = project(sample.x - nx * 32, sample.y - ny * 32, 0);
      const pRT = project(sample.x - nx * 32, sample.y - ny * 32, z0 + 76);
      if (pLB && pLT && pRB && pRT) {
        const sc = Math.max(0.25, (pLT.scale + pRT.scale) * 0.5);
        const tw = Math.max(10, 28 * sc);
        this._drawSoftGroundShadow(ctx, pLB.x, pLB.y, tw * 0.85, Math.max(4, tw * 0.28), 1);
        this._drawSoftGroundShadow(ctx, pRB.x, pRB.y, tw * 0.85, Math.max(4, tw * 0.28), 1);
        for (const [pb, pt] of [[pLB, pLT], [pRB, pRT]]) {
          ctx.fillStyle = '#94A3B8';
          ctx.fillRect(pt.x - tw * 0.5, pt.y, tw, Math.max(6, pb.y - pt.y));
          ctx.fillStyle = '#7D4E32';
          ctx.fillRect(pt.x - tw * 0.56, pt.y - 6 * sc, tw * 1.12, 8 * sc);
          ctx.fillStyle = '#D9483B';
          ctx.beginPath(); ctx.moveTo(pt.x - tw * 0.65, pt.y - 4 * sc); ctx.lineTo(pt.x, pt.y - 34 * sc); ctx.lineTo(pt.x + tw * 0.65, pt.y - 4 * sc); ctx.closePath(); ctx.fill();
          // Glowing torch
          ctx.fillStyle = '#F97316';
          ctx.beginPath(); ctx.arc(pt.x, pt.y + (pb.y - pt.y) * 0.35, Math.max(2, 4.5 * sc), 0, Math.PI * 2); ctx.fill();
        }
        // Thick gray-brick wall arch & terracotta-red roof spanning above the railway
        const arch = clipSegmentNear(
          { x: sample.x + nx * 32, y: sample.y + ny * 32, z: z0 + 50 },
          { x: sample.x - nx * 32, y: sample.y - ny * 32, z: z0 + 50 }
        );
        if (arch) {
          ctx.strokeStyle = '#7C8A9B'; ctx.lineWidth = Math.max(6, 22 * sc);
          ctx.beginPath(); ctx.moveTo(arch[0].x, arch[0].y); ctx.lineTo(arch[1].x, arch[1].y); ctx.stroke();
          ctx.strokeStyle = '#D9483B'; ctx.lineWidth = Math.max(3, 8 * sc);
          ctx.beginPath(); ctx.moveTo(arch[0].x, arch[0].y - 10 * sc); ctx.lineTo(arch[1].x, arch[1].y - 10 * sc); ctx.stroke();
          // Crimson heraldic shield keystone
          ctx.fillStyle = '#DC2626';
          ctx.fillRect((arch[0].x + arch[1].x) * 0.5 - 6 * sc, (arch[0].y + arch[1].y) * 0.5 - 8 * sc, 12 * sc, 14 * sc);
        }
      }
    } else if (t.type === 'tunnel' || t.type === 'pirate_cave' || t.type === 'quarry_tunnel') {
      const isCave = t.type === 'pirate_cave';
      const isMine = t.type === 'quarry_tunnel';
      const pLB = project(sample.x + nx * 28, sample.y + ny * 28, 0);
      const pLT = project(sample.x + nx * 28, sample.y + ny * 28, z0 + 44);
      const pRB = project(sample.x - nx * 28, sample.y - ny * 28, 0);
      const pRT = project(sample.x - nx * 28, sample.y - ny * 28, z0 + 44);
      if (pLB && pLT && pRB && pRT) {
        const pillarW = Math.max(6, 22 * pLT.scale);
        this._drawSoftGroundShadow(ctx, pLB.x, pLB.y, pillarW * 0.9, Math.max(4, pillarW * 0.30), 1);
        this._drawSoftGroundShadow(ctx, pRB.x, pRB.y, pillarW * 0.9, Math.max(4, pillarW * 0.30), 1);
        const rockCol = isMine ? '#5C3A21' : isCave ? '#475569' : '#64748B';
        // Solid left & right rock/karst/timber portal walls anchored to z = 0
        ctx.fillStyle = rockCol;
        ctx.fillRect(pLT.x - pillarW * 0.6, pLT.y, pillarW * 1.2, Math.max(4, pLB.y - pLT.y));
        ctx.fillRect(pRT.x - pillarW * 0.6, pRT.y, pillarW * 1.2, Math.max(4, pRB.y - pRT.y));
        // Sculpted overarching mountain/karst hill mass connecting both piers
        const mx = (pLT.x + pRT.x) * 0.5;
        const topY = Math.min(pLT.y, pRT.y);
        const archW = Math.abs(pRT.x - pLT.x) * 0.5 + pillarW;
        ctx.beginPath();
        ctx.moveTo(mx - archW, topY + 6 * pLT.scale);
        ctx.lineTo(mx - archW * 0.45, topY - 48 * pLT.scale);
        ctx.lineTo(mx, topY - 62 * pLT.scale);
        ctx.lineTo(mx + archW * 0.45, topY - 46 * pLT.scale);
        ctx.lineTo(mx + archW, topY + 6 * pLT.scale);
        ctx.closePath();
        ctx.fill();
        if (!isMine) {
          ctx.fillStyle = '#2D8A4E';
          ctx.beginPath();
          ctx.ellipse(mx, topY - 48 * pLT.scale, archW * 0.48, Math.max(3, 12 * pLT.scale), 0, 0, Math.PI * 2);
          ctx.fill();
        }
        // Glowing amber portal lanterns mounted on the pillars
        ctx.fillStyle = '#FDE047';
        ctx.beginPath();
        ctx.arc(pLT.x, pLT.y + (pLB.y - pLT.y) * 0.25, Math.max(2, 4.5 * pLT.scale), 0, Math.PI * 2);
        ctx.arc(pRT.x, pRT.y + (pRB.y - pRT.y) * 0.25, Math.max(2, 4.5 * pRT.scale), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (t.type === 'station') {
      const pL = project(sample.x + nx * 34, sample.y + ny * 34, z0);
      if (pL) {
        const sc = pL.scale;
        const sw = 48 * sc, sh = 34 * sc;
        this._drawSoftGroundShadow(ctx, pL.x, pL.y, sw * 0.72, Math.max(3.5, sw * 0.20), 1);
        // Concrete platform slab
        ctx.fillStyle = '#CBD5E1'; ctx.fillRect(pL.x - sw * 0.62, pL.y - 6 * sc, sw * 1.24, 6 * sc);
        // Solid cream station wall & twin support columns rising from platform to canopy
        ctx.fillStyle = '#F6EEE0'; ctx.fillRect(pL.x - sw * 0.42, pL.y - sh, sw * 0.84, sh - 6 * sc);
        ctx.fillStyle = '#475569';
        ctx.fillRect(pL.x - sw * 0.46, pL.y - sh, Math.max(1.5, 4 * sc), sh - 6 * sc);
        ctx.fillRect(pL.x + sw * 0.46 - Math.max(1.5, 4 * sc), pL.y - sh, Math.max(1.5, 4 * sc), sh - 6 * sc);
        // Pitched crimson roof canopy
        ctx.fillStyle = '#D84B55';
        ctx.beginPath();
        ctx.moveTo(pL.x - sw * 0.56, pL.y - sh + 2 * sc);
        ctx.lineTo(pL.x, pL.y - sh - 12 * sc);
        ctx.lineTo(pL.x + sw * 0.56, pL.y - sh + 2 * sc);
        ctx.closePath();
        ctx.fill();
        // Station clock
        ctx.fillStyle = '#FDE047';
        ctx.beginPath(); ctx.arc(pL.x, pL.y - sh * 0.68, Math.max(1.8, 5 * sc), 0, Math.PI * 2); ctx.fill();
      }
    } else if (t.type === 'burgtor') {
      const closed = Boolean(t.state?.active);
      const cx = t.x * 100 + 50, cy = t.y * 100 + 50;
      const pL = project(cx + nx * 29, cy + ny * 29, 0);
      const pR = project(cx - nx * 29, cy - ny * 29, 0);
      if (pL && pR) {
        for (const tp of [pL, pR]) {
          const tw = 22 * tp.scale, th = (z0 + 68) * tp.scale;
          this._drawSoftGroundShadow(ctx, tp.x, tp.y, tw * 0.95, Math.max(3.5, tw * 0.28), 1);
          ctx.fillStyle = '#94A3B8'; ctx.fillRect(tp.x - tw * 0.5, tp.y - th, tw, th);
          ctx.strokeStyle = '#475569'; ctx.lineWidth = Math.max(0.8, 1.3 * tp.scale);
          for (let row = 1; row <= 3; row++) {
            const ry = tp.y - th * (row / 4);
            ctx.beginPath(); ctx.moveTo(tp.x - tw * 0.5, ry); ctx.lineTo(tp.x + tw * 0.5, ry); ctx.stroke();
          }
          ctx.fillStyle = '#D9483B';
          ctx.beginPath(); ctx.moveTo(tp.x - tw * 0.62, tp.y - th); ctx.lineTo(tp.x, tp.y - th - 26 * tp.scale); ctx.lineTo(tp.x + tw * 0.62, tp.y - th); ctx.closePath(); ctx.fill();
        }
        // Solid 3D gray-brick masonry bridge arch & terracotta roof trim spanning both towers
        const archPoly = clipPolyNear([
          { x: cx + nx * 29, y: cy + ny * 29, z: z0 + 38 },
          { x: cx - nx * 29, y: cy - ny * 29, z: z0 + 38 },
          { x: cx - nx * 29, y: cy - ny * 29, z: z0 + 56 },
          { x: cx + nx * 29, y: cy + ny * 29, z: z0 + 56 },
        ]);
        if (archPoly) {
          ctx.fillStyle = '#7C8A9B';
          ctx.beginPath();
          archPoly.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#475569';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
        const roofTrim = clipSegmentNear(
          { x: cx + nx * 31, y: cy + ny * 31, z: z0 + 57 },
          { x: cx - nx * 31, y: cy - ny * 31, z: z0 + 57 }
        );
        if (roofTrim) {
          ctx.strokeStyle = '#D9483B';
          ctx.lineWidth = Math.max(2.5, 6.5 * ((roofTrim[0].scale + roofTrim[1].scale) * 0.5));
          ctx.beginPath(); ctx.moveTo(roofTrim[0].x, roofTrim[0].y); ctx.lineTo(roofTrim[1].x, roofTrim[1].y); ctx.stroke();
        }
        if (closed) {
          const barSeg = clipSegmentNear(
            { x: cx + nx * 22, y: cy + ny * 22, z: z0 + 18 },
            { x: cx - nx * 22, y: cy - ny * 22, z: z0 + 18 }
          );
          if (barSeg) {
            ctx.strokeStyle = '#334155'; ctx.lineWidth = Math.max(3, 8 * barSeg[0].scale);
            ctx.beginPath(); ctx.moveTo(barSeg[0].x, barSeg[0].y); ctx.lineTo(barSeg[1].x, barSeg[1].y); ctx.stroke();
          }
          for (const off of [-16, -8, 0, 8, 16]) {
            const vBar = clipSegmentNear(
              { x: cx + nx * off, y: cy + ny * off, z: z0 + 2 },
              { x: cx + nx * off, y: cy + ny * off, z: z0 + 38 }
            );
            if (vBar) {
              ctx.strokeStyle = '#1E293B';
              ctx.lineWidth = Math.max(1.4, 2.8 * ((vBar[0].scale + vBar[1].scale) * 0.5));
              ctx.beginPath(); ctx.moveTo(vBar[0].x, vBar[0].y); ctx.lineTo(vBar[1].x, vBar[1].y); ctx.stroke();
            }
          }
        }
      }
    } else if (t.type === 'crossing') {
      const closed = Boolean(t.state?.active);
      const cx = t.x * 100 + 50, cy = t.y * 100 + 50;
      const pLB = project(cx + nx * 28, cy + ny * 28, 0);
      const pLT = project(cx + nx * 28, cy + ny * 28, z0 + 26);
      const pRB = project(cx - nx * 28, cy - ny * 28, 0);
      const pRT = project(cx - nx * 28, cy - ny * 28, z0 + 26);
      for (const [pb, pt] of [[pLB, pLT], [pRB, pRT]]) {
        if (!pb || !pt) continue;
        ctx.strokeStyle = '#1E293B'; ctx.lineWidth = Math.max(2.5, 5.5 * pt.scale);
        ctx.beginPath(); ctx.moveTo(pb.x, pb.y); ctx.lineTo(pt.x, pt.y); ctx.stroke();
        ctx.fillStyle = closed ? '#EF4444' : '#22C55E';
        ctx.beginPath(); ctx.arc(pt.x, pt.y, Math.max(2.5, 5.2 * pt.scale), 0, Math.PI * 2); ctx.fill();
      }
      // Boom anchored solidly to left crossing post
      const boomSeg = clipSegmentNear(
        { x: cx + nx * 28, y: cy + ny * 28, z: z0 + 14 },
        closed
          ? { x: cx - nx * 28, y: cy - ny * 28, z: z0 + 14 }
          : { x: cx + nx * 12, y: cy + ny * 12, z: z0 + 38 }
      );
      if (boomSeg) {
        ctx.strokeStyle = '#DC2626';
        ctx.lineWidth = Math.max(2.5, 6 * boomSeg[0].scale);
        ctx.beginPath(); ctx.moveTo(boomSeg[0].x, boomSeg[0].y); ctx.lineTo(boomSeg[1].x, boomSeg[1].y); ctx.stroke();
      }
    } else if (t.type === 'construction') {
      const pL0 = project(sample.x + nx * 18, sample.y + ny * 18, z0);
      const pL1 = project(sample.x + nx * 16, sample.y + ny * 16, z0 + 12);
      const pR0 = project(sample.x - nx * 18, sample.y - ny * 18, z0);
      const pR1 = project(sample.x - nx * 16, sample.y - ny * 16, z0 + 12);
      if (pL0 && pL1 && pR0 && pR1) {
        ctx.strokeStyle = '#1E293B'; ctx.lineWidth = Math.max(2, 4.5 * pL1.scale);
        ctx.beginPath(); ctx.moveTo(pL0.x, pL0.y); ctx.lineTo(pL1.x, pL1.y); ctx.moveTo(pR0.x, pR0.y); ctx.lineTo(pR1.x, pR1.y); ctx.stroke();
      }
      const bSeg = clipSegmentNear(
        { x: sample.x + nx * 19, y: sample.y + ny * 19, z: z0 + 11 },
        { x: sample.x - nx * 19, y: sample.y - ny * 19, z: z0 + 11 }
      );
      if (bSeg) {
        ctx.strokeStyle = '#F59E0B'; ctx.lineWidth = Math.max(4, 9 * bSeg[0].scale);
        ctx.beginPath(); ctx.moveTo(bSeg[0].x, bSeg[0].y); ctx.lineTo(bSeg[1].x, bSeg[1].y); ctx.stroke();
      }
    } else if (t.type === 'bridge' && state.bridgeOpen) {
      for (const side of [-1, 1]) {
        const pb = project(sample.x + nx * 24 * side, sample.y + ny * 24 * side, 0);
        const pt = project(sample.x + nx * 24 * side, sample.y + ny * 24 * side, z0 + 30);
        if (pb && pt) {
          ctx.strokeStyle = '#334155'; ctx.lineWidth = Math.max(3, 8 * pt.scale);
          ctx.beginPath(); ctx.moveTo(pb.x, pb.y); ctx.lineTo(pt.x, pt.y); ctx.stroke();
          ctx.fillStyle = Math.floor(this._clock * 3) % 2 === 0 ? '#EF4444' : '#FACC15';
          ctx.beginPath(); ctx.arc(pt.x, pt.y, Math.max(3, 7 * pt.scale), 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  }

  _drawDistantTrain(ctx, item) {
    const p = item.proj;
    const sc = p.scale;
    const w = 34 * sc, h = 24 * sc;
    if (w < 4) return;
    ctx.save();
    // Wheels resting cleanly on projected rail surface p.y
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(p.x - w * 0.28, p.y - 3 * sc, Math.max(1.5, 4 * sc), 0, Math.PI * 2);
    ctx.arc(p.x + w * 0.28, p.y - 3 * sc, Math.max(1.5, 4 * sc), 0, Math.PI * 2);
    ctx.fill();
    // Body sitting cleanly from p.y - h down to p.y - 2*sc
    ctx.fillStyle = '#1E293B';
    ctx.beginPath(); ctx.roundRect(p.x - w * 0.5, p.y - h, w, h - 2 * sc, Math.max(2, 5 * sc)); ctx.fill();
    ctx.fillStyle = item.train.color || '#D84B55';
    ctx.fillRect(p.x - w * 0.52, p.y - h * 0.32, w * 1.04, h * 0.24);
    ctx.fillStyle = '#EAB308';
    ctx.beginPath(); ctx.arc(p.x, p.y - h * 0.58, Math.max(1.8, 3.6 * sc), 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  _drawShadedChristmasTree(ctx, p, lightsOn) {
    const sc = p.scale;
    const baseW = 285 * sc, h = 335 * sc;
    const bx = p.x, by = p.y;
    if (h < 16) return;
    ctx.save();
    if (lightsOn) {
      const aura = ctx.createRadialGradient(bx, by - h * 0.45, h * 0.05, bx, by - h * 0.45, baseW * 0.7);
      aura.addColorStop(0, 'rgba(255, 224, 130, 0.22)');
      aura.addColorStop(1, 'rgba(255, 224, 130, 0)');
      ctx.fillStyle = aura; ctx.beginPath(); ctx.arc(bx, by - h * 0.45, baseW * 0.7, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#5C3A21'; ctx.fillRect(bx - baseW * 0.055, by - h * 0.11, baseW * 0.11, h * 0.11);
    for (const [yTop, yBot, halfW, col] of [
      [0.78, 0.08, 0.50, '#184A32'], [0.86, 0.24, 0.43, '#1C5438'], [0.92, 0.40, 0.35, '#216141'],
      [0.96, 0.55, 0.28, '#276E4A'], [0.99, 0.70, 0.20, '#2E7C54'], [1.02, 0.84, 0.12, '#36895E'],
    ]) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(bx, by - h * yTop);
      ctx.lineTo(bx - baseW * halfW, by - h * yBot);
      ctx.lineTo(bx + baseW * halfW, by - h * yBot);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#F2D06B';
    ctx.beginPath(); ctx.arc(bx, by - h * 1.03, Math.max(3, 12 * sc), 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  _drawLocomotiveAndCab(ctx, W, H, train, isMoving, bobY, cabSwayX, curveAheadRad, dt, gradePct = 0) {
    const rt = train.runtimeState || {};
    const steamActive =
      train.features?.steam &&
      (rt.steamMode === 'on' || Boolean(rt.steamPuffing)) &&
      (isMoving || rt.steamMode === 'on');

    const hoodBob = bobY * 0.55;
    const cx = W * 0.5 + cabSwayX;
    const boilerW = Math.min(W * 0.30, 195);
    const hoodTopY = H * 0.68 + hoodBob;
    const chimH = Math.max(28, H * 0.125);
    const chimTopY = hoodTopY - chimH;

    if (steamActive) {
      this._steamTimer += dt;
      if (this._steamTimer >= 0.13) {
        this._steamTimer = 0;
        this._steamPuffs.push({
          x: cx + (Math.random() - 0.5) * 8,
          y: chimTopY - 4,
          vx: (Math.random() - 0.5) * 18 - curveAheadRad * 46,
          vy: -48 - Math.random() * 28,
          r: 10 + Math.random() * 7,
          life: 0,
          maxLife: 1.05,
        });
      }
    }
    for (let i = this._steamPuffs.length - 1; i >= 0; i--) {
      const p = this._steamPuffs[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this._steamPuffs.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const t = p.life / p.maxLife;
      const rNow = p.r * (1 + t * 2.1);
      const alpha = (1 - t) * (1 - t) * 0.55;
      const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, rNow);
      g.addColorStop(0, `rgba(255, 255, 255, ${alpha.toFixed(2)})`);
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y, rNow, 0, Math.PI * 2); ctx.fill();
    }

    // Solid, rigid, straight steam locomotive boiler hood (never bends/shears in curves!)
    const boilerGrad = ctx.createLinearGradient(cx - boilerW * 0.52, hoodTopY, cx + boilerW * 0.52, hoodTopY);
    boilerGrad.addColorStop(0, '#090D14');
    boilerGrad.addColorStop(0.32, '#263142');
    boilerGrad.addColorStop(0.5, '#374357');
    boilerGrad.addColorStop(1, '#080C12');
    ctx.fillStyle = boilerGrad;
    ctx.strokeStyle = '#0B1018'; ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx - boilerW * 0.56, H + 4);
    ctx.lineTo(cx - boilerW * 0.36, hoodTopY + 14);
    ctx.quadraticCurveTo(cx, hoodTopY - 12, cx + boilerW * 0.36, hoodTopY + 14);
    ctx.lineTo(cx + boilerW * 0.56, H + 4);
    ctx.closePath(); ctx.fill(); ctx.stroke();

    ctx.strokeStyle = '#EAB308'; ctx.lineWidth = 2.5;
    for (const bandT of [0.22, 0.55]) {
      const yB = hoodTopY + 16 + bandT * (H - hoodTopY - 38);
      const wB = boilerW * (0.37 + bandT * 0.14);
      ctx.beginPath(); ctx.moveTo(cx - wB, yB); ctx.quadraticCurveTo(cx, yB - 14, cx + wB, yB); ctx.stroke();
    }

    // Solid upright brass chimney anchored straight on boiler crown
    const chimW = Math.max(10, boilerW * 0.105);
    ctx.fillStyle = '#EAB308';
    ctx.beginPath(); ctx.roundRect(cx - chimW * 0.62, chimTopY, chimW * 1.24, chimH + 2, 2); ctx.fill();
    ctx.beginPath(); ctx.roundRect(cx - chimW * 0.92, chimTopY - 6, chimW * 1.84, 8, 3.5); ctx.fill();

    // Red lower running-board flanks & gleaming brass steam dome
    ctx.fillStyle = train.color || '#D84B55';
    ctx.fillRect(cx - boilerW * 0.54, H - 56 + hoodBob, boilerW * 0.14, 24);
    ctx.fillRect(cx + boilerW * 0.40, H - 56 + hoodBob, boilerW * 0.14, 24);
    const domeR = Math.max(9, boilerW * 0.088);
    ctx.fillStyle = '#EAB308';
    ctx.beginPath(); ctx.arc(cx, hoodTopY + 34, domeR, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#FEF08A';
    ctx.beginPath(); ctx.arc(cx - domeR * 0.28, hoodTopY + 34 - domeR * 0.45, domeR * 0.28, 0, Math.PI * 2); ctx.fill();

    // Subtle warm firebox glow reflection inside cab desk
    if (rt.cabinLightOn) {
      const fb = ctx.createRadialGradient(cx, H - 40, 4, cx, H - 36, 95);
      fb.addColorStop(0, 'rgba(251, 146, 60, 0.22)');
      fb.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = fb; ctx.fillRect(cx - 100, H - 96, 200, 62);
    }

    // Compact dark mahogany control desk with speed, grade & battery gauges
    const deskH = 38;
    const deskY = H - deskH;
    ctx.fillStyle = '#1C1410';
    ctx.fillRect(0, deskY, W, deskH + 4);
    ctx.strokeStyle = '#B8893A'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, deskY); ctx.lineTo(W, deskY); ctx.stroke();

    // Speed Gauge
    const gx = Math.max(38, cx - boilerW * 0.62), gy = deskY + 19;
    ctx.fillStyle = '#FAF5EA'; ctx.strokeStyle = '#D4AF37'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(gx, gy, 14, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    const needleAng = -Math.PI * 0.8 + ((rt.speed || 0) / 100) * Math.PI * 1.6;
    ctx.strokeStyle = '#C81E2E'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + Math.cos(needleAng) * 10, gy + Math.sin(needleAng) * 10); ctx.stroke();

    // Live Grade Inclinometer Pill
    const grX = Math.max(76, gx + 28);
    ctx.fillStyle = '#0F172A'; ctx.strokeStyle = '#B8893A'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.roundRect(grX, deskY + 11, 52, 16, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = Math.abs(gradePct) > 1 ? '#FACC15' : '#94A3B8';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${gradePct > 0 ? '+' : ''}${gradePct.toFixed(1)}%`, grX + 26, deskY + 23);

    // Battery Bar Gauge on desk
    const batPct = Math.max(0, Math.min(100, rt.batteryPct ?? 85));
    const bx = Math.min(W - 96, cx + boilerW * 0.56);
    ctx.fillStyle = '#0F172A'; ctx.strokeStyle = '#D4AF37'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.roundRect(bx, deskY + 12, 46, 14, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = batPct > 40 ? '#22C55E' : batPct > 20 ? '#F59E0B' : '#EF4444';
    ctx.fillRect(bx + 2, deskY + 14, (42 * batPct) / 100, 10);

    // Live Brass Throttle Lever
    const thX = Math.min(W - 26, bx + 62);
    const leverTilt = -0.35 + ((rt.speed || 0) / 100) * 0.7;
    ctx.strokeStyle = '#D4AF37'; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(thX, deskY + 28); ctx.lineTo(thX + Math.sin(leverTilt) * 16, deskY + 28 - Math.cos(leverTilt) * 16); ctx.stroke();
    ctx.fillStyle = '#DC2626';
    ctx.beginPath(); ctx.arc(thX + Math.sin(leverTilt) * 16, deskY + 28 - Math.cos(leverTilt) * 16, 4.2, 0, Math.PI * 2); ctx.fill();
  }
}
