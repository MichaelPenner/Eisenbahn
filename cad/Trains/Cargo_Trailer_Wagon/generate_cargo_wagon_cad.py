"""
Smart Railway Control Center - 3rd Non-Technical Cargo / Flatbed Trailer Wagon (W3) CAD Generator

Purely mechanical 2-in-1 BRIO-compatible trailer wagon with zero electronics:
  1. Flatbed Trailer Mode: lift off the removable Cargo Box to carry oversized cargo,
     wooden logs, Lego/Duplo loads, or custom props directly on the plank-scored flatbed deck
     with 4 chamfered corner locating bollards.
  2. Open Cargo Box Mode: drop the hollow Cargo Box (29.6 x 96.0 x 14.8 mm ≈ 42.1 cm^3 usable
     interior bay) cleanly onto the 4 bollards to haul loose pebbles, coal, beads, or blocks.

Matches the Steam Locomotive (W1) & Coal Tender (W2) standards exactly:
  - Track groove floor Z = 9.10 mm, wood top Z = 12.00 mm, gauge X = +/-12.85 mm
  - Chassis belly clearance Z = 16.50 mm (+4.50 mm over wood / +2.30 mm over charging bump)
  - Spoked Ø18.0 mm free-rolling wheels on Ø2.80 mm tapered through-axle pins
  - Universal coupler clevis sockets at BOTH ends (Ø1.75 mm filament pivot pins at Y = +/-46.5)
  - Includes 2x BRIO Ø10x3 mm magnet coupler adapters + 1x magnet-free rigid drawbar
  - Symmetric 4-corner 45-deg bevels (|X| + |Y| > 62.5) for tight BRIO R110 curves
  - 100% support-free flat Z=0 print orientation for every part!

Run with:
    py -3 cad/Trains/Cargo_Trailer_Wagon/generate_cargo_wagon_cad.py
"""

import math
import pathlib
import struct
import zipfile
import numpy as np
import manifold3d as m3d

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
STL_DIR = SCRIPT_DIR / "stl"
STL_DIR.mkdir(parents=True, exist_ok=True)

# =============================================================================
# SHARED BRIO & TRAIN STANDARDS (EXACT MATCH WITH W1 / W2)
# =============================================================================
TRACK_W = 40.00
TRACK_HALF_W = TRACK_W / 2.0        # 20.00 mm
TRACK_H = 12.00
EDGE_CHAMFER = 1.06
GROOVE_CENTER_X = 12.85
GROOVE_FLOOR_Z = 9.10
GROOVE_BOT_HALF = 4.75 / 2.0        # 2.375 mm
GROOVE_TOP_HALF = 6.75 / 2.0        # 3.375 mm
TRACK_WOOD_TOP_Z = 12.00
TRACK_BUMP_TOP_Z = 14.20

SOCKET_BORE_D = 13.00
SOCKET_CENTER_D = 11.50
SOCKET_NECK_W = 7.30
PEG_HEAD_D = 11.60
PEG_CENTER_D = 11.50
PEG_NECK_W = 6.00

CHASSIS_BOTTOM_Z = 16.50
COUPLER_CENTER_Z = 22.50
BUFFER_CENTER_Z = 21.50

WHEEL_D = 18.0
WHEEL_TREAD_W = 2.3
AXLE_Z = GROOVE_FLOOR_Z + WHEEL_D / 2.0  # 18.10 mm
AXLE_PIN_D = 2.80
CHASSIS_AXLE_BORE_D = 3.85
SMALL_WHEEL_BORE_D = 3.02
HUB_IN_X = 10.60

FILAMENT_PIN_CHASSIS_D = 1.95
FILAMENT_PIN_PIVOT_D = 2.15

# =============================================================================
# WAGON 3 (CARGO / FLATBED TRAILER WAGON) ENVELOPE
# =============================================================================
W3_Y_MIN = -50.0
W3_Y_MAX = 50.0                     # 100.0 mm body length
W3_HALF_W = 16.8                    # 33.6 mm width (matches W2 Coal Tender)
W3_FRONT_AXLE_Y = 29.0
W3_REAR_AXLE_Y = -29.0              # 58.0 mm nimble wheelbase
W3_DECK_Z = 31.60                   # 2.00 mm solid above 29.60 mm wheel arch crown
W3_BOX_TOP_Z = 49.60                # 18.0 mm tall removable cargo box
W3_BOX_FLOOR_Z = 34.80              # Open interior bay: 29.6 x 96.0 x 14.8 mm

# Symmetric 4-corner 45-deg bevels clearing tight BRIO R110 curves
CORNER_CUT_OUTER = 62.5             # Leaves X in [-12.5, +12.5] flat buffer beam
CORNER_CUT_COPING = 63.3            # Matched bevel on flared top coping rim
CORNER_CUT_INNER = 62.5 - 2.0 * math.sqrt(2.0)  # 59.67 -> solid 2.0 mm diagonal walls!

# 4 corner locating bollards / underside sockets
BOLLARD_XS = (-12.6, 12.6)
BOLLARD_YS = (-43.0, 43.0)
BOLLARD_BASE_D = 4.40
BOLLARD_TOP_D = 3.40
BOLLARD_H = 2.00
SOCKET_D = 4.75
SOCKET_DEPTH = 2.30

# Coupler pivots
COUP_FRONT_PIVOT_Y = W3_Y_MAX - 3.5   # +46.5 mm
COUP_REAR_PIVOT_Y = W3_Y_MIN + 3.5    # -46.5 mm
DRAWBAR_PIVOT_DIST = 22.0             # Matches W1<->W2 wired drawbar pivot spacing


