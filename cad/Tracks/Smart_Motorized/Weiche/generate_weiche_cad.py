"""
Smart Railway Control Center - Parametric Motorized BRIO Weiche CAD Generator (ESP8266 + SG90 + WLED)

Generates 3D-printable multi-part CAD models for BOTH Right-Hand (Weiche_Rechts) and
Left-Hand (Weiche_Links) motorized BRIO switches using exact verified BRIO track geometry:
  - Track width:          40.00 mm (X in [-20.0, +20.0], 1.06 mm 45-deg edge chamfers)
  - Track height:         12.00 mm (Z in [0.0, 12.0], flush on table Z = 0.0)
  - Flared wheel grooves: centered at +/-12.85 mm, floor Z = 9.10 mm, 4.75 -> 6.75 mm width
  - Female socket:        Ø13.00 mm bore at d = 11.50 mm, 7.30 mm neck + 45-deg mouth chamfer
  - Male peg:             Ø12.00 mm head at d = 12.00 mm, 6.00 mm neck (18.0 mm total protrusion)
  - Switch geometry:      144.0 mm straight + R=182.0 mm 45-deg diverging branch (standard BRIO!)
  - Actuation:            Dual synchronized pivoting switch blades (Y_piv=74mm, -8.20 deg throw)
                          linked via hidden under-track Tie-Bar + Scotch-Yoke to an SG90 micro servo
  - 2-Story Stellwerk:    Compact 33.0 x 45.0 mm two-story German signal box
                          (Weichenwärter-Stellwerk, wall Z=44mm, gable peak Z=56mm)
                          housing a true-size SG90/MG90S servo + cable bend loop,
                          vertical Wemos D1 Mini ESP8266 + DuPont jumper headroom,
                          and horizontal 470uF cap inside!
  - Flush Table Fit:      Recessed Z=0.75..2.35 mm bottom cover with M2 bottom
                          counterbores so neither plate nor screw heads protrude below Z=0.0!
  - Opposite Micro-Ampel: Petite 2x WS2812B WLED railway signal (12.8 x 7.5 x 46.2 mm total height)
                          mounted on the opposite side of the track via a hidden underside wire channel
  - Bonus utility:        Double-Female (FF) and Double-Male (MM) BRIO track polarity adapters

Run with:
    python cad/generate_weiche_cad.py
"""

import math
import pathlib
import struct
import zipfile
import numpy as np
import manifold3d as m3d

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
OUT_3MF_DIR = SCRIPT_DIR
STL_DIR = SCRIPT_DIR / "stl"
OUT_3MF_DIR.mkdir(exist_ok=True)
STL_DIR.mkdir(parents=True, exist_ok=True)

# =============================================================================
# VERIFIED EXACT BRIO WOODEN RAILWAY DIMENSIONS (mm)
# =============================================================================
TRACK_W = 40.00
TRACK_HALF_W = TRACK_W / 2.0      # 20.00 mm
TRACK_H = 12.00
EDGE_CHAMFER = 1.06
GROOVE_CENTER_X = 12.85
GROOVE_FLOOR_Z = 9.10
GROOVE_BOT_HALF = 4.75 / 2.0      # 2.375 mm
GROOVE_TOP_HALF = 6.75 / 2.0      # 3.375 mm

SOCKET_BORE_D = 13.00
SOCKET_CENTER_D = 11.50
SOCKET_NECK_W = 7.30

PEG_HEAD_D = 12.00
PEG_CENTER_D = 12.00
PEG_NECK_W = 6.00

SWITCH_STRAIGHT_LEN = 144.00
SWITCH_CURVE_R = 182.00
SWITCH_CURVE_DEG = 45.00

# =============================================================================
# BLADES, LINKAGE, 1-FLOOR COTTAGE & OPPOSITE-SIDE MICRO-AMPEL
# =============================================================================
BLADE_Y_TIP = 28.00
BLADE_Y_PIV = 74.00
BLADE_Y_PIN = 44.00
BLADE_SWING_DEG = -8.20
BLADE_Z_BOT = 9.15
BLADE_DECK_BOT_Z = 6.00
RECESS_BOT_Z = 2.40

_th_pL = math.asin(BLADE_Y_PIV / (SWITCH_CURVE_R + GROOVE_CENTER_X + GROOVE_TOP_HALF))
_th_pR = math.asin(BLADE_Y_PIV / (SWITCH_CURVE_R - GROOVE_CENTER_X + GROOVE_TOP_HALF))
BLADE_L_STR_X = -GROOVE_CENTER_X + GROOVE_TOP_HALF   # -9.475 mm
BLADE_R_STR_X =  GROOVE_CENTER_X + GROOVE_TOP_HALF   # +16.225 mm
BLADE_L_PIV_X = (BLADE_L_STR_X + (SWITCH_CURVE_R - (SWITCH_CURVE_R + GROOVE_CENTER_X + GROOVE_TOP_HALF) * math.cos(_th_pL))) / 2.0
BLADE_R_PIV_X = (BLADE_R_STR_X + (SWITCH_CURVE_R - (SWITCH_CURVE_R - GROOVE_CENTER_X + GROOVE_TOP_HALF) * math.cos(_th_pR))) / 2.0

BLADE_L_PIN0_X = -8.20
BLADE_R_PIN0_X = 17.85

# 2-Story German Stellwerk Signal Box (33.0 x 45.0 mm, walls Z=44.0, peak Z=56.0!)
BOX_X0 = -61.0
BOX_X1 = -28.0                    # +8.0mm outside -20mm track, +9.7mm clear of 36.6mm loco!
BOX_Y0 = 25.0
BOX_Y1 = 70.0
BOX_Z1 = 44.0
BOX_WALL = 2.3

# SG90 Servo (spline down on right half of 2-story Stellwerk)
SERVO_X = -39.0
SERVO_Y = 51.0
SERVO_SHELF_Z = 18.50             # Ears Z=18.5..21.0, body Z=14.2..36.9 (full wire headroom below Z=44..56 roof!)
TIE_BAR_Y_CENTER = 44.36
HORN_R = SERVO_Y - TIE_BAR_Y_CENTER   # 6.64 mm

ROOF_CENTER_X = (BOX_X0 + BOX_X1) / 2.0   # -44.5 mm
ROOF_EAVE_X0 = BOX_X0 - 2.0               # -63.0 mm
ROOF_EAVE_X1 = BOX_X1 + 2.0               # -26.0 mm
ROOF_PEAK_Z = 56.0

# Opposite-Side Micro-Ampel (+X side on Right Switch, thicker opaque housing & stem!)
MAST_X_CENTER = 37.0
MAST_BACK_Y = 31.5
LED_STRIP_W = 10.6


# =============================================================================
# GEOMETRY HELPERS
# =============================================================================
def box(x0, x1, y0, y1, z0, z1):
    return m3d.Manifold.cube([x1 - x0, y1 - y0, z1 - z0], False).translate([x0, y0, z0])


def cyl_z(x, y, z0, z1, d, segs=48):
    return m3d.Manifold.cylinder(z1 - z0, d / 2.0, d / 2.0, segs, False).translate([x, y, z0])


def cyl_x(x0, x1, y, z, d, segs=36):
    return (
        m3d.Manifold.cylinder(x1 - x0, d / 2.0, d / 2.0, segs, False)
        .rotate([0, 90, 0])
        .translate([x0, y, z])
    )


