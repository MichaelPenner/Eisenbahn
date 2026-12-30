"""
Smart Railway Control Center - Parametric Track-Closing BRIO Schranke CAD Generator (ESP8266 + SG90 + WLED)

Generates 3D-printable multi-part CAD models for the Track-Closing Railway Gate (Gleisschranke)
using exact verified BRIO wooden railway dimensions, with a clean mono-color industrial
railway drive & relay cabinet (Schrankenantrieb / Schaltkasten) and thick opaque Weiche-style
Ampel signal mast:
  - Track base:           144.0 mm straight BRIO A track (40.0 x 12.0 mm, 1.06 mm chamfers,
                          +/-12.85 mm flared grooves at Z = 9.10 mm, female socket + male peg)
                          + underside Ø26.6 x 1.15 mm NTAG213 NFC sticker pocket at Y = 72.0 mm
  - Generous clearance:   60.0 mm clear track corridor (X in [-30.0, +30.0], +10.0 mm outside track!)
  - Longer barrier pole:  92.0 mm beam (96.6 mm overall, X = -56.0 .. +36.0 mm) lowering across
                          the rails into a right-side Catch Rest Fork; lifts -90 deg vertically at
                          X = -45.0 mm so the Ø14 mm Stop Disc clears the track by +18.0 mm!
  - Drive Cabinet:        Scale-appropriate mono-color chamfered railway drive/relay cabinet
                          (Schrankenantrieb, 40.0 x 48.0 x 33.2 mm total height) with plinth base,
                          recessed service doors, louver slots, gearbox collar boss, flat-beveled
                          snap-in lid (prints upside-down support-free), horizontal top-drop SG90
                          mount, flat Wemos D1 Mini ESP8266 underneath, 470uF cap + optional Ø12mm buzzer
  - Opposite-Side Ampel:  Thick opaque Weiche-design Ampel (16.0 x 11.0 x 47.8 mm, 2x WS2812B:
                          Green = Open / Red = Closed) mounted on the +X side opposite the cabinet
                          via a flush underside wire channel sealed by Schranke_Wire_Cover

Run with:
    py -3 cad/Tracks/Smart_Motorized/Schranke/generate_schranke_cad.py
"""

import math
import pathlib
import struct
import zipfile
import numpy as np
import manifold3d as m3d

OUT_DIR = pathlib.Path(__file__).resolve().parent
CAD_DIR = OUT_DIR
STL_DIR = OUT_DIR / "stl"
CAD_DIR.mkdir(exist_ok=True)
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

TRACK_LEN = 144.00

# =============================================================================
# 60mm CLEARANCE CORRIDOR, 92mm POLE, 1-FLOOR COTTAGE & OPPOSITE MICRO-AMPEL
# =============================================================================
BOOM_Y0 = 73.20
BOOM_Y1 = 77.70                   # 4.50 mm thick boom strictly in front of Y=72.0 cottage wall
BOOM_PIVOT_X = -45.00             # Open -90 deg puts Ø14mm Stop Disc at X in [-52, -38] (+18mm clear of track!)
BOOM_PIVOT_Z = 21.50              # Horizontal SG90 spline height inside 1-floor cottage
BOOM_Z0 = BOOM_PIVOT_Z - 3.00     # 18.50 mm
BOOM_Z1 = BOOM_PIVOT_Z + 3.00     # 24.50 mm
BOOM_X_TAIL = -56.00
BOOM_X_TIP = 36.00                # 92.0 mm long beam resting inside right Catch Fork!

# Right-side Catch Rest Fork (+10.0 mm clear outside +20.0 mm track edge!)
FORK_X0 = 30.00
FORK_X1 = 38.50
FORK_Y0 = 67.50
FORK_Y1 = 82.50
FORK_Z1 = 28.00

# Left-side Industrial Railway Drive Cabinet / Schrankenantrieb (40.0 x 48.0 x 33.2 mm)
BOX_X0 = -70.00
BOX_X1 = -30.00
BOX_Y0 = 24.00
BOX_Y1 = 72.00
BOX_Z1 = 29.00
WALL = 2.30
BOX_BEVEL = 3.00
LID_Z_TOP = 33.20

# Opposite-Side Thick Opaque Ampel (exact Weiche design, +X side ahead of Catch Rest Fork)
MAST_X_CENTER = 37.00
MAST_BACK_Y = 54.00
LED_STRIP_W = 10.60
AMPEL_LED_ZS = (29.0, 41.0)


# =============================================================================
# GEOMETRY HELPERS
# =============================================================================
def box(x0, x1, y0, y1, z0, z1):
    return m3d.Manifold.cube([x1 - x0, y1 - y0, z1 - z0], False).translate([x0, y0, z0])


def cyl_z(x, y, z0, z1, d, segs=48):
    return m3d.Manifold.cylinder(z1 - z0, d / 2.0, d / 2.0, segs, False).translate([x, y, z0])


def cyl_y(x, y0, y1, z, d, segs=48):
    return (
        m3d.Manifold.cylinder(y1 - y0, d / 2.0, d / 2.0, segs, False)
        .rotate([-90, 0, 0])
        .translate([x, y0, z])
    )


def extrude_z_poly(pts_xy, z0, z1):
    cs = m3d.CrossSection([np.array(pts_xy, dtype=np.float64)])
    return m3d.Manifold.extrude(cs, z1 - z0).translate([0, 0, z0])


def chamfered_rect_xy(x0, x1, y0, y1, bevel):
    """8-point CCW chamfered rectangle polygon in XY."""
    b = min(float(bevel), (x1 - x0) * 0.45, (y1 - y0) * 0.45)
    return [
        (x0 + b, y0),
        (x1 - b, y0),
        (x1, y0 + b),
        (x1, y1 - b),
        (x1 - b, y1),
        (x0 + b, y1),
        (x0, y1 - b),
        (x0, y0 + b),
    ]


def inset_chamfered_rect_xy(x0, x1, y0, y1, bevel, inset):
    """Exact uniform-wall inward offset of a 45-deg chamfered rectangle."""
    b_in = max(0.2, float(bevel) - float(inset) * (2.0 - math.sqrt(2.0)))
    return chamfered_rect_xy(x0 + inset, x1 - inset, y0 + inset, y1 - inset, b_in)