# =============================================================================
# GEOMETRY PRIMITIVES
# =============================================================================
def box(x0, x1, y0, y1, z0, z1):
    return m3d.Manifold.cube([x1 - x0, y1 - y0, z1 - z0], False).translate([x0, y0, z0])


def cyl_z(x, y, z0, z1, d, segs=48):
    return m3d.Manifold.cylinder(z1 - z0, d / 2.0, d / 2.0, segs, False).translate([x, y, z0])


def cone_z(x, y, z0, z1, d0, d1, segs=48):
    return m3d.Manifold.cylinder(z1 - z0, d0 / 2.0, d1 / 2.0, segs, False).translate([x, y, z0])


def cyl_x(x0, x1, y, z, d, segs=48):
    return (
        m3d.Manifold.cylinder(x1 - x0, d / 2.0, d / 2.0, segs, False)
        .rotate([0, 90, 0])
        .translate([x0, y, z])
    )


def cone_x(x0, x1, y, z, d0, d1, segs=36):
    return (
        m3d.Manifold.cylinder(x1 - x0, d0 / 2.0, d1 / 2.0, segs, False)
        .rotate([0, 90, 0])
        .translate([x0, y, z])
    )


def cyl_y(x, y0, y1, z, d, segs=40):
    return (
        m3d.Manifold.cylinder(y1 - y0, d / 2.0, d / 2.0, segs, False)
        .rotate([-90, 0, 0])
        .translate([x, y0, z])
    )


def extrude_z_poly(pts_xy, z0, z1):
    cs = m3d.CrossSection([np.array(pts_xy, dtype=np.float64)])
    return m3d.Manifold.extrude(cs, z1 - z0).translate([0, 0, z0])


def extrude_yz_along_x(pts_yz, x0, x1):
    """Watertight extrusion of a star-shaped 2D YZ polygon along [x0, x1]."""
    n = len(pts_yz)
    cy = sum(p[0] for p in pts_yz) / n
    cz = sum(p[1] for p in pts_yz) / n
    verts = (
        [[x0, cy, cz]]
        + [[x0, p[0], p[1]] for p in pts_yz]
        + [[x1, cy, cz]]
        + [[x1, p[0], p[1]] for p in pts_yz]
    )
    tris = []
    off = n + 1
    for i in range(n):
        ni = (i + 1) % n
        tris.append([0, 1 + i, 1 + ni])
        tris.append([off, off + 1 + ni, off + 1 + i])
        a0, b0 = 1 + i, 1 + ni
        a1, b1 = off + 1 + i, off + 1 + ni
        tris.append([a0, a1, b1])
        tris.append([a0, b1, b0])
    man = m3d.Manifold(
        m3d.Mesh(
            vert_properties=np.array(verts, dtype=np.float32),
            tri_verts=np.array(tris, dtype=np.uint32),
        )
    )
    if man.volume() < 0:
        tris = [[t[0], t[2], t[1]] for t in tris]
        man = m3d.Manifold(
            m3d.Mesh(
                vert_properties=np.array(verts, dtype=np.float32),
                tri_verts=np.array(tris, dtype=np.uint32),
            )
        )
    return man


def oct_prism_z(hw, hl, cut_val, z0, z1):
    """Symmetric chamfered rectangle: |X|<=hw, |Y|<=hl, |X|+|Y|<=cut_val."""
    dx = max(0.0, hw + hl - cut_val)
    pts = [
        ( hw - dx, -hl),
        ( hw,      -hl + dx),
        ( hw,       hl - dx),
        ( hw - dx,  hl),
        (-hw + dx,  hl),
        (-hw,       hl - dx),
        (-hw,      -hl + dx),
        (-hw + dx, -hl),
    ]
    return extrude_z_poly(pts, z0, z1)


def add_buffers(y_face, direction=1):
    """Sculpted classic European railway buffers matching W1/W2."""
    out = m3d.Manifold()
    for sx in (-10.5, 10.5):
        if direction > 0:
            stalk = cyl_y(sx, y_face - 0.5, y_face + 2.4, BUFFER_CENTER_Z, 3.2, 28)
            plate = cyl_y(sx, y_face + 2.1, y_face + 3.2, BUFFER_CENTER_Z, 6.2, 32)
        else:
            stalk = cyl_y(sx, y_face - 2.4, y_face + 0.5, BUFFER_CENTER_Z, 3.2, 28)
            plate = cyl_y(sx, y_face - 3.2, y_face - 2.1, BUFFER_CENTER_Z, 6.2, 32)
        out = out + stalk + plate
    return out


def make_clevis_cut(y_face, direction=-1, z_top_open=W3_DECK_Z):
    """Universal coupler clevis socket + Ø1.95 mm vertical filament pivot bore."""
    if direction < 0:
        y_slot0, y_slot1 = y_face - 1.0, y_face + 8.8
        y_piv = y_face + 3.5
        y_f0, y_f1 = y_face - 1.0, y_face + 2.0
    else:
        y_slot0, y_slot1 = y_face - 8.8, y_face + 1.0
        y_piv = y_face - 3.5
        y_f0, y_f1 = y_face - 2.0, y_face + 1.0

    slot = box(-6.4, 6.4, y_slot0, y_slot1, COUPLER_CENTER_Z - 2.9, COUPLER_CENTER_Z + 2.9)
    flare = box(-8.4, 8.4, y_f0, y_f1, COUPLER_CENTER_Z - 2.9, COUPLER_CENTER_Z + 2.9)
    pin_bore = cyl_z(0.0, y_piv, CHASSIS_BOTTOM_Z - 0.5, z_top_open + 0.5, FILAMENT_PIN_CHASSIS_D, 32)
    return slot + flare + pin_bore