def cyl_y(x, y0, y1, z, d, segs=48):
    return (
        m3d.Manifold.cylinder(y1 - y0, d / 2.0, d / 2.0, segs, False)
        .rotate([-90, 0, 0])
        .translate([x, y0, z])
    )


def rot_pt(x, y, px, py, deg):
    a = math.radians(deg)
    dx, dy = x - px, y - py
    return px + dx * math.cos(a) - dy * math.sin(a), py + dx * math.sin(a) + dy * math.cos(a)


def extrude_z_poly(pts_xy, z0, z1):
    cs = m3d.CrossSection([np.array(pts_xy, dtype=np.float64)])
    return m3d.Manifold.extrude(cs, z1 - z0).translate([0, 0, z0])


def loft_section_along_arc(sec_pts_uz, radius, deg_start, deg_end, segs=56):
    n_pts = len(sec_pts_uz)
    thetas = np.linspace(math.radians(deg_start), math.radians(deg_end), segs + 1)

    verts = []
    for th in thetas:
        cx = radius * (1.0 - math.cos(th))
        cy = radius * math.sin(th)
        nx, ny = math.cos(th), -math.sin(th)
        for u, z in sec_pts_uz:
            verts.append([cx + u * nx, cy + u * ny, z])

    cap_tris_2d = m3d.triangulate([np.array(sec_pts_uz, dtype=np.float64)])

    tris = []
    for s in range(segs):
        b0 = s * n_pts
        b1 = (s + 1) * n_pts
        for i in range(n_pts):
            ni = (i + 1) % n_pts
            p00, p01 = b0 + i, b0 + ni
            p10, p11 = b1 + i, b1 + ni
            tris.append([p00, p10, p11])
            tris.append([p00, p11, p01])

    for a, b, c in cap_tris_2d:
        tris.append([int(a), int(b), int(c)])
    end_off = segs * n_pts
    for a, b, c in cap_tris_2d:
        tris.append([end_off + int(a), end_off + int(c), end_off + int(b)])

    mesh = m3d.Mesh(
        vert_properties=np.array(verts, dtype=np.float32),
        tri_verts=np.array(tris, dtype=np.uint32),
    )
    man = m3d.Manifold(mesh)
    if man.volume() < 0:
        tris_flipped = np.array(tris, dtype=np.uint32)[:, [0, 2, 1]]
        man = m3d.Manifold(m3d.Mesh(vert_properties=np.array(verts, dtype=np.float32), tri_verts=tris_flipped))
    return man


def loft_section_along_y(sec_pts_uz, y0, y1):
    verts = []
    for y in (y0, y1):
        for u, z in sec_pts_uz:
            verts.append([u, y, z])
    n_pts = len(sec_pts_uz)
    cap_tris_2d = m3d.triangulate([np.array(sec_pts_uz, dtype=np.float64)])
    tris = []
    for i in range(n_pts):
        ni = (i + 1) % n_pts
        p00, p01 = i, ni
        p10, p11 = n_pts + i, n_pts + ni
        tris.append([p00, p10, p11])
        tris.append([p00, p11, p01])
    for a, b, c in cap_tris_2d:
        tris.append([int(a), int(b), int(c)])
    for a, b, c in cap_tris_2d:
        tris.append([n_pts + int(a), n_pts + int(c), n_pts + int(b)])
    man = m3d.Manifold(m3d.Mesh(vert_properties=np.array(verts, dtype=np.float32), tri_verts=np.array(tris, dtype=np.uint32)))
    if man.volume() < 0:
        tris_f = np.array(tris, dtype=np.uint32)[:, [0, 2, 1]]
        man = m3d.Manifold(m3d.Mesh(vert_properties=np.array(verts, dtype=np.float32), tri_verts=tris_f))
    return man


def loft_section_along_x(sec_pts_yz, x0, x1):
    verts = []
    for x in (x0, x1):
        for y, z in sec_pts_yz:
            verts.append([x, y, z])
    n_pts = len(sec_pts_yz)
    cap_tris_2d = m3d.triangulate([np.array(sec_pts_yz, dtype=np.float64)])
    tris = []
    for i in range(n_pts):
        ni = (i + 1) % n_pts
        p00, p01 = i, ni
        p10, p11 = n_pts + i, n_pts + ni
        tris.append([p00, p10, p11])
        tris.append([p00, p11, p01])
    for a, b, c in cap_tris_2d:
        tris.append([int(a), int(b), int(c)])
    for a, b, c in cap_tris_2d:
        tris.append([n_pts + int(a), n_pts + int(c), n_pts + int(b)])
    man = m3d.Manifold(m3d.Mesh(vert_properties=np.array(verts, dtype=np.float32), tri_verts=np.array(tris, dtype=np.uint32)))
    if man.volume() < 0:
        tris_f = np.array(tris, dtype=np.uint32)[:, [0, 2, 1]]
        man = m3d.Manifold(m3d.Mesh(vert_properties=np.array(verts, dtype=np.float32), tri_verts=tris_f))
    return man


BRIO_SOLID_PROFILE_UZ = [
    (-TRACK_HALF_W + EDGE_CHAMFER, 0.0),
    ( TRACK_HALF_W - EDGE_CHAMFER, 0.0),
    ( TRACK_HALF_W, EDGE_CHAMFER),
    ( TRACK_HALF_W, TRACK_H - EDGE_CHAMFER),
    ( TRACK_HALF_W - EDGE_CHAMFER, TRACK_H),
    (-TRACK_HALF_W + EDGE_CHAMFER, TRACK_H),
    (-TRACK_HALF_W, TRACK_H - EDGE_CHAMFER),
    (-TRACK_HALF_W, EDGE_CHAMFER),
]

BRIO_GROOVE_L_UZ = [
    (-GROOVE_CENTER_X - GROOVE_BOT_HALF, GROOVE_FLOOR_Z),
    (-GROOVE_CENTER_X + GROOVE_BOT_HALF, GROOVE_FLOOR_Z),
    (-GROOVE_CENTER_X + GROOVE_TOP_HALF, TRACK_H),
    (-GROOVE_CENTER_X + GROOVE_TOP_HALF, TRACK_H + 1.2),
    (-GROOVE_CENTER_X - GROOVE_TOP_HALF, TRACK_H + 1.2),
    (-GROOVE_CENTER_X - GROOVE_TOP_HALF, TRACK_H),
]

BRIO_GROOVE_R_UZ = [
    (GROOVE_CENTER_X - GROOVE_BOT_HALF, GROOVE_FLOOR_Z),
    (GROOVE_CENTER_X + GROOVE_BOT_HALF, GROOVE_FLOOR_Z),
    (GROOVE_CENTER_X + GROOVE_TOP_HALF, TRACK_H),
    (GROOVE_CENTER_X + GROOVE_TOP_HALF, TRACK_H + 1.2),
    (GROOVE_CENTER_X - GROOVE_TOP_HALF, TRACK_H + 1.2),
    (GROOVE_CENTER_X - GROOVE_TOP_HALF, TRACK_H),
]


def make_female_socket_cut(z0=-0.5, z1=TRACK_H + 0.5):
    bore = cyl_z(0.0, SOCKET_CENTER_D, z0, z1, SOCKET_BORE_D, 48)
    neck = box(-SOCKET_NECK_W / 2.0, SOCKET_NECK_W / 2.0, -0.5, SOCKET_CENTER_D, z0, z1)
    flare = extrude_z_poly(
        [(-5.25, -0.5), (5.25, -0.5), (SOCKET_NECK_W / 2.0, 2.0), (-SOCKET_NECK_W / 2.0, 2.0)],
        z0,
        z1,
    )
    return bore + neck + flare