def frustum_chamfered_box(x0, x1, y0, y1, b0, z0, inset_top, z1):
    """Watertight 8-gon frustum prism with uniform 45-deg chamfered-rect cross sections."""
    bot_xy = chamfered_rect_xy(x0, x1, y0, y1, b0)
    top_xy = inset_chamfered_rect_xy(x0, x1, y0, y1, b0, inset_top)
    verts = [[x, y, z0] for x, y in bot_xy] + [[x, y, z1] for x, y in top_xy]
    n = len(bot_xy)
    tris = []
    for i in range(n):
        ni = (i + 1) % n
        tris.append([i, ni, n + ni])
        tris.append([i, n + ni, n + i])
    # Fan triangulate convex bottom (-Z) and top (+Z) caps
    for i in range(1, n - 1):
        tris.append([0, i + 1, i])
        tris.append([n, n + i, n + i + 1])
    man = m3d.Manifold(
        m3d.Mesh(
            vert_properties=np.array(verts, dtype=np.float32),
            tri_verts=np.array(tris, dtype=np.uint32),
        )
    )
    if man.volume() < 0:
        tris_f = np.array(tris, dtype=np.uint32)[:, [0, 2, 1]]
        man = m3d.Manifold(
            m3d.Mesh(
                vert_properties=np.array(verts, dtype=np.float32),
                tri_verts=tris_f,
            )
        )
    return man


def extrude_y_poly(pts_xz, y0, y1):
    """Build watertight prism along Y from 2D polygon points [(x, z), ...]."""
    verts = []
    for y in (y0, y1):
        for x, z in pts_xz:
            verts.append([x, y, z])
    n_pts = len(pts_xz)
    cap_tris_2d = m3d.triangulate([np.array(pts_xz, dtype=np.float64)])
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


def extrude_x_poly(pts_yz, x0, x1):
    """Build watertight prism along X from 2D polygon points [(y, z), ...]."""
    verts = []
    for x in (x0, x1):
        for y, z in pts_yz:
            verts.append([x, y, z])
    n_pts = len(pts_yz)
    cap_tris_2d = m3d.triangulate([np.array(pts_yz, dtype=np.float64)])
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


BRIO_SOLID_PROFILE_XZ = [
    (-TRACK_HALF_W + EDGE_CHAMFER, 0.0),
    ( TRACK_HALF_W - EDGE_CHAMFER, 0.0),
    ( TRACK_HALF_W, EDGE_CHAMFER),
    ( TRACK_HALF_W, TRACK_H - EDGE_CHAMFER),
    ( TRACK_HALF_W - EDGE_CHAMFER, TRACK_H),
    (-TRACK_HALF_W + EDGE_CHAMFER, TRACK_H),
    (-TRACK_HALF_W, TRACK_H - EDGE_CHAMFER),
    (-TRACK_HALF_W, EDGE_CHAMFER),
]

BRIO_GROOVE_L_XZ = [
    (-GROOVE_CENTER_X - GROOVE_BOT_HALF, GROOVE_FLOOR_Z),
    (-GROOVE_CENTER_X + GROOVE_BOT_HALF, GROOVE_FLOOR_Z),
    (-GROOVE_CENTER_X + GROOVE_TOP_HALF, TRACK_H),
    (-GROOVE_CENTER_X + GROOVE_TOP_HALF, TRACK_H + 1.2),
    (-GROOVE_CENTER_X - GROOVE_TOP_HALF, TRACK_H + 1.2),
    (-GROOVE_CENTER_X - GROOVE_TOP_HALF, TRACK_H),
]