def check_manifold(man, name):
    st = man.status()
    vol = man.volume()
    shells = len(man.decompose())
    assert st == m3d.Error.NoError, f"{name}: Manifold error {st}"
    assert vol > 10.0, f"{name}: Invalid volume {vol:.2f}"
    assert shells == 1, f"{name}: Expected 1 shell, got {shells}"
    return man


# =============================================================================
# REFERENCE BRIO 144 MM STRAIGHT TRACK (FOR ASSEMBLY VERIFICATION)
# =============================================================================
def build_ref_track_144():
    hw = TRACK_HALF_W
    ch = EDGE_CHAMFER
    g = GROOVE_CENTER_X
    gb = GROOVE_BOT_HALF
    gt = GROOVE_TOP_HALF
    gf = GROOVE_FLOOR_Z - TRACK_H
    sec = [
        (-hw, -TRACK_H), (hw, -TRACK_H), (hw, -ch), (hw - ch, 0.0),
        (g + gt, 0.0), (g + gb, gf), (g - gb, gf), (g - gt, 0.0),
        (-g + gt, 0.0), (-g + gb, gf), (-g - gb, gf), (-g - gt, 0.0),
        (-hw + ch, 0.0), (-hw, -ch),
    ]
    cs = m3d.CrossSection([np.array(sec, dtype=np.float64)])
    L = 144.0
    mat_pos = np.array([
        [1.0, 0.0,  0.0, 0.0],
        [0.0, 0.0, -1.0, L / 2.0],
        [0.0, 1.0,  0.0, TRACK_WOOD_TOP_Z],
    ], dtype=np.float64)
    body = m3d.Manifold.extrude(cs, L).transform(mat_pos)
    # Male peg at -Y end
    peg = (
        box(-PEG_NECK_W / 2.0, PEG_NECK_W / 2.0, -L / 2.0 - PEG_CENTER_D + 2.0, -L / 2.0 + 2.0, 0.0, TRACK_H)
        + cyl_z(0.0, -L / 2.0 - PEG_CENTER_D, 0.0, TRACK_H, PEG_HEAD_D, 40)
    )
    # Female socket at +Y end
    nw = SOCKET_NECK_W / 2.0
    cy = L / 2.0 - SOCKET_CENTER_D
    sock = (
        box(-nw, nw, cy, L / 2.0 + 1.5, -1.0, TRACK_H + 1.0)
        + cyl_z(0.0, cy, -1.0, TRACK_H + 1.0, SOCKET_BORE_D, 40)
    )
    return (body + peg) - sock


# =============================================================================
# WAGON 3 PARTS
# =============================================================================
def build_w3_lower_chassis():
    """Flatbed trailer chassis with engraved plank deck, 4 locating bollards, dual couplers & buffers."""
    main = oct_prism_z(W3_HALF_W, W3_Y_MAX, CORNER_CUT_OUTER, CHASSIS_BOTTOM_Z, W3_DECK_Z)
    buf_f = add_buffers(W3_Y_MAX, direction=+1)
    buf_r = add_buffers(W3_Y_MIN, direction=-1)

    # 4 chamfered corner locating bollards (drop straight into Cargo Box underside sockets)
    bollards = m3d.Manifold()
    for bx in BOLLARD_XS:
        for by in BOLLARD_YS:
            b_cyl = cyl_z(bx, by, W3_DECK_Z - 0.1, W3_DECK_Z + BOLLARD_H - 0.50, BOLLARD_BASE_D, 32)
            b_tip = cone_z(bx, by, W3_DECK_Z + BOLLARD_H - 0.50, W3_DECK_Z + BOLLARD_H, BOLLARD_BASE_D, BOLLARD_TOP_D, 32)
            bollards = bollards + b_cyl + b_tip

    body = main + buf_f + buf_r + bollards

    cuts = m3d.Manifold()
    # Subtle 0.45 mm recessed decorative side-frame panels between wheel arches
    cuts = cuts + box(-17.0, -16.35, -16.5, 16.5, 19.2, 29.60)
    cuts = cuts + box( 16.35, 17.0, -16.5, 16.5, 19.2, 29.60)

    # Free-rolling axle through-bores (Ø3.85 mm)
    cuts = cuts + cyl_x(-11.0, 11.0, W3_FRONT_AXLE_Y, AXLE_Z, CHASSIS_AXLE_BORE_D, 36)
    cuts = cuts + cyl_x(-11.0, 11.0, W3_REAR_AXLE_Y, AXLE_Z, CHASSIS_AXLE_BORE_D, 36)

    # Support-free 45-deg chamfered wheel arches (exact match with W2 Tender)
    for y_ax in (W3_FRONT_AXLE_Y, W3_REAR_AXLE_Y):
        arch_pts = [
            (y_ax - 10.5, 15.5),
            (y_ax + 10.5, 15.5),
            (y_ax + 10.5, 22.8),
            (y_ax +  3.7, 29.6),
            (y_ax -  3.7, 29.6),
            (y_ax - 10.5, 22.8),
        ]
        cuts = cuts + extrude_yz_along_x(arch_pts, -17.5, -10.0)
        cuts = cuts + extrude_yz_along_x(arch_pts,  10.0,  17.5)

    # Universal coupler clevis sockets at BOTH ends
    cuts = cuts + make_clevis_cut(W3_Y_MAX, direction=+1, z_top_open=W3_DECK_Z)
    cuts = cuts + make_clevis_cut(W3_Y_MIN, direction=-1, z_top_open=W3_DECK_Z)

    # Engraved flatbed plank deck grooves (0.40 mm deep x 0.60 mm wide every 8.0 mm, Y=-40..+40)
    for gy in range(-40, 41, 8):
        cuts = cuts + box(-15.2, 15.2, gy - 0.30, gy + 0.30, W3_DECK_Z - 0.40, W3_DECK_Z + 0.5)

    return check_manifold(body - cuts, "W3_Trailer_Lower_Chassis")