def make_male_peg(z_bot=0.0, z_top=TRACK_H, inset_bevel=0.35):
    neck_h = box(-PEG_NECK_W / 2.0, PEG_NECK_W / 2.0, -1.2, PEG_CENTER_D, z_bot + inset_bevel, z_top - inset_bevel)
    head_m = cyl_z(0.0, PEG_CENTER_D, z_bot + inset_bevel, z_top - inset_bevel, PEG_HEAD_D, 48)
    neck_in = box(-PEG_NECK_W / 2.0 + inset_bevel, PEG_NECK_W / 2.0 - inset_bevel, -1.2, PEG_CENTER_D, z_bot, z_top)
    head_in = cyl_z(0.0, PEG_CENTER_D, z_bot, z_top, PEG_HEAD_D - 2.0 * inset_bevel, 48)
    return (neck_h + head_m + neck_in + head_in) - box(-15, 15, -5.0, -0.6, -1.0, TRACK_H + 1.0)


# =============================================================================
# EXACT SWITCH BLADES + SWEPT POCKETS
# =============================================================================
def _blade_outline_xy(side, xy_margin=0.0):
    if side == "L":
        str_wall_x = BLADE_L_STR_X
        r_div_wall = SWITCH_CURVE_R + GROOVE_CENTER_X + GROOVE_TOP_HALF
        px, py = BLADE_L_PIV_X, BLADE_Y_PIV
        r_heel = 3.20
    else:
        str_wall_x = BLADE_R_STR_X
        r_div_wall = SWITCH_CURVE_R - GROOVE_CENTER_X + GROOVE_TOP_HALF
        px, py = BLADE_R_PIV_X, BLADE_Y_PIV
        r_heel = 4.20

    ys = np.linspace(BLADE_Y_TIP, BLADE_Y_PIV - 2.5, 22)
    left_pts = [(str_wall_x - xy_margin, float(y)) for y in ys]
    right_pts = []
    for y in reversed(ys):
        th = math.asin(float(y) / r_div_wall)
        dx = SWITCH_CURVE_R - r_div_wall * math.cos(th)
        rx, ry = rot_pt(dx, float(y), px, py, -BLADE_SWING_DEG)
        right_pts.append((rx + xy_margin, ry))

    tip_r_x, _ = right_pts[-1]
    tip_cx = (left_pts[0][0] + tip_r_x) / 2.0
    tip_rad = max(0.8, (tip_r_x - left_pts[0][0]) / 2.0)
    tip_arc = []
    for k in range(1, 8):
        ang = math.pi + math.pi * k / 8.0
        tip_arc.append((tip_cx + tip_rad * math.cos(ang), BLADE_Y_TIP + tip_rad * math.sin(ang)))

    heel_arc = []
    for k in range(0, 13):
        ang = math.pi * k / 12.0
        heel_arc.append((px + (r_heel + xy_margin) * math.cos(ang), py + (r_heel + xy_margin) * math.sin(ang)))

    return list(reversed(left_pts)) + tip_arc + list(reversed(right_pts)) + heel_arc


def build_blade(side, angle_deg=0.0):
    px = BLADE_L_PIV_X if side == "L" else BLADE_R_PIV_X
    pin_x0 = BLADE_L_PIN0_X if side == "L" else BLADE_R_PIN0_X

    body = extrude_z_poly(_blade_outline_xy(side, xy_margin=0.0), BLADE_Z_BOT, TRACK_H)
    piv_post = cyl_z(px, BLADE_Y_PIV, 2.95, BLADE_Z_BOT + 0.5, 4.45, 36)
    piv_pilot = cyl_z(px, BLADE_Y_PIV, 2.50, 9.50, 1.75, 24)
    drive_pin = cyl_z(pin_x0, BLADE_Y_PIN, 2.75, BLADE_Z_BOT + 0.5, 2.95, 32)
    blade = (body + piv_post + drive_pin) - piv_pilot

    if abs(angle_deg) > 1e-6:
        blade = blade.translate([-px, -BLADE_Y_PIV, 0]).rotate([0, 0, angle_deg]).translate([px, BLADE_Y_PIV, 0])
    return blade


def build_swept_blade_pockets():
    pocket = m3d.Manifold()
    angles = np.linspace(0.0, BLADE_SWING_DEG, 11)
    for side in ("L", "R"):
        px = BLADE_L_PIV_X if side == "L" else BLADE_R_PIV_X
        poly = _blade_outline_xy(side, xy_margin=0.38)
        base = extrude_z_poly(poly, GROOVE_FLOOR_Z, TRACK_H + 1.2)
        for ang in angles:
            pocket = pocket + base.translate([-px, -BLADE_Y_PIV, 0]).rotate([0, 0, float(ang)]).translate([px, BLADE_Y_PIV, 0])
        pocket = pocket + cyl_z(px, BLADE_Y_PIV, RECESS_BOT_Z - 0.5, GROOVE_FLOOR_Z + 0.5, 4.90, 36)
        pin_x0 = BLADE_L_PIN0_X if side == "L" else BLADE_R_PIN0_X
        for ang in angles:
            rx, ry = rot_pt(pin_x0, BLADE_Y_PIN, px, BLADE_Y_PIV, float(ang))
            pocket = pocket + cyl_z(rx, ry, RECESS_BOT_Z - 0.5, GROOVE_FLOOR_Z + 0.5, 3.65, 28)
    return pocket