BRIO_GROOVE_R_XZ = [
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
# PART 1: MAIN TRACK + CATCH FORK + DRIVE CABINET + AMPEL SOCKET PEDESTAL
# =============================================================================
def build_schranke_main_body():
    # 1. Exact BRIO 144mm Straight Track + Male Peg + Female Socket + NTAG213 NFC Sticker Pocket
    solid = extrude_y_poly(BRIO_SOLID_PROFILE_XZ, 0.0, TRACK_LEN) + make_male_peg().translate([0.0, TRACK_LEN, 0.0])
    grooves = extrude_y_poly(BRIO_GROOVE_L_XZ, -1.0, TRACK_LEN + 1.0) + \
              extrude_y_poly(BRIO_GROOVE_R_XZ, -1.0, TRACK_LEN + 1.0)
    socket = make_female_socket_cut()
    nfc_pocket = cyl_z(0.0, 72.0, -0.5, 1.15, 26.6, 48)

    # 2. Right-Side Catch Rest Fork (X in [30.0, 38.5] -> +10mm clear of track!)
    apron_fork = box(TRACK_HALF_W - 1.2, FORK_X0 + 0.5, FORK_Y0, FORK_Y1, 0.0, 6.5)
    fork_post = box(FORK_X0, FORK_X1, FORK_Y0, FORK_Y1, 0.0, FORK_Z1)
    fork_notch = box(FORK_X0 - 0.5, 36.8, BOOM_Y0 - 0.75, BOOM_Y1 + 0.75, BOOM_Z0 - 0.65, FORK_Z1 + 0.8)
    fork_asm = apron_fork + fork_post - fork_notch

    # 3. Opposite-Side Thick Opaque Ampel Cable Apron & Socket Pedestal (+X side at (37.0, 54.0))
    ampel_apron = box(TRACK_HALF_W - 1.2, MAST_X_CENTER + 6.2, 44.0, 56.0, 0.0, 6.5)
    ampel_ped = box(MAST_X_CENTER - 6.2, MAST_X_CENTER + 6.2, 44.3, 55.7, 0.0, 10.0)
    ampel_socket = box(MAST_X_CENTER - 4.2, MAST_X_CENTER + 4.2, 45.3, MAST_BACK_Y + 0.2, 4.0, 10.5)
    ampel_bore = box(MAST_X_CENTER - 2.0, MAST_X_CENTER + 2.0, 48.5, 52.5, 1.5, 6.0)

    # 4. Left-Side Industrial Railway Drive Cabinet / Schrankenantrieb (40.0 x 48.0 x 29.0 mm)
    apron_l = box(BOX_X1 - 0.5, -TRACK_HALF_W + 1.2, BOX_Y0 + BOX_BEVEL, BOX_Y1 - BOX_BEVEL, 0.0, 6.5)
    cabinet_outer = extrude_z_poly(chamfered_rect_xy(BOX_X0, BOX_X1, BOX_Y0, BOX_Y1, BOX_BEVEL), 0.0, BOX_Z1)
    plinth_bot = extrude_z_poly(
        chamfered_rect_xy(BOX_X0 - 0.8, BOX_X1 + 0.8, BOX_Y0 - 0.8, BOX_Y1 + 0.8, BOX_BEVEL + 0.35),
        0.0,
        3.0,
    )
    plinth_top = frustum_chamfered_box(
        BOX_X0 - 0.8, BOX_X1 + 0.8, BOX_Y0 - 0.8, BOX_Y1 + 0.8, BOX_BEVEL + 0.35, 2.8, 0.8, 3.8
    )
    plinth = (plinth_bot + plinth_top) - box(BOX_X1 - 0.5, BOX_X1 + 1.2, BOX_Y0 - 1.0, BOX_Y1 + 1.0, -0.5, 4.2)

    # Crisp mono-color industrial panel grooves, ventilation louvers, door latch & gearbox flange
    grooves_cab = m3d.Manifold()

    # -X outer face: recessed service door outline (Y in [29.0, 67.0], Z in [14.8, 25.6], clear of USB cut)
    grooves_cab = (
        grooves_cab
        + box(BOX_X0 - 0.4, BOX_X0 + 0.60, 29.0, 67.0, 14.8, 15.8)
        + box(BOX_X0 - 0.4, BOX_X0 + 0.60, 29.0, 67.0, 24.6, 25.6)
        + box(BOX_X0 - 0.4, BOX_X0 + 0.60, 29.0, 30.0, 14.8, 25.6)
        + box(BOX_X0 - 0.4, BOX_X0 + 0.60, 66.0, 67.0, 14.8, 25.6)
    )
    for lz in (17.6, 20.2, 22.8):
        grooves_cab = grooves_cab + box(BOX_X0 - 0.4, BOX_X0 + 0.65, 33.0, 61.5, lz - 0.6, lz + 0.6)

    # Subtle vertical door-latch bar on -X face with 45-deg bottom bevel (100% support-free!)
    latch_pts_xz = [
        (BOX_X0 - 0.70, 18.2),
        (BOX_X0 + 0.20, 17.3),
        (BOX_X0 + 0.20, 23.5),
        (BOX_X0 - 0.70, 23.5),
    ]
    door_latch = extrude_y_poly(latch_pts_xz, 63.5, 65.3)

    # -Y rear face: recessed rectangular inspection panel frame + 3 upper louvers
    grooves_cab = (
        grooves_cab
        + box(-64.5, -35.5, BOX_Y0 - 0.4, BOX_Y0 + 0.60, 7.5, 8.5)
        + box(-64.5, -35.5, BOX_Y0 - 0.4, BOX_Y0 + 0.60, 24.2, 25.2)
        + box(-64.5, -63.5, BOX_Y0 - 0.4, BOX_Y0 + 0.60, 7.5, 25.2)
        + box(-36.5, -35.5, BOX_Y0 - 0.4, BOX_Y0 + 0.60, 7.5, 25.2)
    )
    for lz in (18.0, 20.6, 23.2):
        grooves_cab = grooves_cab + box(-61.0, -39.0, BOX_Y0 - 0.4, BOX_Y0 + 0.65, lz - 0.6, lz + 0.6)

    # +Y front face: raised circular gearbox collar boss around SG90 shaft (clears boom at Y=73.20 by 0.50mm, flat top flush at lid seam Z=29.0!)
    gearbox_boss = cyl_y(BOOM_PIVOT_X, BOX_Y1 - 0.2, BOX_Y1 + 0.7, BOOM_PIVOT_Z, 17.5, 36) ^ box(
        BOX_X0, BOX_X1, BOX_Y1 - 0.5, BOX_Y1 + 1.0, 0.0, BOX_Z1
    )
    grooves_cab = (
        grooves_cab
        + box(-65.0, -56.5, BOX_Y1 - 0.60, BOX_Y1 + 0.4, 7.5, 8.5)
        + box(-65.0, -56.5, BOX_Y1 - 0.60, BOX_Y1 + 0.4, 24.0, 25.0)
        + box(-65.0, -64.0, BOX_Y1 - 0.60, BOX_Y1 + 0.4, 7.5, 25.0)
        + box(-57.5, -56.5, BOX_Y1 - 0.60, BOX_Y1 + 0.4, 7.5, 25.0)
    )

    # +X track-facing side: clean recessed panel frame
    grooves_cab = (
        grooves_cab
        + box(BOX_X1 - 0.60, BOX_X1 + 0.4, 30.5, 65.5, 10.0, 11.0)
        + box(BOX_X1 - 0.60, BOX_X1 + 0.4, 30.5, 65.5, 24.2, 25.2)
        + box(BOX_X1 - 0.60, BOX_X1 + 0.4, 30.5, 31.5, 10.0, 25.2)
        + box(BOX_X1 - 0.60, BOX_X1 + 0.4, 64.5, 65.5, 10.0, 25.2)
    )

    # Uniform-wall Interior Cavity & Lid Snap-In Rebate
    cav_main = extrude_z_poly(
        inset_chamfered_rect_xy(BOX_X0, BOX_X1, BOX_Y0, BOX_Y1, BOX_BEVEL, WALL),
        2.2,
        BOX_Z1 + 0.5,
    )
    lid_rebate = extrude_z_poly(
        inset_chamfered_rect_xy(BOX_X0, BOX_X1, BOX_Y0, BOX_Y1, BOX_BEVEL, 1.15),
        BOX_Z1 - 2.0,
        BOX_Z1 + 0.5,
    )

    # Horizontal SG90 Collar Bore through +Y front wall & gearbox boss at (BOOM_PIVOT_X=-45.0, BOOM_PIVOT_Z=21.5)
    sg90_collar_bore = cyl_y(BOOM_PIVOT_X, 67.2, BOX_Y1 + 1.2, BOOM_PIVOT_Z, 13.2, 36)

    # Support-free 45-deg beveled internal SG90 cradle cheeks & spacer blocks (trimmed inside cabinet_outer!)
    sg90_cradle_l = extrude_x_poly(
        [(66.0, 15.35), (70.0, 11.8), (70.0, 26.8), (66.0, 26.8)],
        BOX_X0 + WALL - 0.2,
        -66.85,
    )
    sg90_cradle_r = extrude_x_poly(
        [(66.0, 15.35), (70.0, 11.8), (70.0, 26.8), (66.0, 26.8)],
        -33.85,
        BOX_X1 - WALL + 0.2,
    )
    sg90_ear_ledge_l = extrude_x_poly(
        [(66.0, 15.35), (70.0, 15.35), (70.0, 11.8), (66.0, 13.8)],
        BOX_X0 + WALL - 0.2,
        -52.0,
    )
    sg90_ear_ledge_r = extrude_x_poly(
        [(66.0, 15.35), (70.0, 15.35), (70.0, 11.8), (66.0, 13.8)],
        -38.0,
        BOX_X1 - WALL + 0.2,
    )
    sg90_front_spacers = (
        box(BOX_X0 + WALL - 0.2, BOX_X1 - WALL + 0.2, 67.9, 69.8, 15.35, 26.8)
        - cyl_y(BOOM_PIVOT_X, 67.0, 70.5, BOOM_PIVOT_Z, 13.2, 36)
    )
    sg90_internals = (
        (sg90_cradle_l + sg90_cradle_r + sg90_ear_ledge_l + sg90_ear_ledge_r + sg90_front_spacers)
        ^ cabinet_outer
    )

    # Micro-USB / USB-C access cutout on outer -X wall aligned with flat Wemos D1 Mini
    usb_port = box(BOX_X0 - 0.5, BOX_X0 + WALL + 0.5, 45.0, 61.0, 4.8, 13.2)

    # Flat Wemos D1 Mini Standoffs (X in [-67.1, -32.9], Y in [40.2, 65.8], Z=4.8..11.8)
    pcb_standoffs = m3d.Manifold()
    for sx in (-65.8, -34.2):
        for sy in (41.5, 64.5):
            pcb_standoffs = pcb_standoffs + cyl_z(sx, sy, 2.0, 4.8, 3.6, 24)

    # Front Bay Cradles (Y=32.5): Upright 470uF Cap at (-59.5, 32.5) + Ø12mm Passive Buzzer at (-41.5, 32.6)
    cap_ring = cyl_z(-59.5, 32.5, 2.0, 8.5, 13.4, 28) - cyl_z(-59.5, 32.5, 1.5, 9.0, 10.6, 28)
    buz_ring = cyl_z(-41.5, 32.6, 2.0, 8.5, 14.8, 32) - cyl_z(-41.5, 32.6, 1.5, 9.0, 12.6, 32)

    # Underside Wire Channel (Y=51.0 -> +6.0mm clear of NFC pocket!) + M2 Wire Cover Screw Bosses
    wire_ch = box(-35.5, MAST_X_CENTER + 2.0, 49.3, 52.7, -0.5, 4.2) + \
              box(-35.5, -32.2, 49.3, 52.7, -0.5, 4.5)
    wire_cover_pocket = box(-36.5, MAST_X_CENTER + 2.8, 48.1, 53.9, -0.5, 2.20) + \
                        box(-27.8, -22.2, 53.2, 57.8, -0.5, 2.20) + \
                        box(22.2, 27.8, 45.2, 49.0, -0.5, 2.20)
    wire_screw_holes = cyl_z(-25.0, 55.5, 1.8, 5.8, 1.75, 20) + cyl_z(25.0, 47.0, 1.8, 5.8, 1.75, 20)

    body = (
        (solid - grooves - socket - nfc_pocket)
        + fork_asm
        + ampel_apron + ampel_ped
        + apron_l
        + (cabinet_outer + plinth + door_latch + gearbox_boss
           - grooves_cab - cav_main - lid_rebate - usb_port)
        - ampel_socket - ampel_bore
        - wire_ch - wire_cover_pocket - wire_screw_holes
        + sg90_internals
        - sg90_collar_bore
        + pcb_standoffs + cap_ring + buz_ring
    )
    return body


# =============================================================================
# PART 2: LONGER 92mm TRACK-CLOSING BARRIER BOOM + WHITE TRIM
# =============================================================================
def build_barrier_boom(angle_deg=0.0):
    """
    92.0 mm track-closing barrier boom operating in Y in [73.2, 77.7].
    Closed (angle=0 deg): spans horizontally across the tracks (X=-56.0..+36.0).
    Open (angle=-90 deg around Y): stands vertically at X=-45.0, clearing track by +18.0 mm!
    """
    beam = box(BOOM_X_TAIL, BOOM_X_TIP, BOOM_Y0, BOOM_Y1, BOOM_Z0, BOOM_Z1)
    piv_boss = cyl_y(BOOM_PIVOT_X, BOOM_Y0, BOOM_Y1, BOOM_PIVOT_Z, 11.4, 36)
    cw_end = cyl_y(BOOM_X_TAIL, BOOM_Y0, BOOM_Y1, BOOM_PIVOT_Z, 9.2, 32) + \
             box(BOOM_X_TAIL, BOOM_PIVOT_X, BOOM_Y0, BOOM_Y1, BOOM_PIVOT_Z - 4.6, BOOM_PIVOT_Z + 4.6)

    # Centered Octagonal Railway Stop Disc ("HALT") at X=0.0, Z=21.5
    stop_disc = cyl_y(0.0, BOOM_Y0, BOOM_Y1, BOOM_PIVOT_Z, 14.0, 8)

    # 6 Recessed front white stripe pockets (0.6mm deep on +Y face) + octagonal disc ring
    stripe_cuts = m3d.Manifold()
    for sx in (-30.5, -21.0, -11.5, 11.5, 21.0, 30.5):
        stripe_cuts = stripe_cuts + box(sx - 2.3, sx + 2.3, BOOM_Y1 - 0.65, BOOM_Y1 + 0.5, BOOM_Z0 - 0.2, BOOM_Z1 + 0.2)
    disc_ring_cut = cyl_y(0.0, BOOM_Y1 - 0.65, BOOM_Y1 + 0.5, BOOM_PIVOT_Z, 11.4, 8) - \
                    cyl_y(0.0, BOOM_Y1 - 0.80, BOOM_Y1 + 0.6, BOOM_PIVOT_Z, 8.6, 8)

    # Back-side molded SG90 Single-Arm Horn Pocket (horn points +X from BOOM_PIVOT_X!)
    horn_hub = cyl_y(BOOM_PIVOT_X, BOOM_Y0 - 0.5, BOOM_Y0 + 2.4, BOOM_PIVOT_Z, 7.6, 32)
    horn_arm = extrude_y_poly(
        [(BOOM_PIVOT_X, BOOM_PIVOT_Z - 3.0), (BOOM_PIVOT_X + 18.0, BOOM_PIVOT_Z - 2.1),
         (BOOM_PIVOT_X + 18.0, BOOM_PIVOT_Z + 2.1), (BOOM_PIVOT_X, BOOM_PIVOT_Z + 3.0)],
        BOOM_Y0 - 0.5,
        BOOM_Y0 + 2.4,
    )
    screw_hole = cyl_y(BOOM_PIVOT_X, BOOM_Y0 - 0.5, BOOM_Y1 + 0.5, BOOM_PIVOT_Z, 2.3, 24)
    pin_hole = cyl_y(BOOM_PIVOT_X + 13.5, BOOM_Y0 - 0.5, BOOM_Y1 + 0.5, BOOM_PIVOT_Z, 1.65, 20)

    boom = (beam + piv_boss + cw_end + stop_disc) - stripe_cuts - disc_ring_cut - horn_hub - horn_arm - screw_hole - pin_hole

    if abs(angle_deg) > 1e-6:
        boom = boom.translate([-BOOM_PIVOT_X, 0.0, -BOOM_PIVOT_Z]).rotate([0, angle_deg, 0]).translate([BOOM_PIVOT_X, 0.0, BOOM_PIVOT_Z])
    return boom


def build_boom_white_trim(angle_deg=0.0):
    trims = m3d.Manifold()
    for sx in (-30.5, -21.0, -11.5, 11.5, 21.0, 30.5):
        trims = trims + box(sx - 2.15, sx + 2.15, BOOM_Y1 - 0.55, BOOM_Y1, BOOM_Z0 + 0.15, BOOM_Z1 - 0.15)
    ring = cyl_y(0.0, BOOM_Y1 - 0.55, BOOM_Y1, BOOM_PIVOT_Z, 11.1, 8) - \
           cyl_y(0.0, BOOM_Y1 - 0.80, BOOM_Y1 + 0.5, BOOM_PIVOT_Z, 8.9, 8)
    trim = trims + ring
    if abs(angle_deg) > 1e-6:
        trim = trim.translate([-BOOM_PIVOT_X, 0.0, -BOOM_PIVOT_Z]).rotate([0, angle_deg, 0]).translate([BOOM_PIVOT_X, 0.0, BOOM_PIVOT_Z])
    return trim


# =============================================================================
# PART 3: FLAT-BEVELED CABINET LID + FLUSH WIRE COVER + THICK OPAQUE AMPEL
# =============================================================================
def build_cabinet_lid():
    """
    Flat-beveled industrial railway drive cabinet lid (Schrankenantrieb Deckel).
    Z=29.0..33.2 mm; front edge stops at Y=72.4 (0.80mm strict clearance to barrier boom at Y=73.20).
    Prints upside-down on its flat Z=33.2 top surface with ZERO overhangs!
    """
    lid_y1 = BOX_Y1 + 0.4   # 72.40 mm (0.80mm clear of boom at Y=73.20!)
    b_outer = BOX_BEVEL + 0.35

    rim = extrude_z_poly(
        chamfered_rect_xy(BOX_X0 - 0.8, BOX_X1 + 0.8, BOX_Y0 - 0.8, lid_y1, b_outer),
        BOX_Z1,
        31.2,
    )
    top_bevel = frustum_chamfered_box(
        BOX_X0 - 0.8, BOX_X1 + 0.8, BOX_Y0 - 0.8, lid_y1, b_outer, 31.0, 2.0, LID_Z_TOP
    )
    # Subtle crisp mono-color recessed perimeter frame groove on flat top
    top_groove = (
        extrude_z_poly(
            inset_chamfered_rect_xy(BOX_X0 - 0.8, BOX_X1 + 0.8, BOX_Y0 - 0.8, lid_y1, b_outer, 4.5),
            LID_Z_TOP - 0.45,
            LID_Z_TOP + 0.3,
        )
        - extrude_z_poly(
            inset_chamfered_rect_xy(BOX_X0 - 0.8, BOX_X1 + 0.8, BOX_Y0 - 0.8, lid_y1, b_outer, 5.5),
            LID_Z_TOP - 0.65,
            LID_Z_TOP + 0.5,
        )
    )

    # Uniform-wall beveled perimeter snap-fit skirt matching BOX_Z1 - 2.0 rebate
    skirt_outer = extrude_z_poly(
        inset_chamfered_rect_xy(BOX_X0, BOX_X1, BOX_Y0, BOX_Y1, BOX_BEVEL, 1.35),
        BOX_Z1 - 1.8,
        BOX_Z1 + 0.4,
    )
    skirt_inner = extrude_z_poly(
        inset_chamfered_rect_xy(BOX_X0, BOX_X1, BOX_Y0, BOX_Y1, BOX_BEVEL, 2.60),
        BOX_Z1 - 2.1,
        BOX_Z1 + 0.7,
    )
    collar_arch_cut = cyl_y(BOOM_PIVOT_X, 68.5, BOX_Y1 + 0.5, BOOM_PIVOT_Z, 13.2, 36)

    # Internal SG90 rear-stop + top hold-down spine fused straight to lid underside
    sg90_back_stop = box(-52.5, -47.5, BOX_Y0 + WALL + 0.3, 46.7, 21.5, 30.8)
    sg90_top_clamp = box(-52.5, -47.5, 46.7, 69.0, 27.6, 30.8)

    return (rim + top_bevel - top_groove) + ((skirt_outer - skirt_inner) - collar_arch_cut) + sg90_back_stop + sg90_top_clamp


def build_wire_cover():
    """Flush Z=0.0..1.95 snap-in cover sealing the underside Ampel wire channel."""
    bar = box(-36.35, MAST_X_CENTER + 2.65, 48.25, 53.75, 0.0, 1.95)
    ear_l = box(-27.65, -22.35, 53.4, 57.65, 0.0, 1.95)
    ear_r = box(22.35, 27.65, 45.35, 48.8, 0.0, 1.95)
    holes = cyl_z(-25.0, 55.5, -0.5, 2.5, 2.3, 20) + cyl_z(25.0, 47.0, -0.5, 2.5, 2.3, 20)
    return (bar + ear_l + ear_r) - holes


def build_wled_signal_mast():
    """
    Thicker Solid Opaque Opposite-Side Signal Ampel (exact Weiche design: 16.0 x 11.0 x 47.8 mm,
    back flush at Y=54.0, 2.70 mm side walls, 4.00 mm front wall, 1.80 mm mid light barrier).
    LED 0 (Bottom, Z=29.0) = Green Open; LED 1 (Top, Z=41.0) = Red Halt.
    """
    cx = MAST_X_CENTER
    by = MAST_BACK_Y
    stem = box(cx - 4.0, cx + 4.0, by - 8.5, by, 5.0, 23.5)
    head = box(cx - 8.0, cx + 8.0, by - 11.0, by, 22.2, 47.8)

    visors = m3d.Manifold()
    for lz in AMPEL_LED_ZS:
        outer_v = cyl_y(cx, by - 14.5, by - 10.7, lz, 9.4, 32)
        inner_v = cyl_y(cx, by - 15.0, by - 10.3, lz, 5.6, 32)
        hood_trim = box(cx - 5.2, cx + 5.2, by - 15.3, by - 10.8, lz - 5.2, lz - 0.8)
        visors = visors + (outer_v - inner_v - hood_trim)

    wire_ch = box(cx - 1.8, cx + 1.8, by - 4.5, by + 0.5, 4.5, 45.0)
    led_pockets = m3d.Manifold()
    opt_bores = m3d.Manifold()
    for lz in AMPEL_LED_ZS:
        led_pockets = led_pockets + box(
            cx - LED_STRIP_W / 2.0, cx + LED_STRIP_W / 2.0, by - 7.0, by + 0.5, lz - 5.1, lz + 5.1
        )
        opt_bores = opt_bores + cyl_y(cx, by - 11.5, by - 6.5, lz, 5.4, 28)
    back_rec = box(cx - 5.8, cx + 5.8, by - 3.0, by + 0.5, 23.4, 46.6)
    rail_grooves = (
        box(cx - 5.8, cx - 4.7, by - 4.05, by + 0.5, 24.0, 46.0)
        + box(cx + 4.7, cx + 5.8, by - 4.05, by + 0.5, 24.0, 46.0)
    )

    return (stem + head + visors) - wire_ch - led_pockets - opt_bores - back_rec - rail_grooves


def build_led_diffuser(lz):
    return cyl_y(MAST_X_CENTER, MAST_BACK_Y - 10.5, MAST_BACK_Y - 7.7, lz, 5.15, 28)


def build_signal_back_cover():
    cx = MAST_X_CENTER
    by = MAST_BACK_Y
    plate = box(cx - 5.65, cx + 5.65, by - 2.8, by, 23.6, 46.4)
    rail_l = box(cx - 5.65, cx - 4.85, by - 3.9, by - 2.6, 24.2, 45.8)
    rail_r = box(cx + 4.85, cx + 5.65, by - 3.9, by - 2.6, 24.2, 45.8)
    stem_cov = box(cx - 1.65, cx + 1.65, by - 2.5, by, 10.2, 24.0)
    return plate + rail_l + rail_r + stem_cov


# =============================================================================
# HARDWARE MOCKUPS & TRAIN CORRIDOR VERIFICATION
# =============================================================================
def build_hardware_mockups():
    m = {}
    # SG90 Micro Servo mounted horizontally inside front of 1-floor cottage (drops in from top!)
    body = box(BOOM_PIVOT_X - 16.7, BOOM_PIVOT_X + 6.0, 47.0, 67.6, BOOM_PIVOT_Z - 5.9, BOOM_PIVOT_Z + 5.9)
    ears = box(BOOM_PIVOT_X - 21.6, BOOM_PIVOT_X + 10.9, 65.3, 67.8, BOOM_PIVOT_Z - 5.9, BOOM_PIVOT_Z + 5.9)
    collar = cyl_y(BOOM_PIVOT_X, 67.6, 71.8, BOOM_PIVOT_Z, 11.8, 32)
    spline = cyl_y(BOOM_PIVOT_X, 71.8, 74.6, BOOM_PIVOT_Z, 4.9, 24)
    m["Mock_SG90_Servo"] = body + ears + collar + spline

    # SG90 White Single-Arm Horn (rotates WITH Boom!)
    horn_closed = cyl_y(BOOM_PIVOT_X, 73.2, 75.3, BOOM_PIVOT_Z, 7.2, 28) + \
                  extrude_y_poly([(BOOM_PIVOT_X, BOOM_PIVOT_Z - 2.6), (BOOM_PIVOT_X + 17.4, BOOM_PIVOT_Z - 1.8),
                                  (BOOM_PIVOT_X + 17.4, BOOM_PIVOT_Z + 1.8), (BOOM_PIVOT_X, BOOM_PIVOT_Z + 2.6)], 73.2, 75.3)
    m["Mock_SG90_Horn_Closed"] = horn_closed
    m["Mock_SG90_Horn_Open"] = horn_closed.translate([-BOOM_PIVOT_X, 0.0, -BOOM_PIVOT_Z]).rotate([0, -90.0, 0]).translate([BOOM_PIVOT_X, 0.0, BOOM_PIVOT_Z])

    # Wemos D1 Mini ESP8266 mounted FLAT underneath SG90 (34.2 x 25.6 x 7.0 mm, USB facing -X)
    m["Mock_ESP8266_D1Mini"] = box(-67.1, -32.9, 40.2, 65.8, 4.8, 11.8)

    # 470uF 10V Capacitor upright in front bay
    m["Mock_470uF_Cap"] = cyl_z(-59.5, 32.5, 2.5, 18.5, 10.0, 28)

    # Optional Passive Piezo Buzzer upright in front bay
    m["Mock_Piezo_Buzzer"] = cyl_z(-41.5, 32.6, 2.5, 12.0, 12.0, 28)

    # 2x Cuttable WS2812B LEDs inside opposite-side Thick Opaque Ampel (exact Weiche offsets)
    for idx, lz in enumerate(AMPEL_LED_ZS):
        pcb = box(MAST_X_CENTER - 5.0, MAST_X_CENTER + 5.0, MAST_BACK_Y - 5.0, MAST_BACK_Y - 4.0, lz - 5.0, lz + 5.0)
        chip = box(MAST_X_CENTER - 2.5, MAST_X_CENTER + 2.5, MAST_BACK_Y - 6.6, MAST_BACK_Y - 5.0, lz - 2.5, lz + 2.5)
        m[f"Mock_WLED_LED_{idx}"] = pcb + chip

    # Generous Train Loading Gauge Envelope (46mm wide x 60mm tall along straight track!)
    m["Mock_Train_Gauge_Envelope"] = box(-23.0, 23.0, 0.0, TRACK_LEN, 12.5, 72.5)
    return m


# =============================================================================
# STL / 3MF EXPORTERS
# =============================================================================
PALETTE = {
    "wood":    ("#D8B480", "BRIO_Track_Wood"),
    "slate":   ("#334155", "Cabinet_Base_Slate"),
    "lid":     ("#475569", "Cabinet_Lid_Slate"),
    "chassis": ("#DC2626", "Barrier_Boom_Red"),
    "white":   ("#F8FAFC", "Barrier_White_Trim"),
    "brass":   ("#D4A638", "Hardware_Clip_Brass"),
    "black":   ("#1E293B", "Signal_Ampel_Black"),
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
        f.write(b"SmartRailway BRIO Track-Closing Schranke ESP8266 SG90 WLED".ljust(80, b"\x00"))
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


def main():
    for old_f in STL_DIR.glob("*.stl"):
        old_f.unlink()

    print("Building Mono-Color Drive Cabinet BRIO Schranke CAD + Thick Opaque Weiche-Style Ampel...")

    main_body = build_schranke_main_body()
    boom_closed = build_barrier_boom(0.0)
    boom_open = build_barrier_boom(-90.0)
    trim_closed = build_boom_white_trim(0.0)
    trim_open = build_boom_white_trim(-90.0)
    lid = build_cabinet_lid()
    wire_cov = build_wire_cover()
    sig_mast = build_wled_signal_mast()
    diff_0 = build_led_diffuser(AMPEL_LED_ZS[0])
    diff_1 = build_led_diffuser(AMPEL_LED_ZS[1])
    back_cov = build_signal_back_cover()
    mockups = build_hardware_mockups()

    parts = [
        ("Schranke_Main_Body",         main_body,   "wood"),
        ("Schranke_Barrier_Boom",      boom_closed, "chassis"),
        ("Schranke_Boom_White_Trim",   trim_closed, "white"),
        ("Schranke_Cabinet_Lid",       lid,         "lid"),
        ("Schranke_Wire_Cover",        wire_cov,    "slate"),
        ("Schranke_WLED_Signal_Mast",  sig_mast,    "black"),
        ("Schranke_LED_Diffuser_0",    diff_0,      "lens"),
        ("Schranke_LED_Diffuser_1",    diff_1,      "lens"),
        ("Schranke_Signal_BackCover",  back_cov,    "black"),
    ]

    print("\n--- WATERTIGHTNESS & BOUNDING BOX VERIFICATION ---")
    for name, m, _ in parts:
        bb = m.bounding_box()
        sz = (bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2])
        shells = len(m.decompose())
        assert m.status().name == "NoError", f"{name} error: {m.status().name}"
        assert m.volume() > 0.0, f"{name} non-positive volume"
        print(
            f"  {name:30s}: {m.status().name:8s} shells={shells} vol={m.volume():8.1f} mm^3"
            f" | size=({sz[0]:5.1f} x {sz[1]:5.1f} x {sz[2]:5.1f})"
        )

    housing_all = main_body + lid + wire_cov + sig_mast + back_cov
    closed_track_block_vol = (boom_closed ^ mockups["Mock_Train_Gauge_Envelope"]).volume()
    open_boom_bb = boom_open.bounding_box()
    print(f"\n  Open Boom X span: [{open_boom_bb[0]:.1f}, {open_boom_bb[3]:.1f}] mm (Track edge X=-20.0 -> {-20.0 - open_boom_bb[3]:.1f} mm CLEAR!)")

    checks = [
        ("Boom (Closed) vs MainBody",     (main_body ^ boom_closed).volume()),
        ("Boom (Closed) vs SignalMast",   (sig_mast ^ boom_closed).volume()),
        ("Boom (Closed) vs Lid",          (lid ^ boom_closed).volume()),
        ("Boom (Open -90) vs MainBody",   (main_body ^ boom_open).volume()),
        ("Boom (Open -90) vs Lid",        (lid ^ boom_open).volume()),
        ("Boom (Open -90) vs SignalMast", (sig_mast ^ boom_open).volume()),
        ("Boom (Open -90) vs TrainGauge", ((boom_open + trim_open) ^ mockups["Mock_Train_Gauge_Envelope"]).volume()),
        ("Trim vs Boom (Closed)",         (boom_closed ^ trim_closed).volume()),
        ("Trim (Open) vs TrainGauge",     (trim_open ^ mockups["Mock_Train_Gauge_Envelope"]).volume()),
        ("SG90 Servo vs Housing",         (housing_all ^ mockups["Mock_SG90_Servo"]).volume()),
        ("SG90 Horn(Closed) vs Housing",  (housing_all ^ mockups["Mock_SG90_Horn_Closed"]).volume()),
        ("SG90 Horn(Closed) vs Boom",     (boom_closed ^ mockups["Mock_SG90_Horn_Closed"]).volume()),
        ("SG90 Horn(Open) vs MainBody",   (main_body ^ mockups["Mock_SG90_Horn_Open"]).volume()),
        ("SG90 Horn(Open) vs Lid",        (lid ^ mockups["Mock_SG90_Horn_Open"]).volume()),
        ("SG90 Horn(Open) vs TrainGauge", (mockups["Mock_SG90_Horn_Open"] ^ mockups["Mock_Train_Gauge_Envelope"]).volume()),
        ("ESP8266 D1Mini vs Housing",     (housing_all ^ mockups["Mock_ESP8266_D1Mini"]).volume()),
        ("470uF Cap vs Housing",          (housing_all ^ mockups["Mock_470uF_Cap"]).volume()),
        ("Piezo Buzzer vs Housing",       (housing_all ^ mockups["Mock_Piezo_Buzzer"]).volume()),
        ("WLED LED0 vs Mast+Back",        ((sig_mast + back_cov) ^ mockups["Mock_WLED_LED_0"]).volume()),
        ("WLED LED1 vs Mast+Back",        ((sig_mast + back_cov) ^ mockups["Mock_WLED_LED_1"]).volume()),
        ("Diffuser0 vs SignalMast",       (sig_mast ^ diff_0).volume()),
        ("Diffuser1 vs SignalMast",       (sig_mast ^ diff_1).volume()),
        ("Lid vs MainBody",               (main_body ^ lid).volume()),
        ("WireCover vs MainBody",         (main_body ^ wire_cov).volume()),
        ("SignalMast vs MainBody",        (main_body ^ sig_mast).volume()),
        ("BackCover vs SignalMast",       (sig_mast ^ back_cov).volume()),
        ("TrainGauge vs Lid+Mast",        ((lid + sig_mast + back_cov) ^ mockups["Mock_Train_Gauge_Envelope"]).volume()),
    ]

    print("\n--- 3D INTERFERENCE & FUNCTIONAL CLEARANCE VERIFICATION ---")
    all_ok = True
    for label, iv in checks:
        ok = iv < 0.05
        if not ok:
            all_ok = False
        print(f"  {label:32s}: overlap = {iv:8.4f} mm^3  [{'PASS' if ok else 'COLLISION!'}]")
    print(f"  {'Boom (Closed) BLOCKS Train':32s}: overlap = {closed_track_block_vol:8.1f} mm^3  [{'PASS' if closed_track_block_vol > 500.0 else 'TOO SMALL!'}]")
    assert all_ok and closed_track_block_vol > 500.0, "Schranke failed 3D verification!"

    # Export individual print-oriented STLs + clean non-overlapping print plate 3MF
    # Cabinet Lid rotates 180 deg around X so flat Z=33.2 top rests flush on Z=0 with zero overhangs!
    plate_items = [
        ("Schranke_Main_Body",        lay_flat_on_z0(main_body,                          -24.0,  22.0), "wood"),
        ("Schranke_Cabinet_Lid",      lay_flat_on_z0(lid.rotate([180, 0, 0]),              60.0,  62.0), "lid"),
        ("Schranke_WLED_Signal_Mast", lay_flat_on_z0(sig_mast.rotate([-90, 0, 0]),         56.0,   6.0), "black"),
        ("Schranke_Signal_BackCover", lay_flat_on_z0(back_cov.rotate([-90, 0, 0]),         78.0,   6.0), "black"),
        ("Schranke_Wire_Cover",       lay_flat_on_z0(wire_cov,                           -14.0, -68.0), "slate"),
        ("Schranke_Barrier_Boom",     lay_flat_on_z0(boom_closed.rotate([-90, 0, 0]),    -14.0, -84.0), "chassis"),
        ("Schranke_Boom_White_Trim",  lay_flat_on_z0(trim_closed.rotate([-90, 0, 0]),    -14.0, -99.0), "white"),
        ("Schranke_LED_Diffuser_0",   lay_flat_on_z0(diff_0.rotate([90, 0, 0]),            56.0, -32.0), "lens"),
        ("Schranke_LED_Diffuser_1",   lay_flat_on_z0(diff_1.rotate([90, 0, 0]),            56.0, -46.0), "lens"),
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
    print(f"\n  Print plate span: {plate_span[0]:.1f} x {plate_span[1]:.1f} mm (all parts >= 2mm separated)")
    assert plate_span[0] <= 240.0 and plate_span[1] <= 240.0

    plate_path = CAD_DIR / "schranke_print_plate.3mf"
    write_3mf(plate_path, plate_3mf)
    print(f"Exported print plate 3MF:      {plate_path}")

    # Export both Closed and Open 3D assemblies with properly rotated SG90 horn!
    mock_cols = {
        "Mock_SG90_Servo": "servo",
        "Mock_SG90_Horn_Closed": "white",
        "Mock_SG90_Horn_Open": "white",
        "Mock_ESP8266_D1Mini": "xiao",
        "Mock_470uF_Cap": "pcb",
        "Mock_Piezo_Buzzer": "black",
        "Mock_WLED_LED_0": "led",
        "Mock_WLED_LED_1": "led",
    }
    for pose_name, boom_m, trim_m, horn_key in (
        ("closed", boom_closed, trim_closed, "Mock_SG90_Horn_Closed"),
        ("open",   boom_open,   trim_open,   "Mock_SG90_Horn_Open"),
    ):
        asm_items = []
        for name, m, col in parts:
            if name == "Schranke_Barrier_Boom":
                m = boom_m
            elif name == "Schranke_Boom_White_Trim":
                m = trim_m
            v, t = mesh_to_arrays(m)
            asm_items.append((name, v, t, col))
        for name, m in mockups.items():
            if name in ("Mock_Train_Gauge_Envelope", "Mock_SG90_Horn_Closed", "Mock_SG90_Horn_Open"):
                if name != horn_key:
                    continue
            v, t = mesh_to_arrays(m)
            asm_items.append((name, v, t, mock_cols.get(name, "pcb")))
        out_asm = CAD_DIR / f"schranke_assembly_{pose_name}.3mf"
        write_3mf(out_asm, asm_items)
        print(f"Exported assembly ({pose_name:6s}) 3MF: {out_asm}")

    print("\nDONE: Mono-Color Drive Cabinet + Thick Opaque Weiche-Style Ampel Schranke CAD verified & exported!")


if __name__ == "__main__":
    main()