def build_w3_cargo_box():
    """Removable open-top Cargo Box (29.6 x 96.0 x 14.8 mm interior ≈ 42.1 cm^3)."""
    outer = oct_prism_z(W3_HALF_W, W3_Y_MAX, CORNER_CUT_OUTER, W3_DECK_Z, W3_BOX_TOP_Z)

    # Flared top coping rim with 45-deg support-free bottom bevel (Z = 47.2..47.8..49.6)
    cop_top = oct_prism_z(W3_HALF_W + 0.6, W3_Y_MAX + 0.4, CORNER_CUT_COPING, 47.80, W3_BOX_TOP_Z)
    # 45-deg sloped underside skirt by stacking a slight frustum via convex hull? Use 8-pt chamfered poly loft:
    cop_lo_pts = []
    cop_hi_pts = []
    for (hw, hl, cv) in (
        (W3_HALF_W,       W3_Y_MAX,       CORNER_CUT_OUTER),
        (W3_HALF_W + 0.6, W3_Y_MAX + 0.4, CORNER_CUT_COPING),
    ):
        dx = hw + hl - cv
        pts = [
            ( hw - dx, -hl), ( hw, -hl + dx), ( hw,  hl - dx), ( hw - dx,  hl),
            (-hw + dx,  hl), (-hw,  hl - dx), (-hw, -hl + dx), (-hw + dx, -hl),
        ]
        if hw == W3_HALF_W:
            cop_lo_pts = pts
        else:
            cop_hi_pts = pts
    v_cop = np.array(
        [[p[0], p[1], 47.20] for p in cop_lo_pts] + [[p[0], p[1], 47.80] for p in cop_hi_pts],
        dtype=np.float32,
    )
    t_cop = []
    for i in range(8):
        ni = (i + 1) % 8
        t_cop.append([i, ni, 8 + ni])
        t_cop.append([i, 8 + ni, 8 + i])
    # Fan caps
    for i in range(1, 7):
        t_cop.append([0, i + 1, i])
        t_cop.append([8, 8 + i, 8 + i + 1])
    cop_bevel = m3d.Manifold(m3d.Mesh(vert_properties=v_cop, tri_verts=np.asarray(t_cop, dtype=np.uint32)))

    # External vertical bracing stanchions (5 per side, 2 per end)
    stanchions = m3d.Manifold()
    for sy in (-36.0, -18.0, 0.0, 18.0, 36.0):
        stanchions = stanchions + box(-W3_HALF_W - 0.6, -W3_HALF_W + 0.2, sy - 0.8, sy + 0.8, W3_DECK_Z + 0.4, 48.0)
        stanchions = stanchions + box( W3_HALF_W - 0.2,  W3_HALF_W + 0.6, sy - 0.8, sy + 0.8, W3_DECK_Z + 0.4, 48.0)
    for sx in (-6.5, 6.5):
        stanchions = stanchions + box(sx - 0.8, sx + 0.8, -W3_Y_MAX - 0.6, -W3_Y_MAX + 0.2, W3_DECK_Z + 0.4, 48.0)
        stanchions = stanchions + box(sx - 0.8, sx + 0.8,  W3_Y_MAX - 0.2,  W3_Y_MAX + 0.6, W3_DECK_Z + 0.4, 48.0)

    shell = outer + cop_top + cop_bevel + stanchions

    # Hollow open-top cargo interior (solid 2.0 mm walls everywhere, 3.2 mm bottom floor)
    inner = oct_prism_z(W3_HALF_W - 2.0, W3_Y_MAX - 2.0, CORNER_CUT_INNER, W3_BOX_FLOOR_Z, W3_BOX_TOP_Z + 2.0)

    cuts = inner
    # Subtle 0.35 mm horizontal exterior plank grooves along side & end walls
    for gz in (37.6, 41.6, 45.6):
        cuts = cuts + (
            oct_prism_z(W3_HALF_W + 0.2, W3_Y_MAX + 0.2, CORNER_CUT_OUTER + 0.3, gz - 0.22, gz + 0.22)
            - oct_prism_z(W3_HALF_W - 0.35, W3_Y_MAX - 0.35, CORNER_CUT_OUTER - 0.50, gz - 0.4, gz + 0.4)
        )

    # 4 underside locating sockets matching chassis bollards (Ø4.75 x 2.30 mm, 0.90 mm closed floor above)
    for bx in BOLLARD_XS:
        for by in BOLLARD_YS:
            cuts = cuts + cyl_z(bx, by, W3_DECK_Z - 0.5, W3_DECK_Z + SOCKET_DEPTH, SOCKET_D, 32)
            cuts = cuts + cone_z(bx, by, W3_DECK_Z - 0.05, W3_DECK_Z + 0.40, SOCKET_D + 0.80, SOCKET_D, 32)

    # Subtle Ø4.5 x 1.0 mm filament-pin headroom relief recesses at Y = +/-46.5
    for py in (COUP_FRONT_PIVOT_Y, COUP_REAR_PIVOT_Y):
        cuts = cuts + cyl_z(0.0, py, W3_DECK_Z - 0.5, W3_DECK_Z + 0.80, 4.50, 28)

    return check_manifold(shell - cuts, "W3_Trailer_Cargo_Box")