# =============================================================================
# MAIN SWITCH BODY (BRIO TRACK + 1-FLOOR COTTAGE + OPPOSITE MICRO-AMPEL PEDESTAL)
# =============================================================================
def build_weiche_main_body():
    # 1. Exact BRIO Solid Track Base (Straight 144mm + Diverging R=182mm 45-deg + Male Pegs)
    solid_str = loft_section_along_y(BRIO_SOLID_PROFILE_UZ, 0.0, SWITCH_STRAIGHT_LEN)
    solid_div = loft_section_along_arc(BRIO_SOLID_PROFILE_UZ, SWITCH_CURVE_R, 0.0, SWITCH_CURVE_DEG, 56)
    peg_str = make_male_peg().translate([0.0, SWITCH_STRAIGHT_LEN, 0.0])
    th45 = math.radians(SWITCH_CURVE_DEG)
    ex = SWITCH_CURVE_R * (1.0 - math.cos(th45))
    ey = SWITCH_CURVE_R * math.sin(th45)
    peg_div = make_male_peg().rotate([0, 0, -SWITCH_CURVE_DEG]).translate([ex, ey, 0.0])

    track_solid = solid_str + solid_div + peg_str + peg_div

    # 2. Cut Wheel Grooves + Female Socket + Blade Pockets + Under-Track Channels
    gr_str = loft_section_along_y(BRIO_GROOVE_L_UZ, -1.0, SWITCH_STRAIGHT_LEN + 1.0) + \
             loft_section_along_y(BRIO_GROOVE_R_UZ, -1.0, SWITCH_STRAIGHT_LEN + 1.0)
    gr_div = loft_section_along_arc(BRIO_GROOVE_L_UZ, SWITCH_CURVE_R, -0.5, SWITCH_CURVE_DEG + 0.5, 56) + \
             loft_section_along_arc(BRIO_GROOVE_R_UZ, SWITCH_CURVE_R, -0.5, SWITCH_CURVE_DEG + 0.5, 56)

    socket_cut = make_female_socket_cut()
    blade_pockets = build_swept_blade_pockets()

    # Under-track Tie-Bar channel + Pivot recess + Underside Wire Tunnel to Opposite-Side Micro-Ampel!
    tie_channel = box(-47.5, 22.0, 38.4, 50.4, -0.5, BLADE_DECK_BOT_Z)
    piv_recess = box(-11.0, 26.5, 68.0, 80.0, -0.5, BLADE_DECK_BOT_Z)
    ampel_wire_ch = box(-31.5, MAST_X_CENTER + 2.0, 25.5, 29.5, -0.5, 4.2)
    cover_pocket = (
        box(-49.0, 25.5, 36.4, 52.4, -0.5, RECESS_BOT_Z)
        + box(-13.0, 28.5, 66.0, 82.0, -0.5, RECESS_BOT_Z)
        + box(17.0, 26.0, 50.0, 68.0, -0.5, RECESS_BOT_Z)
        + box(-49.0, -29.5, 27.5, 57.2, -0.5, RECESS_BOT_Z)
        + box(-31.5, MAST_X_CENTER + 2.8, 24.3, 30.7, -0.5, RECESS_BOT_Z)
        + cyl_z(21.5, 58.0, RECESS_BOT_Z - 0.2, 7.5, 1.75, 20)
    )

    # 3. Slim Low-Profile Apron + 1-Floor Miniature Switchman's Cottage (33.0 x 45.0 x 28.0 mm)
    apron = box(BOX_X1 - 0.5, -18.5, 28.0, 66.0, 0.0, 6.5)
    cottage_outer = box(BOX_X0, BOX_X1, BOX_Y0, BOX_Y1, 0.0, BOX_Z1)
    plinth = box(BOX_X0 - 0.45, BOX_X1 + 0.45, BOX_Y0 - 0.45, BOX_Y1 + 0.45, 0.0, 2.4) - \
             box(BOX_X1 - 0.5, BOX_X1 + 1.0, 27.5, 66.5, -0.5, 3.0)

    # Cozy 2-story Stellwerk miniature divided windows (0.6mm deep) on outer -X wall and front -Y wall
    windows = m3d.Manifold()
    for z0 in (12.0, 27.0):
        for wy in (35.0, 52.0):
            windows = windows + box(BOX_X0 - 0.5, BOX_X0 + 0.6, wy, wy + 3.4, z0, z0 + 3.8) + \
                      box(BOX_X0 - 0.5, BOX_X0 + 0.6, wy + 4.4, wy + 7.8, z0, z0 + 3.8) + \
                      box(BOX_X0 - 0.5, BOX_X0 + 0.6, wy, wy + 3.4, z0 + 4.8, z0 + 8.6) + \
                      box(BOX_X0 - 0.5, BOX_X0 + 0.6, wy + 4.4, wy + 7.8, z0 + 4.8, z0 + 8.6)
        windows = windows + box(-51.5, -48.0, BOX_Y0 - 0.5, BOX_Y0 + 0.6, z0, z0 + 3.8) + \
                  box(-47.0, -43.5, BOX_Y0 - 0.5, BOX_Y0 + 0.6, z0, z0 + 3.8) + \
                  box(-51.5, -48.0, BOX_Y0 - 0.5, BOX_Y0 + 0.6, z0 + 4.8, z0 + 8.6) + \
                  box(-47.0, -43.5, BOX_Y0 - 0.5, BOX_Y0 + 0.6, z0 + 4.8, z0 + 8.6)

    # Two-Story Interior Cavity:
    #   Right side: SG90 (Z=7.0..36.9 + wire bend loop to Z=38.0, open bottom covered by recessed Bottom Cover)
    #   Left side:  Vertical Wemos D1 Mini (Z=2.9..28.5 + DuPont jumper headroom to Z=40.0)
    #   Rear right: Horizontal 470uF Cap under SG90 rear shelf (Y in [57.7, 67.7], Z=2.8..12.8)
    cav_main = box(BOX_X0 + BOX_WALL, BOX_X1 - BOX_WALL, BOX_Y0 + BOX_WALL, BOX_Y1 - BOX_WALL, 2.5, BOX_Z1 + 0.5)
    cav_sg90_bot = box(-48.0, BOX_X1 - BOX_WALL, BOX_Y0 + BOX_WALL, 57.2, -0.5, 2.8)
    roof_rebate = box(BOX_X0 + 1.15, BOX_X1 - 1.15, BOX_Y0 + 1.15, BOX_Y1 - 1.15, BOX_Z1 - 1.8, BOX_Z1 + 0.5)

    # Micro-USB / USB-C access slot on rear +Y wall aligned with vertical Wemos D1 Mini
    usb_port = box(-56.2, -47.6, BOX_Y1 - BOX_WALL - 0.5, BOX_Y1 + 0.5, 9.3, 22.8)

    # SG90 Mounting Shelves (Z_shelf = 18.50, widened Y opening 33.5..57.6 = 24.1 mm for SG90/MG90S clones):
    #   Front shelf: 45-deg corbel from front wall (Y=27.3..33.5)
    #   Rear shelf:  cantilevered L-shelf at Z=16.5..18.5 (Y=57.6..67.7) leaving Z=2.5..16.5 open for 470uF Cap!
    shelf_f = loft_section_along_x([(27.3, 12.0), (33.5, SERVO_SHELF_Z), (27.3, SERVO_SHELF_Z)], -45.5, -30.3)
    shelf_r = box(-45.5, -30.3, 57.6, 67.7, SERVO_SHELF_Z - 2.0, SERVO_SHELF_Z)
    m2_holes = cyl_z(SERVO_X, 31.9, 13.0, SERVO_SHELF_Z + 0.5, 1.75, 20) + cyl_z(SERVO_X, 59.4, 16.0, SERVO_SHELF_Z + 0.5, 1.75, 20)

    # Vertical Wemos D1 Mini floor slot rails (split around Tie-Bar slot) + horizontal 470uF cap cradle rails
    esp_rails = (
        box(-57.1, -55.7, 30.5, 64.7, 2.3, 6.8)
        + box(-48.1, -46.9, 30.5, 38.0, 2.3, 6.8)
        + box(-48.1, -46.9, 51.0, 64.7, 2.3, 6.8)
    )
    cap_ribs = box(-46.0, -32.0, 57.3, 58.4, 2.3, 4.5) + box(-46.0, -32.0, 67.0, 67.7, 2.3, 4.5)

    # Bottom Cover Screw Boss (fused to front inner wall at Y=27.3; right screw taps into track strap at (21.5, 58.0))
    cover_bosses = (
        cyl_z(-45.5, 29.8, RECESS_BOT_Z, 8.5, 5.4, 24)
        - cyl_z(-45.5, 29.8, RECESS_BOT_Z - 0.5, 8.0, 1.75, 20)
    )

    # 4. Opposite-Side Micro-Ampel Cable Apron & Socket Pedestal (+X side at (+37.0, 27.5))
    ampel_apron = box(TRACK_HALF_W - 1.2, MAST_X_CENTER + 6.2, 21.5, 33.5, 0.0, 6.5)
    ampel_ped = box(MAST_X_CENTER - 6.2, MAST_X_CENTER + 6.2, 21.8, 33.2, 0.0, 10.0)
    ampel_socket = box(MAST_X_CENTER - 4.2, MAST_X_CENTER + 4.2, 22.8, MAST_BACK_Y + 0.2, 4.0, 10.5)
    ampel_bore = box(MAST_X_CENTER - 2.0, MAST_X_CENTER + 2.0, 26.0, 30.0, 1.5, 6.0)

    body = (
        (track_solid + apron + cottage_outer + plinth + ampel_apron + ampel_ped)
        - gr_str - gr_div - socket_cut - blade_pockets
        - tie_channel - piv_recess - ampel_wire_ch - cover_pocket - windows
        - cav_main - cav_sg90_bot - roof_rebate - usb_port
        - ampel_socket - ampel_bore
        + (shelf_f + shelf_r - m2_holes)
        + esp_rails + cap_ribs + cover_bosses
    )
    return body