def build_small_spoked_wheel(axle_y, side=1, name="Wheel"):
    """Exact Ø18.0 mm 5-spoke BRIO wheel matching W2 Tender, flush outer face for Z=0 print."""
    cx = side * GROOVE_CENTER_X
    x_in_tread = cx - side * (WHEEL_TREAD_W / 2.0)
    x_out_tread = cx + side * (WHEEL_TREAD_W / 2.0)
    x_hub_in = side * HUB_IN_X
    x_hub_out = x_out_tread

    lo_t, hi_t = min(x_in_tread, x_out_tread), max(x_in_tread, x_out_tread)
    lo_h, hi_h = min(x_hub_in, x_hub_out), max(x_hub_in, x_hub_out)

    disc = cyl_x(lo_t, hi_t, axle_y, AXLE_Z, WHEEL_D, 64)
    hub = cyl_x(lo_h, hi_h, axle_y, AXLE_Z, 6.8, 48)
    wheel = disc + hub

    spoke_r = WHEEL_D * 0.30
    spoke_holes = m3d.Manifold()
    for k in range(5):
        ang = math.radians(k * 72.0)
        sy = axle_y + spoke_r * math.cos(ang)
        sz = AXLE_Z + spoke_r * math.sin(ang)
        spoke_holes = spoke_holes + cyl_x(lo_t - 0.5, hi_t + 0.5, sy, sz, 2.6, 20)

    bore = cyl_x(lo_h - 0.5, hi_h + 0.5, axle_y, AXLE_Z, SMALL_WHEEL_BORE_D, 36)
    if side > 0:
        lead_in = cone_x(x_hub_in - 0.2, x_hub_in + 0.7, axle_y, AXLE_Z, SMALL_WHEEL_BORE_D + 0.70, SMALL_WHEEL_BORE_D, 36)
    else:
        lead_in = cone_x(x_hub_in - 0.7, x_hub_in + 0.2, axle_y, AXLE_Z, SMALL_WHEEL_BORE_D, SMALL_WHEEL_BORE_D + 0.70, 36)
    return check_manifold(wheel - spoke_holes - bore - lead_in, name)


def build_axle_pin(axle_y, name="Axle_Pin"):
    """Tapered Ø2.80 mm through-axle pin matching W1/W2."""
    shaft = cyl_x(-13.8, 13.8, axle_y, AXLE_Z, AXLE_PIN_D, 36)
    tip_l = cone_x(-14.6, -13.8, axle_y, AXLE_Z, AXLE_PIN_D - 0.65, AXLE_PIN_D, 36)
    tip_r = cone_x(13.8, 14.6, axle_y, AXLE_Z, AXLE_PIN_D, AXLE_PIN_D - 0.65, 36)
    return check_manifold(shaft + tip_l + tip_r, name)


def build_brio_magnet_coupler_adapter(y_piv, direction=-1, name="BRIO_Magnet_Adapter"):
    """Exact BRIO Ø10x3 mm magnet coupler adapter matching W2 Tender."""
    y_end = W3_Y_MAX if direction > 0 else W3_Y_MIN
    y_head = y_end + direction * 7.0
    z0 = COUPLER_CENTER_Z - 2.8
    z1 = COUPLER_CENTER_Z + 2.8

    pivot_eye = cyl_z(0.0, y_piv, z0, z1, 9.2, 36)
    if direction < 0:
        neck = box(-3.8, 3.8, y_head + 3.0, y_piv, z0, z1)
        cup = cyl_y(0.0, y_head, y_head + 4.8, COUPLER_CENTER_Z, 12.0, 40)
        mag_cut = cyl_y(0.0, y_head - 0.5, y_head + 3.2, COUPLER_CENTER_Z, 10.3, 40)
        push_cut = cyl_y(0.0, y_head - 0.5, y_head + 6.0, COUPLER_CENTER_Z, 4.2, 28)
    else:
        neck = box(-3.8, 3.8, y_piv, y_head - 3.0, z0, z1)
        cup = cyl_y(0.0, y_head - 4.8, y_head, COUPLER_CENTER_Z, 12.0, 40)
        mag_cut = cyl_y(0.0, y_head - 3.2, y_head + 0.5, COUPLER_CENTER_Z, 10.3, 40)
        push_cut = cyl_y(0.0, y_head - 6.0, y_head + 0.5, COUPLER_CENTER_Z, 4.2, 28)

    pin_cut = cyl_z(0.0, y_piv, z0 - 1.0, z1 + 1.0, FILAMENT_PIN_PIVOT_D, 32)
    return check_manifold((pivot_eye + neck + cup) - pin_cut - mag_cut - push_cut, name)


def build_rigid_drawbar():
    """Optional magnet-free 22.0 mm pivot-to-pivot rigid drawbar for chaining wagons."""
    y0 = -DRAWBAR_PIVOT_DIST / 2.0
    y1 = DRAWBAR_PIVOT_DIST / 2.0
    z0 = COUPLER_CENTER_Z - 2.40
    z1 = COUPLER_CENTER_Z + 2.40

    eye0 = cyl_z(0.0, y0, z0, z1, 9.2, 36)
    eye1 = cyl_z(0.0, y1, z0, z1, 9.2, 36)
    beam = box(-3.8, 3.8, y0, y1, z0, z1)
    cuts = (
        cyl_z(0.0, y0, z0 - 1.0, z1 + 1.0, FILAMENT_PIN_PIVOT_D, 32)
        + cyl_z(0.0, y1, z0 - 1.0, z1 + 1.0, FILAMENT_PIN_PIVOT_D, 32)
    )
    return check_manifold((eye0 + eye1 + beam) - cuts, "W3_Coupler_Rigid_Drawbar")


# =============================================================================
# EXPORT HELPERS (STL + MULTI-COLOR 3MF)
# =============================================================================
def mesh_to_arrays(man):
    mesh = man.to_mesh()
    verts = np.asarray(mesh.vert_properties, dtype=np.float64)[:, :3]
    tris = np.asarray(mesh.tri_verts, dtype=np.int32)
    return verts, tris


def write_stl(path, man):
    verts, tris = mesh_to_arrays(man)
    with open(path, "wb") as f:
        f.write(b"SmartRailway Cargo Trailer Wagon W3 (mm)".ljust(80, b"\x00"))
        f.write(struct.pack("<I", len(tris)))
        v0, v1, v2 = verts[tris[:, 0]], verts[tris[:, 1]], verts[tris[:, 2]]
        n = np.cross(v1 - v0, v2 - v0)
        nl = np.linalg.norm(n, axis=1, keepdims=True)
        nl[nl == 0] = 1.0
        n = n / nl
        rec_dtype = np.dtype([("n", "<f4", (3,)), ("v", "<f4", (3, 3)), ("attr", "<u2")])
        records = np.zeros(len(tris), dtype=rec_dtype)
        records["n"] = n.astype(np.float32)
        records["v"] = verts[tris].astype(np.float32)
        records.tofile(f)


PALETTE = {
    "wood":    ("#D8B480", "BRIO_Wood_Track"),
    "chassis": ("#B82626", "Steam_Red_Chassis"),
    "cargo":   ("#6B4E37", "Cargo_Box_Timber"),
    "coupler": ("#24282E", "Coupler_Black"),
    "metal":   ("#94A3B8", "Metal_Hardware"),
    "pin":     ("#475569", "Filament_Pin"),
}


def write_3mf(path, named_parts):
    mat_keys = list(PALETTE.keys())
    mat_idx = {k: i for i, k in enumerate(mat_keys)}
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">',
        '  <resources>',
        '    <basematerials id="1">',
    ]
    for k in mat_keys:
        hexcol, label = PALETTE[k]
        lines.append(f'      <base name="{label}" displaycolor="{hexcol}" />')
    lines.append('    </basematerials>')
    for idx, (name, verts, tris, color_key) in enumerate(named_parts, start=2):
        pidx = mat_idx.get(color_key, 1)
        lines.append(f'    <object id="{idx}" name="{name}" type="model" pid="1" pindex="{pidx}">')
        lines.append('      <mesh><vertices>')
        for v in verts:
            lines.append(f'        <vertex x="{v[0]:.4f}" y="{v[1]:.4f}" z="{v[2]:.4f}" />')
        lines.append('      </vertices><triangles>')
        for t in tris:
            lines.append(f'        <triangle v1="{t[0]}" v2="{t[1]}" v3="{t[2]}" />')
        lines.append('      </triangles></mesh></object>')
    lines.append('  </resources><build>')
    for idx in range(2, len(named_parts) + 2):
        lines.append(f'    <item objectid="{idx}" />')
    lines.append('  </build></model>')

    content_types = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
        '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />\n'
        '  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />\n'
        '</Types>\n'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
        '  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />\n'
        '</Relationships>\n'
    )
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", content_types)
        z.writestr("_rels/.rels", rels)
        z.writestr("3D/3dmodel.model", "\n".join(lines))


def lay_flat_on_z0(man, tx=0.0, ty=0.0):
    bb = man.bounding_box()
    cx = (bb[0] + bb[3]) / 2.0
    cy = (bb[1] + bb[4]) / 2.0
    return man.translate([tx - cx, ty - cy, -bb[2]])