def build_tie_bar():
    bar = box(-41.8, 21.5, 39.6, 49.2, 2.65, 5.45)
    hole_l = box(BLADE_L_PIN0_X - 1.72, BLADE_L_PIN0_X + 1.72, 42.30, 46.50, 2.2, 6.0)
    hole_r = box(BLADE_R_PIN0_X - 1.72, BLADE_R_PIN0_X + 1.72, 42.30, 46.50, 2.2, 6.0)
    pin_straight_x = SERVO_X + 2.13
    yoke = box(pin_straight_x - 1.55, pin_straight_x + 1.55, 41.3, 47.4, 2.2, 6.0)
    return bar - hole_l - hole_r - yoke


def build_sg90_horn_clip():
    hub_ring = cyl_z(0.0, 0.0, 5.80, 9.50, 10.4, 32)
    arm_bridge = box(-4.2, 4.2, -9.2, 0.0, 5.80, 9.50)
    horn_pocket = cyl_z(0.0, 0.0, 6.60, 9.80, 7.6, 32) + extrude_z_poly(
        [(-2.2, -9.6), (2.2, -9.6), (3.1, 0.0), (-3.1, 0.0)], 7.00, 9.80
    )
    screw_bore = cyl_z(0.0, 0.0, 5.40, 7.00, 3.2, 24)
    drive_pin = cyl_z(0.0, -HORN_R, 2.75, 6.00, 2.60, 28)

    clip = (hub_ring + arm_bridge - horn_pocket - screw_bore) + drive_pin
    return clip.rotate([0, 0, 18.7]).translate([SERVO_X, SERVO_Y, 0.0])


def build_bottom_cover():
    """Single-piece recessed Z=0.75..2.35 service cover with M2 bottom counterbores (never protrudes below Z=0.0!)."""
    p1 = box(-48.65, -29.85, 27.85, 56.85, 0.75, 2.35)
    p2 = box(-31.0, 25.15, 36.75, 52.05, 0.75, 2.35)
    strap = box(17.35, 25.15, 51.0, 67.0, 0.75, 2.35)
    p3 = box(-12.65, 28.15, 66.35, 81.65, 0.75, 2.35)
    wire_tongue = box(-31.0, MAST_X_CENTER + 2.45, 24.65, 30.35, 0.75, 2.35)
    holes = (
        cyl_z(-45.5, 29.8, 0.0, 2.8, 2.3, 20)
        + cyl_z(21.5, 58.0, 0.0, 2.8, 2.3, 20)
        + cyl_z(-45.5, 29.8, 0.0, 1.55, 4.8, 28)
        + cyl_z(21.5, 58.0, 0.0, 1.55, 4.8, 28)
    )
    return (p1 + p2 + strap + p3 + wire_tongue) - holes


def build_cottage_roof():
    """
    Clean unbroken 1-story pitched gable roof (Z=28.0..40.0 mm, no signal mast on roof!).
    Stands flat on its Y=70.0 gable end with zero overhangs.
    """
    outer_xz = [
        (ROOF_EAVE_X0, BOX_Z1),
        (ROOF_EAVE_X1, BOX_Z1),
        (ROOF_EAVE_X1, BOX_Z1 + 1.5),
        (ROOF_CENTER_X, ROOF_PEAK_Z),
        (ROOF_EAVE_X0, BOX_Z1 + 1.5),
    ]
    inner_xz = [
        (BOX_X0 + BOX_WALL + 0.3, BOX_Z1 - 0.5),
        (BOX_X1 - BOX_WALL - 0.3, BOX_Z1 - 0.5),
        (ROOF_CENTER_X, ROOF_PEAK_Z - 2.4),
    ]
    roof_shell = loft_section_along_y(outer_xz, BOX_Y0, BOX_Y1) - \
                 loft_section_along_y(inner_xz, BOX_Y0 + BOX_WALL, BOX_Y1 - BOX_WALL)

    skirt_outer = box(BOX_X0 + 1.35, BOX_X1 - 1.35, BOX_Y0 + 1.35, BOX_Y1 - 1.35, BOX_Z1 - 1.7, BOX_Z1 + 0.4)
    skirt_inner = box(BOX_X0 + 2.60, BOX_X1 - 2.60, BOX_Y0 + 2.60, BOX_Y1 - 2.60, BOX_Z1 - 2.0, BOX_Z1 + 0.7)
    return roof_shell + (skirt_outer - skirt_inner)


def build_wled_signal_mast():
    """
    Thicker Solid Opaque Opposite-Side Signal Ampel (16.0 x 11.0 x 47.8 mm total height, back flush at Y=31.5).
    LED 0 (Bottom, Z=29.0) = Green Hp1/Hp2; LED 1 (Top, Z=41.0) = Amber Hp2.
    """
    cx = MAST_X_CENTER
    stem = box(cx - 4.0, cx + 4.0, 23.0, MAST_BACK_Y, 5.0, 23.5)
    head = box(cx - 8.0, cx + 8.0, 20.5, MAST_BACK_Y, 22.2, 47.8)

    visors = m3d.Manifold()
    for lz in (29.0, 41.0):
        outer_v = cyl_y(cx, 17.0, 20.8, lz, 9.4, 32)
        inner_v = cyl_y(cx, 16.5, 21.2, lz, 5.6, 32)
        hood_trim = box(cx - 5.2, cx + 5.2, 16.2, 20.7, lz - 5.2, lz - 0.8)
        visors = visors + (outer_v - inner_v - hood_trim)

    wire_ch = box(cx - 1.8, cx + 1.8, 27.0, MAST_BACK_Y + 0.5, 4.5, 45.0)
    led_pockets = m3d.Manifold()
    opt_bores = m3d.Manifold()
    for lz in (29.0, 41.0):
        led_pockets = led_pockets + box(cx - LED_STRIP_W / 2.0, cx + LED_STRIP_W / 2.0, 24.5, MAST_BACK_Y + 0.5, lz - 5.1, lz + 5.1)
        opt_bores = opt_bores + cyl_y(cx, 20.0, 25.0, lz, 5.4, 28)
    back_rec = box(cx - 5.8, cx + 5.8, 28.5, MAST_BACK_Y + 0.5, 23.4, 46.6)

    return (stem + head + visors) - wire_ch - led_pockets - opt_bores - back_rec


def build_led_diffuser(lz):
    return cyl_y(MAST_X_CENTER, 21.0, 23.8, lz, 5.15, 28)