def main():
    print("Building 3rd Non-Technical Cargo / Flatbed Trailer Wagon (W3) CAD...")

    w3_lower = build_w3_lower_chassis()
    w3_box = build_w3_cargo_box()
    w3_wheel_fl = build_small_spoked_wheel(W3_FRONT_AXLE_Y, -1, "W3_Trailer_Wheel_FL")
    w3_wheel_fr = build_small_spoked_wheel(W3_FRONT_AXLE_Y, +1, "W3_Trailer_Wheel_FR")
    w3_wheel_rl = build_small_spoked_wheel(W3_REAR_AXLE_Y, -1, "W3_Trailer_Wheel_RL")
    w3_wheel_rr = build_small_spoked_wheel(W3_REAR_AXLE_Y, +1, "W3_Trailer_Wheel_RR")
    w3_axle_f = build_axle_pin(W3_FRONT_AXLE_Y, "W3_Axle_Pin_F")
    w3_axle_r = build_axle_pin(W3_REAR_AXLE_Y, "W3_Axle_Pin_R")
    w3_mag_f = build_brio_magnet_coupler_adapter(COUP_FRONT_PIVOT_Y, +1, "W3_Coupler_BRIO_Magnet_F")
    w3_mag_r = build_brio_magnet_coupler_adapter(COUP_REAR_PIVOT_Y, -1, "W3_Coupler_BRIO_Magnet_R")
    w3_drawbar = build_rigid_drawbar()

    # Assembly mockups (not exported as print STLs)
    ref_track = build_ref_track_144()
    mock_mag_f = cyl_y(0.0, W3_Y_MAX + 4.0, W3_Y_MAX + 7.0, COUPLER_CENTER_Z, 10.0, 36)
    mock_mag_r = cyl_y(0.0, W3_Y_MIN - 7.0, W3_Y_MIN - 4.0, COUPLER_CENTER_Z, 10.0, 36)
    mock_pins = (
        cyl_z(0.0, COUP_FRONT_PIVOT_Y, CHASSIS_BOTTOM_Z + 0.2, W3_DECK_Z + 0.3, 1.75, 24)
        + cyl_z(0.0, COUP_REAR_PIVOT_Y, CHASSIS_BOTTOM_Z + 0.2, W3_DECK_Z + 0.3, 1.75, 24)
    )

    asm_parts = [
        ("W3_Trailer_Lower_Chassis", w3_lower,    "chassis"),
        ("W3_Trailer_Cargo_Box",     w3_box,      "cargo"),
        ("W3_Trailer_Wheel_FL",      w3_wheel_fl, "chassis"),
        ("W3_Trailer_Wheel_FR",      w3_wheel_fr, "chassis"),
        ("W3_Trailer_Wheel_RL",      w3_wheel_rl, "chassis"),
        ("W3_Trailer_Wheel_RR",      w3_wheel_rr, "chassis"),
        ("W3_Axle_Pin_F",            w3_axle_f,   "coupler"),
        ("W3_Axle_Pin_R",            w3_axle_r,   "coupler"),
        ("W3_Coupler_BRIO_Magnet_F", w3_mag_f,    "coupler"),
        ("W3_Coupler_BRIO_Magnet_R", w3_mag_r,    "coupler"),
    ]

    print("\n=== WATERTIGHTNESS & BOUNDING BOX VERIFICATION ===")
    for name, m, _ in asm_parts + [("W3_Coupler_Rigid_Drawbar", w3_drawbar, "coupler")]:
        bb = m.bounding_box()
        sz = (bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2])
        shells = len(m.decompose())
        print(
            f"  {name:26s}: {m.status().name:8s} shells={shells} vol={m.volume():8.1f} mm^3"
            f" | size=({sz[0]:5.1f} x {sz[1]:5.1f} x {sz[2]:5.1f}) | Z=[{bb[2]:5.2f}, {bb[5]:5.2f}]"
        )

    # Interior cargo bay volume measurement
    inner_cav = oct_prism_z(W3_HALF_W - 2.0, W3_Y_MAX - 2.0, CORNER_CUT_INNER, W3_BOX_FLOOR_Z, W3_BOX_TOP_Z)
    print(f"\n=== CARGO BAY CAPACITY ===")
    print(f"  Usable open-top interior volume: {inner_cav.volume() / 1000.0:.2f} cm^3 (29.6 x 96.0 x 14.8 mm)")

    all_wagon = w3_lower + w3_box + w3_wheel_fl + w3_wheel_fr + w3_wheel_rl + w3_wheel_rr + w3_axle_f + w3_axle_r + w3_mag_f + w3_mag_r
    checks = [
        ("Lower Chassis vs Cargo Box",     (w3_lower ^ w3_box).volume()),
        ("Lower Chassis vs Wheel FL",      (w3_lower ^ w3_wheel_fl).volume()),
        ("Lower Chassis vs Wheel FR",      (w3_lower ^ w3_wheel_fr).volume()),
        ("Lower Chassis vs Wheel RL",      (w3_lower ^ w3_wheel_rl).volume()),
        ("Lower Chassis vs Wheel RR",      (w3_lower ^ w3_wheel_rr).volume()),
        ("Lower Chassis vs Axle Pin F",    (w3_lower ^ w3_axle_f).volume()),
        ("Lower Chassis vs Axle Pin R",    (w3_lower ^ w3_axle_r).volume()),
        ("Wheels vs Axle Pin F",           ((w3_wheel_fl + w3_wheel_fr) ^ w3_axle_f).volume()),
        ("Wheels vs Axle Pin R",           ((w3_wheel_rl + w3_wheel_rr) ^ w3_axle_r).volume()),
        ("Lower Chassis vs Magnet Coup F", (w3_lower ^ w3_mag_f).volume()),
        ("Lower Chassis vs Magnet Coup R", (w3_lower ^ w3_mag_r).volume()),
        ("Magnet Coup F vs Magnet 10x3",   (w3_mag_f ^ mock_mag_f).volume()),
        ("Magnet Coup R vs Magnet 10x3",   (w3_mag_r ^ mock_mag_r).volume()),
        ("All Parts vs Filament Pins",     (all_wagon ^ mock_pins).volume()),
        ("All Wagon Parts vs BRIO Track",  (all_wagon ^ ref_track).volume()),
    ]

    print("\n=== 3D INTERFERENCE & CLEARANCE VERIFICATION ===")
    all_ok = True
    for label, iv in checks:
        ok = iv < 0.05
        if not ok:
            all_ok = False
        print(f"  {label:30s}: overlap = {iv:8.4f} mm^3  [{'PASS' if ok else 'COLLISION!'}]")

    lower_bb = w3_lower.bounding_box()
    box_bb = w3_box.bounding_box()
    whl_bb = w3_wheel_fl.bounding_box()
    sagitta_r650 = ((W3_FRONT_AXLE_Y - W3_REAR_AXLE_Y) ** 2) / (8.0 * 650.0)
    print("\n=== KEY TRACK & ENVELOPE CLEARANCES ===")
    print(f"  Wheel bottom Z       : {whl_bb[2]:.2f} mm (groove floor Z={GROOVE_FLOOR_Z:.2f})")
    print(f"  Chassis belly Z      : {lower_bb[2]:.2f} mm (+{lower_bb[2]-TRACK_WOOD_TOP_Z:.2f} mm vs wood, +{lower_bb[2]-TRACK_BUMP_TOP_Z:.2f} mm vs bump)")
    print(f"  R650 ramp sagitta    : {sagitta_r650:.2f} mm (remaining clearance vs wood: +{lower_bb[2]-TRACK_WOOD_TOP_Z-sagitta_r650:.2f} mm)")
    print(f"  Flatbed deck top Z   : {W3_DECK_Z:.2f} mm ({W3_DECK_Z-TRACK_WOOD_TOP_Z:.2f} mm above wood)")
    print(f"  Cargo Box peak Z     : {box_bb[5]:.2f} mm ({box_bb[5]-TRACK_WOOD_TOP_Z:.2f} mm above wood | W2 coal Z=61.56, W1 chimney Z=74.36)")
    print(f"  OVERALL CHECK        : {'ALL PASS (ZERO INTERFERENCE!)' if all_ok else 'NEEDS ADJUSTMENT'}")
    assert all_ok, "Interference detected in W3 Cargo Trailer Wagon!"

    # Clear old STLs and export print-oriented STLs (wheels inner-hub-down!)
    for old_f in STL_DIR.glob("*.stl"):
        old_f.unlink()

    plate_1_red = [
        ("W3_Trailer_Lower_Chassis", lay_flat_on_z0(w3_lower, -18.0, 0.0), "chassis"),
        ("W3_Trailer_Wheel_FL",      lay_flat_on_z0(w3_wheel_fl.rotate([0,  90, 0]), 22.0,  34.0), "chassis"),
        ("W3_Trailer_Wheel_FR",      lay_flat_on_z0(w3_wheel_fr.rotate([0, -90, 0]), 22.0,  11.0), "chassis"),
        ("W3_Trailer_Wheel_RL",      lay_flat_on_z0(w3_wheel_rl.rotate([0,  90, 0]), 22.0, -12.0), "chassis"),
        ("W3_Trailer_Wheel_RR",      lay_flat_on_z0(w3_wheel_rr.rotate([0, -90, 0]), 22.0, -35.0), "chassis"),
    ]

    plate_2_body = [
        ("W3_Trailer_Cargo_Box",     lay_flat_on_z0(w3_box, -20.0, 0.0), "cargo"),
        ("W3_Axle_Pin_F",            lay_flat_on_z0(w3_axle_f, 22.0,  38.0), "coupler"),
        ("W3_Axle_Pin_R",            lay_flat_on_z0(w3_axle_r, 22.0,  26.0), "coupler"),
        ("W3_Coupler_BRIO_Magnet_F", lay_flat_on_z0(w3_mag_f,  22.0,   6.0), "coupler"),
        ("W3_Coupler_BRIO_Magnet_R", lay_flat_on_z0(w3_mag_r,  22.0, -16.0), "coupler"),
        ("W3_Coupler_Rigid_Drawbar", lay_flat_on_z0(w3_drawbar, 22.0, -40.0), "coupler"),
    ]

    plate_all = [
        ("W3_Trailer_Lower_Chassis", lay_flat_on_z0(w3_lower, -44.0,   0.0), "chassis"),
        ("W3_Trailer_Cargo_Box",     lay_flat_on_z0(w3_box,     0.0,   0.0), "cargo"),
        ("W3_Trailer_Wheel_FL",      lay_flat_on_z0(w3_wheel_fl.rotate([0,  90, 0]), 40.0,  36.0), "chassis"),
        ("W3_Trailer_Wheel_FR",      lay_flat_on_z0(w3_wheel_fr.rotate([0, -90, 0]), 40.0,  12.0), "chassis"),
        ("W3_Trailer_Wheel_RL",      lay_flat_on_z0(w3_wheel_rl.rotate([0,  90, 0]), 40.0, -12.0), "chassis"),
        ("W3_Trailer_Wheel_RR",      lay_flat_on_z0(w3_wheel_rr.rotate([0, -90, 0]), 40.0, -36.0), "chassis"),
        ("W3_Axle_Pin_F",            lay_flat_on_z0(w3_axle_f, 70.0,  38.0), "coupler"),
        ("W3_Axle_Pin_R",            lay_flat_on_z0(w3_axle_r, 70.0,  26.0), "coupler"),
        ("W3_Coupler_BRIO_Magnet_F", lay_flat_on_z0(w3_mag_f,  70.0,   6.0), "coupler"),
        ("W3_Coupler_BRIO_Magnet_R", lay_flat_on_z0(w3_mag_r,  70.0, -16.0), "coupler"),
        ("W3_Coupler_Rigid_Drawbar", lay_flat_on_z0(w3_drawbar, 70.0, -40.0), "coupler"),
    ]

    for name, m, _ in plate_all:
        write_stl(STL_DIR / f"{name}.stl", m)

    for fname, p_items in (
        ("cargo_wagon_plate_1_red_chassis_wheels.3mf", plate_1_red),
        ("cargo_wagon_plate_2_body_axles_couplers.3mf", plate_2_body),
        ("cargo_wagon_print_plate_all.3mf", plate_all),
    ):
        items_3mf = [(name, *mesh_to_arrays(m), col) for name, m, col in p_items]
        write_3mf(SCRIPT_DIR / fname, items_3mf)
        print(f"Exported print plate: {SCRIPT_DIR / fname}")

    asm_items = [("Ref_BRIO_Track_144mm", *mesh_to_arrays(ref_track), "wood")]
    for name, m, col in asm_parts:
        asm_items.append((name, *mesh_to_arrays(m), col))
    asm_items.append(("Mock_BRIO_Magnet_F", *mesh_to_arrays(mock_mag_f), "metal"))
    asm_items.append(("Mock_BRIO_Magnet_R", *mesh_to_arrays(mock_mag_r), "metal"))
    asm_items.append(("Mock_Filament_Pins", *mesh_to_arrays(mock_pins), "pin"))
    write_3mf(SCRIPT_DIR / "cargo_wagon_assembly_on_track.3mf", asm_items)
    print(f"Exported assembly:    {SCRIPT_DIR / 'cargo_wagon_assembly_on_track.3mf'}")


if __name__ == "__main__":
    main()