def build_signal_back_cover():
    cx = MAST_X_CENTER
    plate = box(cx - 5.65, cx + 5.65, 28.7, MAST_BACK_Y, 23.6, 46.4)
    rail_l = box(cx - 5.65, cx - 4.85, 27.6, 28.9, 24.2, 45.8)
    rail_r = box(cx + 4.85, cx + 5.65, 27.6, 28.9, 24.2, 45.8)
    stem_cov = box(cx - 1.65, cx + 1.65, 29.0, MAST_BACK_Y, 10.2, 24.0)
    return plate + rail_l + rail_r + stem_cov


def build_brio_adapter_ff():
    solid = loft_section_along_y(BRIO_SOLID_PROFILE_UZ, 0.0, 38.0)
    gr = loft_section_along_y(BRIO_GROOVE_L_UZ, -1.0, 39.0) + loft_section_along_y(BRIO_GROOVE_R_UZ, -1.0, 39.0)
    sock_a = make_female_socket_cut()
    sock_b = make_female_socket_cut().rotate([0, 0, 180]).translate([0.0, 38.0, 0.0])
    return solid - gr - sock_a - sock_b


def build_brio_adapter_mm():
    solid = loft_section_along_y(BRIO_SOLID_PROFILE_UZ, 0.0, 38.0)
    gr = loft_section_along_y(BRIO_GROOVE_L_UZ, -1.0, 39.0) + loft_section_along_y(BRIO_GROOVE_R_UZ, -1.0, 39.0)
    peg_a = make_male_peg().rotate([0, 0, 180])
    peg_b = make_male_peg().translate([0.0, 38.0, 0.0])
    return (solid - gr) + peg_a + peg_b


# =============================================================================
# HARDWARE MOCKUPS & TRAIN CLEARANCE ENVELOPE (FOR 3D VERIFICATION)
# =============================================================================
def build_hardware_mockups():
    m = {}
    # Exact TowerPro SG90 dimensions relative to mounting tabs at Z = SERVO_SHELF_Z (18.50)
    body = box(SERVO_X - 6.1, SERVO_X + 6.1, SERVO_Y - 16.8, SERVO_Y + 6.0, SERVO_SHELF_Z - 4.3, SERVO_SHELF_Z + 18.4)
    ears = box(SERVO_X - 6.1, SERVO_X + 6.1, SERVO_Y - 21.6, SERVO_Y + 10.9, SERVO_SHELF_Z, SERVO_SHELF_Z + 2.5)
    collar = cyl_z(SERVO_X, SERVO_Y, SERVO_SHELF_Z - 8.3, SERVO_SHELF_Z - 4.1, 11.8, 32)
    spline = cyl_z(SERVO_X, SERVO_Y, SERVO_SHELF_Z - 11.5, SERVO_SHELF_Z - 8.1, 4.9, 24)
    m["Mock_SG90_Servo"] = body + ears + collar + spline
    m["Mock_SG90_Wire_Loop"] = box(SERVO_X - 4.0, SERVO_X + 4.0, SERVO_Y - 21.8, SERVO_Y - 16.8, 31.5, 38.0)

    # Wemos D1 Mini mounted VERTICALLY on left side (7.2 x 34.2 x 25.6 mm, USB facing +Y) + DuPont headroom
    m["Mock_ESP8266_D1Mini"] = box(-55.5, -48.3, 30.5, 64.7, 2.9, 28.5)
    m["Mock_ESP8266_Wiring_Headroom"] = box(-55.5, -48.3, 30.5, 64.7, 28.5, 40.0)

    # 470uF 10V Capacitor tucked HORIZONTALLY under rear SG90 shelf
    m["Mock_470uF_Cap"] = cyl_x(-46.5, -31.5, 62.7, 7.8, 10.0, 28)

    # 2x Cuttable WS2812B LEDs inside opposite-side Micro-Ampel
    for idx, lz in enumerate((29.0, 41.0)):
        pcb = box(MAST_X_CENTER - 5.0, MAST_X_CENTER + 5.0, 26.5, 27.5, lz - 5.0, lz + 5.0)
        chip = box(MAST_X_CENTER - 2.5, MAST_X_CENTER + 2.5, 24.9, 26.5, lz - 2.5, lz + 2.5)
        m[f"Mock_WLED_LED_{idx}"] = pcb + chip

    # Passing Train Loading Gauge (44mm wide x 60mm tall along BOTH branches!)
    g_str = box(-22.0, 22.0, 0.0, SWITCH_STRAIGHT_LEN, 12.5, 72.5)
    gauge_sec = [(-22.0, 12.5), (22.0, 12.5), (22.0, 72.5), (-22.0, 72.5)]
    g_div = loft_section_along_arc(gauge_sec, SWITCH_CURVE_R, 0.0, SWITCH_CURVE_DEG, 48)
    m["Mock_Train_Gauge_Envelope"] = g_str + g_div
    return m


# =============================================================================
# STL / 3MF EXPORTERS
# =============================================================================
PALETTE = {
    "wood":    ("#D8B480", "BRIO_Track_Wood"),
    "slate":   ("#334155", "Cottage_Wall_Slate"),
    "chassis": ("#B82626", "Roof_Tile_Red"),
    "brass":   ("#D4A638", "Brass_Accent"),
    "black":   ("#1E293B", "Signal_Lantern_Black"),
    "lens":    ("#E2E8F0", "LED_Diffuser_White"),
    "pcb":     ("#1E8E5A", "Electronics_PCB"),
    "xiao":    ("#2563EB", "ESP8266_Module"),
    "servo":   ("#0284C7", "SG90_Servo_Blue"),
    "led":     ("#F59E0B", "WS2812B_LED"),
}


def mesh_to_arrays(man):
    mesh = man.to_mesh()
    verts = np.asarray(mesh.vert_properties, dtype=np.float64)[:, :3]
    tris = np.asarray(mesh.tri_verts, dtype=np.int32)
    return verts, tris


def write_stl(path, man):
    verts, tris = mesh_to_arrays(man)
    with open(path, "wb") as f:
        f.write(b"SmartRailway BRIO Weiche ESP8266 SG90 WLED CAD".ljust(80, b"\x00"))
        f.write(struct.pack("<I", len(tris)))
        v0, v1, v2 = verts[tris[:, 0]], verts[tris[:, 1]], verts[tris[:, 2]]
        n = np.cross(v1 - v0, v2 - v0)
        nl = np.linalg.norm(n, axis=1, keepdims=True)
        nl[nl == 0] = 1.0
        n = n / nl
        for i in range(len(tris)):
            f.write(struct.pack(
                "<12fH",
                n[i, 0], n[i, 1], n[i, 2],
                v0[i, 0], v0[i, 1], v0[i, 2],
                v1[i, 0], v1[i, 1], v1[i, 2],
                v2[i, 0], v2[i, 1], v2[i, 2],
                0,
            ))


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


def probe_cube(x, y, z, s=1.4):
    h = s / 2.0
    return box(x - h, x + h, y - h, y + h, z - h, z + h)


def generate_variant(variant_name, handedness):
    print(f"\n============================================================")
    print(f"Building {variant_name} (handedness={handedness:+d})...")
    print(f"============================================================")

    main_body = build_weiche_main_body()
    blade_l_str = build_blade("L", 0.0)
    blade_r_str = build_blade("R", 0.0)
    blade_l_div = build_blade("L", BLADE_SWING_DEG)
    blade_r_div = build_blade("R", BLADE_SWING_DEG)
    tie_bar_str = build_tie_bar()
    tie_bar_div = tie_bar_str.translate([-4.25, 0.0, 0.0])
    horn_clip_str = build_sg90_horn_clip()
    horn_clip_div = horn_clip_str.translate([-SERVO_X, -SERVO_Y, 0]).rotate([0, 0, -37.4]).translate([SERVO_X, SERVO_Y, 0])
    bottom_cover = build_bottom_cover()
    roof = build_cottage_roof()
    mast = build_wled_signal_mast()
    diff_0 = build_led_diffuser(29.0)
    diff_1 = build_led_diffuser(41.0)
    back_cov = build_signal_back_cover()
    adap_ff = build_brio_adapter_ff()
    adap_mm = build_brio_adapter_mm()
    mockups = build_hardware_mockups()

    if handedness < 0:
        main_body = main_body.mirror([1, 0, 0])
        blade_l_str = blade_l_str.mirror([1, 0, 0])
        blade_r_str = blade_r_str.mirror([1, 0, 0])
        blade_l_div = blade_l_div.mirror([1, 0, 0])
        blade_r_div = blade_r_div.mirror([1, 0, 0])
        tie_bar_str = tie_bar_str.mirror([1, 0, 0])
        tie_bar_div = tie_bar_div.mirror([1, 0, 0])
        horn_clip_str = horn_clip_str.mirror([1, 0, 0])
        horn_clip_div = horn_clip_div.mirror([1, 0, 0])
        bottom_cover = bottom_cover.mirror([1, 0, 0])
        roof = roof.mirror([1, 0, 0])
        mast = mast.mirror([1, 0, 0])
        diff_0 = diff_0.mirror([1, 0, 0])
        diff_1 = diff_1.mirror([1, 0, 0])
        back_cov = back_cov.mirror([1, 0, 0])
        mockups = {k: v.mirror([1, 0, 0]) for k, v in mockups.items()}

    parts_asm = [
        (f"{variant_name}_Main_Body",        main_body,     "wood"),
        (f"{variant_name}_Blade_L",          blade_l_str,   "chassis"),
        (f"{variant_name}_Blade_R",          blade_r_str,   "chassis"),
        (f"{variant_name}_Tie_Bar",          tie_bar_str,   "brass"),
        (f"{variant_name}_SG90_Horn_Clip",   horn_clip_str, "brass"),
        (f"{variant_name}_Bottom_Cover",     bottom_cover,  "slate"),
        (f"{variant_name}_Cottage_Roof",     roof,          "chassis"),
        (f"{variant_name}_WLED_Signal_Mast", mast,          "black"),
        (f"{variant_name}_LED_Diffuser_0",   diff_0,        "lens"),
        (f"{variant_name}_LED_Diffuser_1",   diff_1,        "lens"),
        (f"{variant_name}_Signal_BackCover", back_cov,      "black"),
    ]

    print("--- WATERTIGHTNESS & BOUNDING BOX VERIFICATION ---")
    for name, m, _ in parts_asm:
        bb = m.bounding_box()
        sz = (bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2])
        shells = len(m.decompose())
        assert m.status().name == "NoError", f"{name} manifold error: {m.status().name}"
        assert m.volume() > 0.0, f"{name} non-positive volume"
        print(
            f"  {name:34s}: {m.status().name:8s} shells={shells} vol={m.volume():8.1f} mm^3"
            f" | size=({sz[0]:5.1f} x {sz[1]:5.1f} x {sz[2]:5.1f})"
        )

    print("--- TRACK & WHEEL GROOVE CONTINUITY PROBES ---")
    sgn = 1.0 if handedness > 0 else -1.0
    for y_str in (30.0, 60.0, 100.0, 130.0, 142.0):
        gL_vol = (main_body ^ probe_cube(sgn * -GROOVE_CENTER_X, y_str, 10.6)).volume()
        gR_vol = (main_body ^ probe_cube(sgn *  GROOVE_CENTER_X, y_str, 10.6)).volume()
        core_vol = (main_body ^ probe_cube(0.0, y_str, 7.5)).volume()
        assert gL_vol < 0.01 and gR_vol < 0.01 and core_vol > 2.5, f"Straight discontinuity at Y={y_str}"
    for deg in (15.0, 25.0, 35.0, 40.0, 44.0):
        th = math.radians(deg)
        cx = sgn * SWITCH_CURVE_R * (1.0 - math.cos(th))
        cy = SWITCH_CURVE_R * math.sin(th)
        nx, ny = sgn * math.cos(th), -math.sin(th)
        gL_vol = (main_body ^ probe_cube(cx - GROOVE_CENTER_X * nx, cy - GROOVE_CENTER_X * ny, 10.6)).volume()
        gR_vol = (main_body ^ probe_cube(cx + GROOVE_CENTER_X * nx, cy + GROOVE_CENTER_X * ny, 10.6)).volume()
        core_vol = (main_body ^ probe_cube(cx, cy, 7.6)).volume()
        plat_ok = True if deg < 35.0 else ((main_body ^ probe_cube(cx, cy, 10.6)).volume() > 2.5)
        print(f"  Div theta={deg:4.1f} deg: grooveL={gL_vol:.3f}, grooveR={gR_vol:.3f}, core={core_vol:.3f} mm^3")
        assert gL_vol < 0.01 and gR_vol < 0.01 and core_vol > 2.5 and plat_ok, f"Diverging track defect at {deg} deg!"

    housing_all = main_body + bottom_cover + roof + mast + back_cov
    cottage_env = box(BOX_X0, BOX_X1, BOX_Y0, BOX_Y1, 0.0, ROOF_PEAK_Z) if handedness > 0 else box(-BOX_X1, -BOX_X0, BOX_Y0, BOX_Y1, 0.0, ROOF_PEAK_Z)
    checks = [
        ("MainBody vs BladeL (Straight)",  (main_body ^ blade_l_str).volume()),
        ("MainBody vs BladeR (Straight)",  (main_body ^ blade_r_str).volume()),
        ("MainBody vs BladeL (Diverge)",   (main_body ^ blade_l_div).volume()),
        ("MainBody vs BladeR (Diverge)",   (main_body ^ blade_r_div).volume()),
        ("TieBar vs MainBody (Straight)",  (main_body ^ tie_bar_str).volume()),
        ("TieBar vs MainBody (Diverge)",   (main_body ^ tie_bar_div).volume()),
        ("TieBar vs BottomCover (Str)",    (bottom_cover ^ tie_bar_str).volume()),
        ("TieBar vs BottomCover (Div)",    (bottom_cover ^ tie_bar_div).volume()),
        ("Blades vs TieBar (Straight)",    ((blade_l_str + blade_r_str) ^ tie_bar_str).volume()),
        ("Blades vs TieBar (Diverge)",     ((blade_l_div + blade_r_div) ^ tie_bar_div).volume()),
        ("HornClip vs Housing (Straight)", (housing_all ^ horn_clip_str).volume()),
        ("HornClip vs Housing (Diverge)",  (housing_all ^ horn_clip_div).volume()),
        ("HornClip vs TieBar (Straight)",  (tie_bar_str ^ horn_clip_str).volume()),
        ("HornClip vs TieBar (Diverge)",   (tie_bar_div ^ horn_clip_div).volume()),
        ("SG90 Servo vs Housing",          (housing_all ^ mockups["Mock_SG90_Servo"]).volume()),
        ("SG90 Wire Loop vs Housing",      (housing_all ^ mockups["Mock_SG90_Wire_Loop"]).volume()),
        ("SG90 Servo vs HornClip",         (horn_clip_str ^ mockups["Mock_SG90_Servo"]).volume()),
        ("ESP8266 D1Mini vs Housing",      (housing_all ^ mockups["Mock_ESP8266_D1Mini"]).volume()),
        ("ESP8266 Wiring vs Housing",      (housing_all ^ mockups["Mock_ESP8266_Wiring_Headroom"]).volume()),
        ("470uF Cap vs Housing",           (housing_all ^ mockups["Mock_470uF_Cap"]).volume()),
        ("WLED LED0 vs Mast+BackCover",    ((mast + back_cov) ^ mockups["Mock_WLED_LED_0"]).volume()),
        ("WLED LED1 vs Mast+BackCover",    ((mast + back_cov) ^ mockups["Mock_WLED_LED_1"]).volume()),
        ("Diffuser0 vs Mast",              (mast ^ diff_0).volume()),
        ("Diffuser1 vs Mast",              (mast ^ diff_1).volume()),
        ("Roof vs MainBody",               (main_body ^ roof).volume()),
        ("Mast vs MainBody",               (main_body ^ mast).volume()),
        ("Train Gauge vs Cottage+Mast",    ((cottage_env + roof + mast + back_cov) ^ mockups["Mock_Train_Gauge_Envelope"]).volume()),
    ]

    print("--- 3D INTERFERENCE VERIFICATION ---")
    all_ok = True
    for label, iv in checks:
        ok = iv < 0.05
        if not ok:
            all_ok = False
        print(f"  {label:34s}: overlap = {iv:8.4f} mm^3  [{'PASS' if ok else 'COLLISION!'}]")
    assert all_ok, f"{variant_name} failed 3D interference checks!"
    assert -0.01 <= main_body.bounding_box()[2] <= 0.01, f"Main body Z_min={main_body.bounding_box()[2]:.3f} != 0.0!"
    assert bottom_cover.bounding_box()[2] >= 0.70, f"Bottom cover must sit recessed above Z=0.0! got {bottom_cover.bounding_box()[2]:.3f}"

    plate_items = [
        (f"{variant_name}_Main_Body",        lay_flat_on_z0(main_body,                                  -35.0,  35.0), "wood"),
        (f"{variant_name}_Cottage_Roof",     lay_flat_on_z0(roof.rotate([-90, 0, 0]),                    62.0,  76.0), "chassis"),
        (f"{variant_name}_WLED_Signal_Mast", lay_flat_on_z0(mast.rotate([-90, 0, 0]),                    98.0,  82.0), "black"),
        (f"{variant_name}_Signal_BackCover", lay_flat_on_z0(back_cov.rotate([-90, 0, 0]),                98.0,  38.0), "black"),
        (f"{variant_name}_SG90_Horn_Clip",   lay_flat_on_z0(horn_clip_str.rotate([180, 0, 0]),           98.0,   8.0), "brass"),
        (f"{variant_name}_LED_Diffuser_0",   lay_flat_on_z0(diff_0.rotate([90, 0, 0]),                  98.0,  -8.0), "lens"),
        (f"{variant_name}_LED_Diffuser_1",   lay_flat_on_z0(diff_1.rotate([90, 0, 0]),                  98.0, -20.0), "lens"),
        (f"{variant_name}_BRIO_Adapter_MM",  lay_flat_on_z0(adap_mm,                                     58.0,  10.0), "wood"),
        (f"{variant_name}_Bottom_Cover",     lay_flat_on_z0(bottom_cover.rotate([180, 0, 0]),            54.0, -82.0), "slate"),
        (f"{variant_name}_Tie_Bar",          lay_flat_on_z0(tie_bar_str,                               -72.0, -60.0), "brass"),
        (f"{variant_name}_Blade_L",          lay_flat_on_z0(blade_l_str.rotate([180, 0, 90]),            -78.0, -76.0), "chassis"),
        (f"{variant_name}_Blade_R",          lay_flat_on_z0(blade_r_str.rotate([180, 0, 90]),            -78.0, -92.0), "chassis"),
        (f"{variant_name}_BRIO_Adapter_FF",  lay_flat_on_z0(adap_ff,                                    -14.0, -80.0), "wood"),
    ]

    plate_3mf = []
    plate_bbs = []
    min_x, max_x, min_y, max_y = 1e9, -1e9, 1e9, -1e9
    for name, m, col in plate_items:
        assert m.status().name == "NoError" and m.volume() > 0.0
        bb = m.bounding_box()
        plate_bbs.append((name, bb))
        min_x, max_x = min(min_x, bb[0]), max(max_x, bb[3])
        min_y, max_y = min(min_y, bb[1]), max(max_y, bb[4])
        write_stl(STL_DIR / f"{name}.stl", m)
        v, t = mesh_to_arrays(m)
        plate_3mf.append((name, v, t, col))

    for i in range(len(plate_bbs)):
        for j in range(i + 1, len(plate_bbs)):
            n1, b1 = plate_bbs[i]
            n2, b2 = plate_bbs[j]
            overlap_xy = (b1[0] < b2[3] + 2.0) and (b1[3] + 2.0 > b2[0]) and (b1[1] < b2[4] + 2.0) and (b1[4] + 2.0 > b2[1])
            assert not overlap_xy, f"Print plate overlap/too close: {n1} <-> {n2}"

    plate_span = (max_x - min_x, max_y - min_y)
    print(f"  Print plate span: {plate_span[0]:.1f} x {plate_span[1]:.1f} mm (all parts >= 2mm separated)")
    assert plate_span[0] <= 250.0 and plate_span[1] <= 250.0, "Plate exceeds 256mm build plate!"

    plate_path = OUT_3MF_DIR / f"{variant_name.lower()}_print_plate.3mf"
    write_3mf(plate_path, plate_3mf)
    print(f"Exported print plate 3MF: {plate_path}")

    asm_3mf = []
    for name, m, col in parts_asm:
        v, t = mesh_to_arrays(m)
        asm_3mf.append((name, v, t, col))
    mock_cols = {
        "Mock_SG90_Servo": "servo",
        "Mock_ESP8266_D1Mini": "xiao",
        "Mock_470uF_Cap": "pcb",
        "Mock_WLED_LED_0": "led",
        "Mock_WLED_LED_1": "led",
    }
    for name, m in mockups.items():
        if name in ("Mock_Train_Gauge_Envelope", "Mock_SG90_Wire_Loop", "Mock_ESP8266_Wiring_Headroom"):
            continue
        v, t = mesh_to_arrays(m)
        asm_3mf.append((name, v, t, mock_cols.get(name, "pcb")))
    asm_path = OUT_3MF_DIR / f"{variant_name.lower()}_assembly.3mf"
    write_3mf(asm_path, asm_3mf)
    print(f"Exported assembly 3MF:    {asm_path}")


def main():
    for old_f in STL_DIR.glob("*.stl"):
        old_f.unlink()
    generate_variant("Weiche_Rechts", +1)
    generate_variant("Weiche_Links", -1)
    print("\nDONE: 2-story Stellwerk Weiche + recessed bottom cover + opposite-side Micro-Ampel exported!")


if __name__ == "__main__":
    main()
