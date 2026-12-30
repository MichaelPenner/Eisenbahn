"""
Smart Railway Control Center - Parametric 2-Wagon BRIO Steam Locomotive + Coal Tender CAD Generator (v4)

Refinements in v4:
  1. Finer, Sharper Steam Proportions (less chubby, sleeker silhouette):
     - Locomotive Cab slimmed to 33.8mm wide / Z_roof=64.8mm; Boiler slimmed to Ø31.6mm (46.4mm long)
       with 1.65mm watertight walls & 45-deg vaulted ceiling -> 100% SUPPORT-FREE print & >=22.8 mL!
     - Coal Tender slimmed to 33.6mm wide / rim Z=55.8mm / coal peak Z=59.8mm.
  2. 3-Axle Steam Locomotive (6 Spoked Red Wheels hiding lower chassis):
     - Rear Ø28mm motorized drive wheels (N20 dual shaft + O-ring traction groove)
     - Middle Ø22mm free-spinning coupled wheels on independent stepped stub axles (no through-shaft!)
     - Front Ø20mm free-spinning pony wheels on through-axle pin
  3. Crisp Zero-Sanding N20 Motor & Wheel Fittings:
     - Tightened FULL THROUGH-BORE Ø3.24mm / 2.72mm D-shaft with Ø0.65mm dogbone corner reliefs,
       3 axial 0.08mm crush ribs (effective Ø3.08mm / 2.64mm grip), and 1.0mm inner lead-in chamfer
       so wheels press firmly to the exact X=+/-12.85mm BRIO gauge without slipping off!
     - Tightened Ø3.02mm small-wheel bore on Ø2.80mm through-axle pins; all wheels print
       inner-hub-down so visible outer wheel faces print cleanly face-up with zero front-face supports!
  4. Dedicated Cabin-to-Lower-Level LED Cable Chutes:
     - Twin floor cutouts beside the Seeed Grove front edge dropping through mid-frame channels
       straight into the open-top center wire trough and front headlight cross trough.
  5. Reworked Coal Tender Electronics & Cable Management:
     - XFW-ETLIVE RC522 Mini rotated LENGTHWISE (25.6 x 38.0mm) -> narrow 27.6mm lower belly hidden
       cleanly behind sleek Ø18mm Tender wheels!
     - Waveshare 2030 Speaker relocated to BACK-RIGHT (Y=-101.8..-71.2) -> opens a huge 46.8 x 6.5mm
       right-side cable & divider bay + spacious 20.8mm front XIAO ESP32-C6 bay over 15.1mm wire plenum!

Run with:
    uv run --with manifold3d --with numpy cad/generate_locomotive_chassis.py
"""

import math
import pathlib
import struct
import zipfile
import numpy as np
import manifold3d as m3d

TRAINS_DIR = pathlib.Path(__file__).resolve().parent
CAD_DIR = TRAINS_DIR.parent.parent
TRACKS_DIR = CAD_DIR / "Tracks" / "Smart_Motorized" / "Charging_Track"
STL_DIR = TRAINS_DIR / "stl"
CAD_DIR.mkdir(exist_ok=True)
STL_DIR.mkdir(exist_ok=True)

# =============================================================================
# VERIFIED TRACK & GLOBAL ASSEMBLY COORDINATES (mm)
# Matches BRIO_Charging_Track_v2 (X in [-20, 20], Y in [-117, 117], Z in [0, 14.20]):
#   Grooves centered at X = +/-12.85 (width 4.75mm, gauge 25.70mm), floor Z = 9.10, wood top Z = 12.00
#   Smooth ramped charging bump: X in [-9.45, +9.45], Y in [-50, +50], crest Z = 14.20
#   Copper strips at X = -6.5, 0.0, +6.5
# =============================================================================
TRACK_GROOVE_Z = 9.10
TRACK_WOOD_TOP_Z = 12.00
TRACK_BUMP_TOP_Z = 14.20
GROOVE_CENTER_X = 12.85

CHASSIS_BOTTOM_Z = 16.50        # +1.50mm clear above 15.00mm charging bump!
COUPLER_CENTER_Z = 22.50        # Standard BRIO coupler height
BUFFER_CENTER_Z = 21.50         # Classic European steam buffer height

# Wheels & Axles
REAR_WHEEL_D = 28.0             # Ø28mm steam driving wheels (with O-ring tire groove!) -> axle Z = 23.10
REAR_TREAD_W = 3.8              # 3.8mm tread gives sturdy 1.0mm flanges flanking 1.8mm O-ring groove!
TIRE_GROOVE_W = 1.80            # Fits standard 24x1.5mm / 25x1.5mm O-ring or printable TPU traction tire
TIRE_GROOVE_DEPTH = 1.05        # Groove floor Ø25.4mm (25x1.5mm O-ring / TPU tire sits proud at ~Ø28.3mm!)
TPU_TIRE_W = 1.70               # 1.70mm width clears 1.80mm groove by 0.05mm per side
TPU_TIRE_PRINT_ID = 24.80       # ~2.4% elastic stretch fit onto Ø25.40mm groove floor (zero hub slip!)
TPU_TIRE_PRINT_OD = 28.00       # 1.60mm radial wall (4 perimeters); stretches to ~Ø28.32mm seated
TPU_TIRE_ASM_ID = 25.46         # Seated ID clearing Ø25.40mm groove floor for 3D assembly checks
TPU_TIRE_ASM_OD = 28.32         # Seated OD (+0.41mm proud of Ø27.50mm rim!)

# Water Tank Refill Dome Cap TPU 95A O-Ring Seal (groove: Ø8.70mm floor, Z=63.20..64.90 [1.70mm wide], bore: Ø11.00mm)
TANK_ORING_Z0 = 63.20             # Refill dome cap groove bottom Z
TANK_ORING_Z1 = 64.90             # Refill dome cap groove top Z (1.70mm wide)
TANK_ORING_GROOVE_ID = 8.70       # Refill dome cap groove floor diameter
TANK_ORING_BORE_D = 11.00         # Boiler water tank refill bore diameter
TANK_ORING_H = 1.40               # 1.40mm axial height (0.15mm/side axial expansion clearance in 1.70mm groove)
TANK_ORING_PRINT_ID = 8.50        # ~2.35% elastic stretch fit onto Ø8.70mm groove floor (zero roll-out!)
TANK_ORING_PRINT_OD = 11.20       # Crowned OD (stretches to ~Ø11.32mm seated -> ~0.16mm/side squeeze in Ø11.00 bore)
TANK_ORING_BASE_OD = 10.16        # Flat bed contact OD (0.83mm = 2 full 0.4mm perimeters on Z=0, exact 45-deg bevels!)
TANK_ORING_ASM_ID = 8.76          # Seated assembly ID clearing Ø8.70mm groove floor by 0.03mm/side
TANK_ORING_ASM_OD = 10.94         # Seated compressed assembly OD clearing Ø11.00mm tank bore by 0.03mm/side
REAR_AXLE_Z = TRACK_GROOVE_Z + REAR_WHEEL_D / 2.0      # 23.10mm

W1_MID_WHEEL_D = 22.0           # Ø22mm free-spinning middle coupled wheels (independent stub axles!)
W1_MID_TREAD_W = 2.4            # Narrow tread + generous axial float for effortless R110/R182 curves
W1_MID_AXLE_Z = TRACK_GROOVE_Z + W1_MID_WHEEL_D / 2.0  # 20.10mm

W1_FRONT_WHEEL_D = 22.0         # Larger Ø22mm front pony wheels -> axle Z = 20.10 (+high ground clearance!)
W1_FRONT_TREAD_W = 2.4
W1_FRONT_AXLE_Z = TRACK_GROOVE_Z + W1_FRONT_WHEEL_D / 2.0  # 20.10mm

TENDER_WHEEL_D = 18.0           # Ø18mm sleek Coal Tender wheels -> axle Z = 18.10
TENDER_TREAD_W = 2.3            # Slimmer tread for freer curve tracking without climbing groove walls
TENDER_AXLE_Z = TRACK_GROOVE_Z + TENDER_WHEEL_D / 2.0  # 18.10mm

# N20 Dual-Shaft Gearmotor (FDM-calibrated push-on D-shaft with dogbone corner reliefs!)
N20_W = 10.4
N20_H = 12.0
N20_GEARBOX_REAR_OF_SHAFT = 4.2   # Flipped forward: gearbox is at rear axle, can extends +Y!
N20_BODY_FRONT_OF_SHAFT = 29.8
N20_SHAFT_D = 3.24                # Tightened + dogbone-relieved + crush ribs for firm hand push-on grip!
N20_SHAFT_FLAT = 2.72

# Free-Rolling Printed Axle Pin & Bore Clearances (FDM-calibrated zero-sanding fit!)
AXLE_PIN_D = 2.80                 # Tapered lead-in tips for clean push-in assembly
CHASSIS_AXLE_BORE_D = 3.85        # Generous horizontal bore for silky free-rolling fit
SMALL_WHEEL_BORE_D = 3.02         # Tightened vertical bore for firm grip on Ø2.80mm through-axle pin
W1_MID_WHEEL_BORE_D = 3.45        # Free-spinning bore over Ø2.70mm stub axle journal
M2_PILOT_BORE_D = 1.75            # Self-tapping FDM pilot bore so M2 threads bite firmly in PLA/PETG
M2_CLEARANCE_BORE_D = 2.20        # Clean slip-fit through-hole in upper bodies without slop
FILAMENT_PIN_CHASSIS_D = 1.95     # Snug push-in retention bore for Ø1.75mm filament coupler pivot pin
FILAMENT_PIN_PIVOT_D = 2.15       # Free-pivoting clearance bore for Ø1.75mm filament in coupler eyes

# =============================================================================
# WAGON 1 (STEAM LOCOMOTIVE) ENVELOPE: Y in [+15.0, +110.5] (95.5mm sleek body!)
# =============================================================================
W1_Y_MIN = 15.0
W1_Y_MAX = 110.5
W1_REAR_AXLE_Y = 38.0           # Ø28mm drive wheels (Y in [24.0, 52.0])
W1_MID_AXLE_Y = 65.5            # Ø22mm free-spinning coupled wheels (Y in [54.5, 76.5])
W1_FRONT_AXLE_Y = 89.5          # Ø20mm pony wheels (Y in [79.5, 99.5]) -> 51.5mm nimble wheelbase!
W1_CAB_Y_MAX = 60.5             # Cab + Firebox rear dry bay (waterproof bulkhead at Y=58.3..60.5)
W1_CAB_MATE_Z = 38.20           # Clears Ø28mm rear wheel + tire tops (37.27) by +0.93mm
W1_CAB_FLOOR_Z = 39.80          # Dry electronics floor inside Cab + Firebox
W1_CAB_TOP_Z = 59.40            # Sleeker lower cab height (Roof snaps on above -> peak Z=64.8!)

W1_BOILER_Y0 = 60.8             # Monolithic Support-Free Watertight Boiler + Water Tank (46.4mm long)
W1_BOILER_Y1 = 107.2
W1_BOILER_BASE_Z = 32.80        # Clears Ø22mm mid (31.10), Ø20mm front (29.10), & N20 (29.10)!
W1_BOILER_CZ = 46.20            # Sleek classic boiler centerline
W1_BOILER_R = 15.80             # Ø31.6mm sleek cylindrical steam boiler (down from Ø34.0mm!)
BOILER_WALL = 1.65              # Thinner 1.65mm watertight side/bottom walls (1.80mm ends) -> >=22.8 mL!
BOILER_END_WALL = 1.80

W1_CHIMNEY_Y = 93.0             # Finer tapered Front Piezo Smokestack (Schornstein)
W1_REFILL_Y = 71.5              # Compact Closeable Refill Chimney (Dampfdom / Steam Dome)

# Wagon 1 Component Dimensions (mm)
SEEED_L = 40.5                  # Seeed Grove - Water Atomization v1.0 (40.0 x 20.0 x 10.0mm) - FLAT & CENTERED in Cab!
SEEED_W = 20.5
BOOST_L = 43.0                  # 5V Step-Up Boost (up to 42.6 x 17.5 x 7.5mm MT3608/XL6009) - FLAT on lower shelf!
BOOST_W = 18.0
LED_STRIP_W = 10.8              # Fits 9x9mm / 10x10mm / 10x12mm cuttable WS2812B strip segments!
LED_STRIP_T = 3.0               # Slot thickness for 1.6mm 5050 LED + PCB + solder joints
PIEZO_OD = 20.6                 # Ø20mm silicone ring holding Ø16mm ceramic ultrasonic mesh disc
WICK_ID = 8.4                   # Fits standard Ø7.5-8.0mm humidifier cotton filter stick
FRONT_LED_X = 11.2              # Slimmed front lantern X center

W1_CAB_POSTS = [
    (-13.8, 18.2),
    ( 13.8, 18.2),
    (-14.0, 57.8),
    ( 14.0, 57.8),
]

# =============================================================================
# WAGON 2 (COAL TENDER) ENVELOPE: Y in [-103.5, 0.0] (103.5mm sleek narrow body!)
# =============================================================================
W2_Y_MIN = -103.5
W2_Y_MAX = 0.0
W2_REAR_AXLE_Y = -84.5          # Ø18mm tender wheels (Y in [-93.5, -75.5])
W2_FRONT_AXLE_Y = -23.5         # Ø18mm tender wheels (Y in [-32.5, -14.5]) -> 61.0mm nimble wheelbase!
W2_DECK_MATE_Z = 32.60          # Sleek lower profile (+5.5mm over Ø18mm wheels!)
W2_DECK_FLOOR_Z = 34.20         # Battery, Speaker & ESP floor
W2_RIM_TOP_Z = 55.80            # Exposed flared coal-bunker wall top (9.0mm lower than Loco cab roof!)

# Exact XFW-ETLIVE RC522 Mini rotated LENGTHWISE (25.1 x 37.5 x 3.0mm -> pocket 25.6 x 38.0mm!)
RC522_X = 25.6
RC522_Y = 38.0
RC522_CENTER_Y = -54.0          # Y in [-73.0, -35.0] -> cleanly clear of both Ø18mm wheel arches!
RC522_Z_BOT = 17.50             # +5.50mm above wood track (optimal RFID read distance)

# Exact 6.5mm Flanged Pogo Pins (Ø1.50mm barrel, Ø0.90x2.00mm plunger, Ø2.04mm flange)
POGO_Y = -14.0                  # Centered in open front tray (-17.2..-10.8), dead-on charging bump!
POGO_XS = [-6.50, 0.00, 6.50]
POGO_TIP_Z = 13.53              # +1.53mm CLEAR above Z=12.00 wood | 1.47mm firm compression on Z=15.00 bump!
POGO_FLANGE_SEAT_Z = 18.60      # Open-air flat deck (2.10mm thick below flange -> 2.97mm protrudes below bottom!)
POGO_BARREL_BORE_D = 1.85       # FDM-calibrated zero-drill fit for Ø1.50mm barrel (Ø2.04mm flange catches solidly!)

# 18650 Battery Holder (21.5 x 77.5 x 21.5mm + tol) shifted left so right side stays open!
BAT_HOLDER_X = 22.1
BAT_HOLDER_Y = 78.4
BAT_X_LO = -14.7                # Leaves 0.3mm tuck inside X=-15.0 left wall
BAT_X_HI = BAT_X_LO + BAT_HOLDER_X  # +7.4mm
BAT_Y_MIN = -101.8
BAT_Y_MAX = BAT_Y_MIN + BAT_HOLDER_Y  # -23.4mm

# Waveshare 2030 Cavity Speaker (30.0 x 20.0 x 5.5mm), vertical at BACK-RIGHT!
# Reclaims the entire mid/front right bay (Y in [-70.2, -23.4]) for wires & voltage dividers!
SPK_THICK = 5.9
SPK_LEN = 30.6
SPK_X_LO = 8.8                  # 1.4mm partition between Battery (+7.4) and Speaker (+8.8)!
SPK_X_HI = SPK_X_LO + SPK_THICK  # +14.7mm (leaves 0.3mm inside +15.0 inner wall)
SPK_Y_CENTER = -86.5            # Y in [-101.8, -71.2] (back-right corner!)

# XIAO ESP32-C6 transverse in Spacious Front Wiring Bay (21.0 x 17.5 x 4.0mm, USB-C facing +X right!)
XIAO_Y_CENTER = -12.0           # Y in [-20.75, -3.25] inside [-22.4, -1.6] bay (spacious wire clearance!)
XIAO_Z_BOT = 40.50              # Giant 15.1mm deep open under-XIAO wire plenum + 11mm top headroom!

TP4056_Z_BOT = 26.80            # Rear mid-deck (leaves solid 1.4mm roof over rear coupler & 6.7mm over rear axle!)
MAX_Z_BOT = 22.40               # Mid-deck left directly above RC522 roof

W2_DECK_POSTS = [
    (-14.4, -98.2),
    ( 14.4, -98.2),
    (-13.2, -37.2),
    ( 13.2, -37.2),
]

# Universal Coupler Pivot Coordinates
COUP_W1_REAR_PIVOT_Y = W1_Y_MIN + 3.5     # +18.5mm
COUP_W2_FRONT_PIVOT_Y = W2_Y_MAX - 3.5    # -3.5mm -> 22.0mm pivot-to-pivot, 15.0mm inter-wagon gap!
COUP_W2_REAR_PIVOT_Y = W2_Y_MIN + 3.5     # -100.0mm


# =============================================================================
# GEOMETRY PRIMITIVES
# =============================================================================
def box(x0, x1, y0, y1, z0, z1):
    return m3d.Manifold.cube([x1 - x0, y1 - y0, z1 - z0], False).translate([x0, y0, z0])


def cyl_z(x, y, z0, z1, d, segs=48):
    return m3d.Manifold.cylinder(z1 - z0, d / 2.0, d / 2.0, segs, False).translate([x, y, z0])


def cone_z(x, y, z0, z1, d0, d1, segs=48):
    return m3d.Manifold.cylinder(z1 - z0, d0 / 2.0, d1 / 2.0, segs, False).translate([x, y, z0])


def cyl_x(x0, x1, y, z, d, segs=64):
    return (
        m3d.Manifold.cylinder(x1 - x0, d / 2.0, d / 2.0, segs, False)
        .rotate([0, 90, 0])
        .translate([x0, y, z])
    )


def cone_x(x0, x1, y, z, d0, d1, segs=48):
    return (
        m3d.Manifold.cylinder(x1 - x0, d0 / 2.0, d1 / 2.0, segs, False)
        .rotate([0, 90, 0])
        .translate([x0, y, z])
    )


def cyl_y(x, y0, y1, z, d, segs=48):
    return (
        m3d.Manifold.cylinder(y1 - y0, d / 2.0, d / 2.0, segs, False)
        .rotate([-90, 0, 0])
        .translate([x, y0, z])
    )


def sphere_at(x, y, z, d, segs=36):
    return m3d.Manifold.sphere(d / 2.0, segs).translate([x, y, z])


def extrude_xz_along_y(pts_xz, y0, y1):
    """Watertight extrusion of a star-shaped 2D XZ polygon along [y0, y1]."""
    n = len(pts_xz)
    cx = sum(p[0] for p in pts_xz) / n
    cz = sum(p[1] for p in pts_xz) / n
    verts = (
        [[cx, y0, cz]]
        + [[p[0], y0, p[1]] for p in pts_xz]
        + [[cx, y1, cz]]
        + [[p[0], y1, p[1]] for p in pts_xz]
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


def torus_x(cx, cy, cz, major_r, minor_r, segs_u=64, segs_v=20):
    """Build a watertight torus revolving around the X axis (for rubber traction O-ring mockup)."""
    verts = []
    tris = []
    for i in range(segs_u):
        u = 2.0 * math.pi * i / segs_u
        cu, su = math.cos(u), math.sin(u)
        for j in range(segs_v):
            v = 2.0 * math.pi * j / segs_v
            cv, sv = math.cos(v), math.sin(v)
            r = major_r + minor_r * cv
            x = cx + minor_r * sv
            y = cy + r * cu
            z = cz + r * su
            verts.append([x, y, z])
    for i in range(segs_u):
        ni = (i + 1) % segs_u
        for j in range(segs_v):
            nj = (j + 1) % segs_v
            a = i * segs_v + j
            b = ni * segs_v + j
            c = ni * segs_v + nj
            d = i * segs_v + nj
            tris.append([a, b, c])
            tris.append([a, c, d])
    return m3d.Manifold(
        m3d.Mesh(vert_properties=np.array(verts, dtype=np.float32), tri_verts=np.array(tris, dtype=np.uint32))
    )


def d_shaft_cutout_x(x0, x1, y, z, d=N20_SHAFT_D, flat=N20_SHAFT_FLAT, segs=48):
    """D-shaft cutout with Ø0.65mm dogbone corner reliefs + 3 axial 0.08mm crush ribs for firm hand push-on grip."""
    c = cyl_x(x0, x1, y, z, d, segs)
    dz = flat - d / 2.0
    z_flat = z + dz
    trim = box(x0 - 0.5, x1 + 0.5, y - d, y + d, z_flat, z + d)
    dy = math.sqrt(max(0.0, (d / 2.0) ** 2 - dz ** 2))
    dog_l = cyl_x(x0, x1, y - dy, z_flat, 0.65, 20)
    dog_r = cyl_x(x0, x1, y + dy, z_flat, 0.65, 20)
    cutout = (c - trim) + dog_l + dog_r
    # 3 subtle axial crush ribs (-Z opposite flat, -Y, +Y) protruding 0.08mm inward
    # -> Ø3.08mm across side ribs, 2.64mm flat-to-bottom-rib (firm grip across FDM tolerances!)
    r_rib = 0.30
    off = d / 2.0 + r_rib - 0.08
    ribs = (
        cyl_x(x0, x1, y, z - off, 2.0 * r_rib, 16)
        + cyl_x(x0, x1, y - off, z, 2.0 * r_rib, 16)
        + cyl_x(x0, x1, y + off, z, 2.0 * r_rib, 16)
    )
    return cutout - ribs


def front_bevel_cut(cut_val, z0, z1):
    """
    Watertight left & right 45-deg triangular prisms shaving off |X| + Y > cut_val.
    Applying matched cut_val to outer shell (C) and inner cavity (C - wall*sqrt(2))
    produces sleek, 100% solid & intact diagonal front corners for tight BRIO R110 curves!
    """
    def prism(p0, p1, p2):
        v = np.array([
            [p0[0], p0[1], z0], [p1[0], p1[1], z0], [p2[0], p2[1], z0],
            [p0[0], p0[1], z1], [p1[0], p1[1], z1], [p2[0], p2[1], z1],
        ], dtype=np.float32)
        t = np.array([
            [0, 2, 1], [3, 4, 5],
            [0, 1, 4], [0, 4, 3],
            [1, 2, 5], [1, 5, 4],
            [2, 0, 3], [2, 3, 5],
        ], dtype=np.uint32)
        return m3d.Manifold(m3d.Mesh(vert_properties=v, tri_verts=t))

    y_hi = 6.0
    x_hi = 26.0
    right = prism((cut_val - y_hi, y_hi), (x_hi, cut_val - x_hi), (x_hi, y_hi))
    left = prism((-(cut_val - y_hi), y_hi), (-x_hi, y_hi), (-x_hi, cut_val - x_hi))
    return right + left


def add_buffers(y_face, direction=1):
    """Sculpted classic European railway buffers (stalk + flanged disc) on a buffer beam."""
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


def make_clevis_cut(y_face, direction=-1, z_top_open=26.6):
    """
    Standardized Universal Coupler Socket cutout:
      - Horizontal clevis slot (Z in [19.4, 25.6], X in [-6.4, +6.4], 8.8mm deep)
      - Vertical Ø1.75mm filament pivot pin bore (Ø1.95mm snug retention at 3.5mm from y_face)
      - Central wire pass-through tunnel behind clevis (X in [-3.4, +3.4], Z in [20.0, 25.2])
    """
    if direction < 0:
        y_slot0, y_slot1 = y_face - 1.0, y_face + 8.8
        y_piv = y_face + 3.5
        y_wire0, y_wire1 = y_face + 8.0, y_face + 14.5
    else:
        y_slot0, y_slot1 = y_face - 8.8, y_face + 1.0
        y_piv = y_face - 3.5
        y_wire0, y_wire1 = y_face - 14.5, y_face - 8.0

    slot = box(-6.4, 6.4, y_slot0, y_slot1, COUPLER_CENTER_Z - 3.5, COUPLER_CENTER_Z + 3.5)
    flare_w = 8.4
    if direction < 0:
        flare = box(-flare_w, flare_w, y_face - 1.0, y_face + 2.0, COUPLER_CENTER_Z - 3.5, COUPLER_CENTER_Z + 3.5)
    else:
        flare = box(-flare_w, flare_w, y_face - 2.0, y_face + 1.0, COUPLER_CENTER_Z - 3.5, COUPLER_CENTER_Z + 3.5)
    pin_bore = cyl_z(0.0, y_piv, CHASSIS_BOTTOM_Z - 0.5, z_top_open + 1.5, FILAMENT_PIN_CHASSIS_D, 32)
    wire_tunnel = box(-3.4, 3.4, y_wire0, y_wire1, COUPLER_CENTER_Z - 2.7, COUPLER_CENTER_Z + 2.9)
    return slot + flare + pin_bore + wire_tunnel


# =============================================================================
# WAGON 1 - PART 1: LOCOMOTIVE LOWER CHASSIS (3-AXLE DRIVE, HW-627, LEDS, SMOKEBOX)
# =============================================================================
def build_w1_lower_chassis():
    # 1. Central narrow frame spine (uniform X in [-9.8, +9.8], Y in [15.0, 110.5])
    spine_rear = box(-9.8, 9.8, W1_Y_MIN, 74.0, CHASSIS_BOTTOM_Z, 29.30)
    spine_front = box(-9.8, 9.8, 74.0, W1_Y_MAX, CHASSIS_BOTTOM_Z, W1_BOILER_BASE_Z)

    # 2. Rear cab under-frame (behind Ø28mm rear wheels: Y in [15.0, 22.6])
    rear_block = box(-16.9, 16.9, W1_Y_MIN, 22.6, CHASSIS_BOTTOM_Z, W1_CAB_MATE_Z)

    # 3. Mid-frame deck & Front-Cab support posts (above rear & mid wheel arches, Y in [50.8, 60.8])
    mid_block = box(-9.8, 9.8, 50.8, 74.0, CHASSIS_BOTTOM_Z, W1_BOILER_BASE_Z)
    mid_post_l = box(-16.9, -9.8, 50.8, 60.8, 32.00, W1_CAB_MATE_Z)
    mid_post_r = box(  9.8, 16.9, 50.8, 60.8, 32.00, W1_CAB_MATE_Z)

    # 4. Sleek Grounded Side Running Boards (Umlaufbleche) + Under-Deck Web + Steam Cylinders
    #    Inner edge at ±10.85 locates the boiler saddle cleanly (zero separate floating rails!).
    under_deck = box(-16.9, 16.9, 60.5, 100.5, 32.00, W1_BOILER_BASE_Z)
    run_board_l = box(-16.9, -10.85, 60.5, W1_Y_MAX, 32.00, 34.40)
    run_board_r = box( 10.85, 16.9,  60.5, W1_Y_MAX, 32.00, 34.40)
    cyl_l = cyl_y(-16.1, 82.0, 96.0, 24.5, 3.6, 32) + box(-16.9, -15.3, 83.0, 95.0, 24.5, 32.00)
    cyl_r = cyl_y( 16.1, 82.0, 96.0, 24.5, 3.6, 32) + box( 15.3,  16.9, 83.0, 95.0, 24.5, 32.00)

    # 5. Lower-Deck Flat Board Cradles (100% BELOW Cab Floor & Boiler -> ZERO boards in Cab windows!):
    #    - 5V Step-Up Boost (up to 42.6 x 17.5 x 7.5mm) FLAT above N20 motor: X in [-9.0, +9.0], Y in [17.0, 60.4]
    #    - HW-627 DRV8833 (16.0 x 18.5 x 4.0mm) FLAT ahead of N20 motor: X in [-8.3, +8.3], Y in [68.8, 87.8]
    boost_shelf = box(-9.8, 9.8, 16.8, 60.8, 29.30, 30.20)
    boost_wall_l = box(-9.8, -9.0, 16.8, 60.8, 30.20, W1_BOILER_BASE_Z)
    boost_wall_r = box( 9.0,  9.8, 16.8, 60.8, 30.20, W1_BOILER_BASE_Z)

    # 6. Sleeker Front Buffer Beam (high Z=19.00 nose clearance!), Smokebox Front Plate & WS2812 Front Lanterns
    front_beam = box(-16.9, 16.9, 100.0, W1_Y_MAX, 19.00, W1_BOILER_BASE_Z)
    smokebox_cyl = cyl_y(0.0, 107.2, 109.8, W1_BOILER_CZ, W1_BOILER_R * 2.0, 64)
    smokebox_base = box(-14.2, 14.2, 107.2, 109.8, W1_BOILER_BASE_Z, W1_BOILER_CZ)
    smokebox_trim = (
        m3d.Manifold.cylinder(1.2, 12.2, 11.2, 48, False)
        .rotate([-90, 0, 0])
        .translate([0.0, 109.6, W1_BOILER_CZ])
    )
    smokebox_wheel = cyl_y(0.0, 110.6, 111.6, W1_BOILER_CZ, 4.6, 24) + box(
        -4.0, 4.0, 110.6, 111.6, W1_BOILER_CZ - 0.7, W1_BOILER_CZ + 0.7
    )
    # Finer lower front steam lantern drums (LED 0 Left & LED 1 Right at X=+/-11.2, Z=27.2)
    lamp_l = cyl_y(-FRONT_LED_X, 108.5, 112.5, 27.2, 7.4, 36)
    lamp_r = cyl_y( FRONT_LED_X, 108.5, 112.5, 27.2, 7.4, 36)
    front_buffers = add_buffers(W1_Y_MAX, direction=1)

    # 7. High-Clearance Slatted Steam Cowcatcher (Schienenräumer at Z=19.00 -> +4.8mm over charging pad!)
    plow_verts = np.array([
        [-15.8, 110.0, 19.00], [15.8, 110.0, 19.00], [0.0, 114.0, 19.00],
        [-14.4, 110.0, 23.00], [14.4, 110.0, 23.00], [0.0, 112.5, 23.00],
    ], dtype=np.float32)
    plow_tris = np.array([
        [0, 2, 1], [3, 4, 5],
        [0, 1, 4], [0, 4, 3],
        [1, 2, 5], [1, 5, 4],
        [2, 0, 3], [2, 3, 5],
    ], dtype=np.uint32)
    cowcatcher = m3d.Manifold(m3d.Mesh(vert_properties=plow_verts, tri_verts=plow_tris))
    plow_slots = m3d.Manifold()
    for sx in (-9.2, -4.6, 4.6, 9.2):
        plow_slots = plow_slots + box(sx - 0.9, sx + 0.9, 110.3, 115.0, 19.7, 22.3)
    cowcatcher = cowcatcher - plow_slots

    body = (
        spine_rear + spine_front + rear_block + mid_block
        + mid_post_l + mid_post_r
        + under_deck + run_board_l + run_board_r + cyl_l + cyl_r
        + boost_shelf + boost_wall_l + boost_wall_r
        + front_beam + smokebox_cyl + smokebox_base + smokebox_trim
        + smokebox_wheel + lamp_l + lamp_r + front_buffers + cowcatcher
    )

    cuts = m3d.Manifold()

    # A. N20 Dual-Shaft Motor Cradle (flipped forward: gearbox at Y=38.0, can forward to Y=67.8!)
    n20_y0 = W1_REAR_AXLE_Y - N20_GEARBOX_REAR_OF_SHAFT   # 33.8mm
    n20_y1 = W1_REAR_AXLE_Y + N20_BODY_FRONT_OF_SHAFT     # 67.8mm
    cuts = cuts + box(-N20_W / 2.0, N20_W / 2.0, n20_y0, n20_y1, CHASSIS_BOTTOM_Z - 1.0, 29.30)
    # Bottom-open central terminal & rear-shaft relief slot for vertically aligned pins (leaves 3.0mm shoulders at ±2.2..±5.2!)
    cuts = cuts + box(-2.2, 2.2, n20_y1 - 0.5, n20_y1 + 2.5, CHASSIS_BOTTOM_Z - 1.0, 29.30)
    # Widened shaft/bushing drop-in slot (±2.7mm) so brass gearbox bushings never snag!
    cuts = cuts + box(-11.0, 11.0, W1_REAR_AXLE_Y - 2.7, W1_REAR_AXLE_Y + 2.7, CHASSIS_BOTTOM_Z - 1.0, REAR_AXLE_Z + 2.7)
    # Clean Ø10.4mm wheel-hub clearance pockets starting at X=+/-6.0mm (0.8mm motor cheek, 0.2mm clear of hub)
    for sx in (-1, 1):
        hx0 = 6.0 if sx > 0 else -11.5
        hx1 = 11.5 if sx > 0 else -6.0
        cuts = cuts + cyl_x(hx0, hx1, W1_REAR_AXLE_Y, REAR_AXLE_Z, 10.4, 48)

    # B1. Middle Coupled Wheel Blind Stub-Axle Bores (Y=65.5, Z=20.10, Ø3.50mm from X=+/-6.2 outward -> 1.0mm wall to N20!)
    cuts = cuts + cyl_x(-11.0, -6.2, W1_MID_AXLE_Y, W1_MID_AXLE_Z, 3.50, 36)
    cuts = cuts + cyl_x(  6.2, 11.0, W1_MID_AXLE_Y, W1_MID_AXLE_Z, 3.50, 36)

    # B2. Front Free-Rolling Pony Axle Through-Bore (Y=89.5, Z=19.10, Ø3.85mm)
    cuts = cuts + cyl_x(-11.0, 11.0, W1_FRONT_AXLE_Y, W1_FRONT_AXLE_Z, CHASSIS_AXLE_BORE_D, 36)

    # C. Wheel Arch Clearances for ALL 3 Wheel Pairs (mid wheel arch Z_top=31.90 < 32.00 keeps under-deck uncut!)
    for sx in (-1, 1):
        x_lo = 10.0 if sx > 0 else -15.3
        x_hi = 15.3 if sx > 0 else -10.0
        cuts = cuts + cyl_x(x_lo, x_hi, W1_REAR_AXLE_Y, REAR_AXLE_Z, REAR_WHEEL_D + 2.6, 64)
        cuts = cuts + cyl_x(x_lo, x_hi, W1_MID_AXLE_Y, W1_MID_AXLE_Z, W1_MID_WHEEL_D + 1.6, 64)
        cuts = cuts + cyl_x(x_lo, x_hi, W1_FRONT_AXLE_Y, W1_FRONT_AXLE_Z, W1_FRONT_WHEEL_D + 1.6, 64)

    # D. Universal Rear Coupler Clevis + Wire Pass-Through + Vertical Cable Riser
    cuts = cuts + make_clevis_cut(W1_Y_MIN, direction=-1, z_top_open=38.5)
    cuts = cuts + box(-5.8, 5.8, 19.8, 25.5, 21.5, 39.0)
    cuts = cuts + box(-4.4, 4.4, 24.0, 34.5, 22.0, 29.30)

    # D2. Dedicated Cabin-to-Lower-Level LED Cable Chutes!
    #     Drops directly from Cab Floor LED holes (X in [+/-10.4, +/-13.8], Y in [52.0, 55.2], Z=32.00..38.80)
    #     forward into covered side channels (X in [+/-10.0, +/-12.6], Y in [54.8, 63.5], Z=32.00..35.00)
    #     and turns inward ahead of 5V Boost (Y in [60.8, 64.5], Z=29.30..33.00) into center trough!
    for sx in (-1, 1):
        x_d0 = 10.4 if sx > 0 else -13.8
        x_d1 = 13.8 if sx > 0 else -10.4
        cuts = cuts + box(x_d0, x_d1, 52.0, 55.2, 32.00, 38.80)
        x_c0 = 10.0 if sx > 0 else -12.6
        x_c1 = 12.6 if sx > 0 else -10.0
        cuts = cuts + box(x_c0, x_c1, 54.8, 63.5, 32.00, 35.00)
    cuts = cuts + box(-12.6, 12.6, 60.8, 64.5, 29.30, 33.00)
    # Clean open-top longitudinal center wire trough (8.8mm wide, Z=29.30..33.00 -> coplanar with N20 roof 29.30!)
    cuts = cuts + box(-4.4, 4.4, 60.8, 102.5, 29.30, 33.00)

    # E. 2x BOTTOM-ENTRY SLIDE-IN WS2812B HEADLIGHT SLOTS (LED 0 Left & LED 1 Right!)
    for sx in (-FRONT_LED_X, FRONT_LED_X):
        cuts = cuts + box(sx - LED_STRIP_W / 2.0, sx + LED_STRIP_W / 2.0, 105.6, 108.6, CHASSIS_BOTTOM_Z - 1.0, 32.3)
        cuts = cuts + box(sx - 3.6, sx + 3.6, 103.0, 105.8, CHASSIS_BOTTOM_Z - 1.0, 22.8)
        cuts = cuts + cyl_y(sx, 108.4, 114.0, 27.2, 5.0, 32)
    # Clean open-top front cross wire trough right behind both LEDs
    cuts = cuts + box(-14.6, 14.6, 100.8, 105.6, 22.0, 35.5)

    # F. 4x M2 Mounting Screw Pilot Holes for W1_Loko_Cab_Body
    for px, py in W1_CAB_POSTS:
        cuts = cuts + cyl_z(px, py, W1_CAB_MATE_Z - 7.0, W1_CAB_MATE_Z + 1.0, M2_PILOT_BORE_D, 24)

    # G. Flat Lower-Deck Board Bays (100% below Cab & Boiler -> ZERO window obstruction!):
    #    1. 5V Step-Up Boost flat bay (Y in [17.0, 60.4] = 43.4mm long, X in [-9.0, +9.0], Z=30.2..39.0)
    cuts = cuts + box(-9.0, 9.0, 17.0, 60.4, 30.20, 39.0)
    #    2. HW-627 DRV8833 flat bay ahead of N20 terminal slot (Y in [71.3, 90.3], X in [-8.3, +8.3], Z=24.5..33.0)
    cuts = cuts + box(-8.3, 8.3, 71.3, 90.3, 24.5, 33.0)
    #       Short wire pass-through notch from N20 terminal slot directly into HW-627 bay!
    cuts = cuts + box(-2.2, 2.2, 70.0, 71.6, 24.5, 29.30)

    # Exact 45-deg saddle boiler clearance (+0.20mm radial clearance -> zero notches in running boards!)
    s2 = math.sqrt(2.0) / 2.0
    R_clr = W1_BOILER_R + 0.20
    xt = R_clr * s2
    zt = W1_BOILER_CZ - R_clr * s2
    x_foot = xt - (zt - W1_BOILER_BASE_Z)
    pts_clr = [(x_foot, W1_BOILER_BASE_Z)]
    for i in range(65):
        ang = math.radians(-45.0 + 270.0 * i / 64.0)
        pts_clr.append((R_clr * math.cos(ang), W1_BOILER_CZ + R_clr * math.sin(ang)))
    pts_clr.append((-x_foot, W1_BOILER_BASE_Z))
    boiler_clear = extrude_xz_along_y(pts_clr, W1_BOILER_Y0 - 0.2, W1_BOILER_Y1 + 0.2)
    cuts = cuts + boiler_clear

    return body - cuts


def build_w1_led_slot_plug(sx=-FRONT_LED_X):
    """Tiny snap-in bottom retaining plug for Front Headlight WS2812B slide-in slot (flush at Z=19.00!)."""
    plug = box(sx - LED_STRIP_W / 2.0 + 0.15, sx + LED_STRIP_W / 2.0 - 0.15, 105.75, 108.45, 19.00, 21.85)
    wire_cut = box(sx - 2.6, sx + 2.6, 105.2, 107.0, 18.50, 22.1)
    return plug - wire_cut


# =============================================================================
# WAGON 1 - PART 2: LOCOMOTIVE CAB & FIREBOX DRY ELECTRONICS BODY
# =============================================================================
def build_w1_cab_body():
    outer = box(-16.9, 16.9, W1_Y_MIN, W1_CAB_Y_MAX, W1_CAB_MATE_Z, W1_CAB_TOP_Z)
    belt_l = box(-17.4, -16.7, W1_Y_MIN, W1_CAB_Y_MAX, 46.2, 47.8)
    belt_r = box( 16.7,  17.4, W1_Y_MIN, W1_CAB_Y_MAX, 46.2, 47.8)
    outer = outer + belt_l + belt_r

    # Dry interior cavity (X in [-15.2, +15.2], Y in [16.6, 58.3], solid 2.2mm waterproof front bulkhead!)
    inner = box(-15.2, 15.2, 16.6, 58.3, W1_CAB_FLOOR_Z, W1_CAB_TOP_Z + 2.0)

    # Low Centered Locating Rails for Seeed Grove - Water Atomization v1.0 (aligned with LED hole X=±10.40)
    seeed_rail_l = box(-11.8, -10.40, 19.0, 50.5, W1_CAB_FLOOR_Z, W1_CAB_FLOOR_Z + 3.0)
    seeed_rail_r = box( 10.40,  11.8, 19.0, 50.5, W1_CAB_FLOOR_Z, W1_CAB_FLOOR_Z + 3.0)

    # Integrated Top-Loading Slide-In Firebox Holder for 3rd WS2812B LED (LED 2 = Cabin / Firebox Glow!)
    led2_housing = box(-6.6, 6.6, 53.8, 58.3, 48.2, 58.6)
    led2_slot = box(-LED_STRIP_W / 2.0, LED_STRIP_W / 2.0, 55.2, 58.3, 48.8, 60.0)
    led2_window = box(-3.6, 3.6, 53.2, 55.8, 50.2, 57.2)
    led2_wire = box(-2.4, 2.4, 55.0, 58.3, 47.2, 49.4)
    led2_holder = led2_housing - led2_slot - led2_window - led2_wire

    cab = (outer - inner) + seeed_rail_l + seeed_rail_r + led2_holder

    cuts = m3d.Manifold()

    # Twin classic arched side cab windows (sill Z=49.8 -> 100% unobstructed view through upper cab!)
    for sx in (-1, 1):
        x0 = -18.0 if sx < 0 else 14.8
        x1 = -14.8 if sx < 0 else 18.0
        for wy in (24.5, 36.8):
            cuts = cuts + box(x0, x1, wy - 3.8, wy + 3.8, 49.8, 54.8)
            cuts = cuts + cyl_x(x0, x1, wy, 54.8, 7.6, 28)

    # Twin rear cab windows
    for sx in (-7.6, 7.6):
        cuts = cuts + box(sx - 2.8, sx + 2.8, W1_Y_MIN - 1.0, 17.2, 49.8, 54.4)
        cuts = cuts + cyl_y(sx, W1_Y_MIN - 1.0, 17.2, 54.4, 5.6, 24)

    # Floor wire pass-through slots:
    #   1. Rear Coupler Riser down to Boost & Tender drawbar
    cuts = cuts + box(-5.6, 5.6, 19.8, 25.5, W1_CAB_MATE_Z - 1.0, W1_CAB_FLOOR_Z + 1.0)
    #   2. Twin Dedicated Front-Cab LED Cable Holes down to lower-level center & front LED troughs!
    cuts = cuts + box(-13.8, -10.4, 52.0, 55.2, W1_CAB_MATE_Z - 1.0, W1_CAB_FLOOR_Z + 1.0)
    cuts = cuts + box( 10.4,  13.8, 52.0, 55.2, W1_CAB_MATE_Z - 1.0, W1_CAB_FLOOR_Z + 1.0)

    # Piezo 2-wire entry notch on front bulkhead matching boiler shoulder groove (high at Z=56.2..60.0 -> above water!)
    cuts = cuts + box(-11.8, -8.8, 57.5, 61.5, 56.2, W1_CAB_TOP_Z + 1.0)

    # 4x M2 screw through-holes
    for px, py in W1_CAB_POSTS:
        cuts = cuts + cyl_z(px, py, W1_CAB_MATE_Z - 1.0, W1_CAB_FLOOR_Z + 1.0, M2_CLEARANCE_BORE_D, 24)

    return cab - cuts


# =============================================================================
# WAGON 1 - PART 3: REMOVABLE ARCHED CAB ROOF (SLEEKER RUNDDACH)
# =============================================================================
def build_w1_cab_roof():
    arch_outer = cyl_y(0.0, 13.6, 60.8, 30.8, 64.0, 72)
    arch_clip = box(-17.7, 17.7, 13.6, 60.8, W1_CAB_TOP_Z, 65.5)
    canopy = arch_outer ^ arch_clip
    vent = box(-3.8, 3.8, 20.0, 52.0, 62.6, 64.8)

    lip_outer = box(-14.9, 14.9, 16.9, 58.0, W1_CAB_TOP_Z - 2.2, W1_CAB_TOP_Z + 1.0)
    lip_inner = box(-13.1, 13.1, 18.7, 56.2, W1_CAB_TOP_Z - 3.0, W1_CAB_TOP_Z + 1.5)
    lip = lip_outer - lip_inner
    # Clear both Firebox LED 2 holder & piezo side wire notch
    front_clear = (
        box(-7.0, 7.0, 53.5, 59.0, W1_CAB_TOP_Z - 3.0, W1_CAB_TOP_Z + 1.5)
        + box(-12.2, -8.4, 56.0, 59.0, W1_CAB_TOP_Z - 3.0, W1_CAB_TOP_Z + 1.5)
    )

    return canopy + vent + (lip - front_clear)


# =============================================================================
# WAGON 1 - PART 4: SUPPORT-FREE WATERTIGHT BOILER RESERVOIR & FINER CHIMNEYS
# =============================================================================
def build_w1_boiler_watertank():
    s2 = math.sqrt(2.0) / 2.0
    R_out = W1_BOILER_R
    cz = W1_BOILER_CZ
    base_z = W1_BOILER_BASE_Z

    # Outer boiler cross-section with exact 45-deg lower saddle transition -> ZERO external overhangs!
    xt = R_out * s2
    zt = cz - R_out * s2
    x_foot = xt - (zt - base_z)
    pts_out = [(x_foot, base_z)]
    for i in range(65):
        ang = math.radians(-45.0 + 270.0 * i / 64.0)
        pts_out.append((R_out * math.cos(ang), cz + R_out * math.sin(ang)))
    pts_out.append((-x_foot, base_z))
    boiler = extrude_xz_along_y(pts_out, W1_BOILER_Y0, W1_BOILER_Y1)

    # Crisp subtle boiler bands (clipped above Z=37, clear of piezo wire cross-groove at Y=81..84!)
    for by in (67.0, 79.8, 99.5):
        band = cyl_y(0.0, by - 0.85, by + 0.85, cz, R_out * 2.0 + 0.9, 72) ^ box(
            -18.0, 18.0, by - 0.85, by + 0.85, 37.0, 66.0
        )
        boiler = boiler + band

    # Finer Tapered Front Piezo Smokestack (Schornstein) at Y = 93.0
    stack_base = cone_z(0.0, W1_CHIMNEY_Y, 56.0, 62.0, 20.8, 17.6, 56)
    stack_flare = cone_z(0.0, W1_CHIMNEY_Y, 61.5, 64.6, 17.6, 23.6, 56)
    stack_body = cyl_z(0.0, W1_CHIMNEY_Y, 64.5, 69.0, 23.6, 56)

    # Compact Rear Closeable Refill Chimney (Dampfdom / Steam Dome collar) at Y = 71.5
    dome_base = cone_z(0.0, W1_REFILL_Y, 56.0, 62.0, 17.4, 15.4, 48)
    dome_collar = cyl_z(0.0, W1_REFILL_Y, 61.8, 66.8, 15.4, 48)

    solid = boiler + stack_base + stack_flare + stack_body + dome_base + dome_collar

    # 100% Support-Free Internal Water Cavity (1.65mm walls, 1.80mm ends, exact 45-deg vaulted roof!)
    R_in = R_out - BOILER_WALL
    z_in_bot = base_z + BOILER_WALL
    xt_in = R_in * s2
    zt_in_bot = cz - R_in * s2
    x_in_foot = xt_in - (zt_in_bot - z_in_bot)
    z_roof_top = cz + R_in
    x_bridge = 2.6
    d = R_in + x_bridge
    disc = d * d - 2.0 * (d * d - R_in * R_in)
    x_v = (d + math.sqrt(disc)) / 2.0
    z_v = cz + d - x_v
    ang_v = math.degrees(math.atan2(z_v - cz, x_v))

    pts_in = [(x_in_foot, z_in_bot)]
    for i in range(33):
        ang = math.radians(-45.0 + (ang_v - (-45.0)) * i / 32.0)
        pts_in.append((R_in * math.cos(ang), cz + R_in * math.sin(ang)))
    pts_in.append((x_bridge, z_roof_top))
    pts_in.append((-x_bridge, z_roof_top))
    for i in range(33):
        ang = math.radians((180.0 - ang_v) + (225.0 - (180.0 - ang_v)) * i / 32.0)
        pts_in.append((R_in * math.cos(ang), cz + R_in * math.sin(ang)))
    pts_in.append((-x_in_foot, z_in_bot))

    tank_cavity = extrude_xz_along_y(pts_in, W1_BOILER_Y0 + BOILER_END_WALL, W1_BOILER_Y1 - BOILER_END_WALL)

    # Grounded Support-Free Cotton Wick Guide Tube (fuses solidly into Z=34.45 floor with 45-deg peaked intakes!)
    wick_tube_outer = cyl_z(0.0, W1_CHIMNEY_Y, z_in_bot - 0.5, 64.5, 11.0, 40)
    intake_prof = [
        (-1.3, z_in_bot),
        ( 1.3, z_in_bot),
        ( 1.3, z_in_bot + 4.5),
        ( 0.0, z_in_bot + 5.8),
        (-1.3, z_in_bot + 4.5),
    ]
    intake_x = extrude_xz_along_y(intake_prof, W1_CHIMNEY_Y - 7.0, W1_CHIMNEY_Y + 7.0)
    intake_y = extrude_xz_along_y(intake_prof, -7.0, 7.0).rotate([0, 0, 90]).translate([0.0, W1_CHIMNEY_Y, 0.0])
    wick_tube = wick_tube_outer - intake_x - intake_y

    hollow = (solid - tank_cavity) + wick_tube

    cuts = m3d.Manifold()
    # Cotton Wick Bore + small air-equalization vent (stays well inside solid chimney neck!)
    cuts = cuts + cyl_z(0.0, W1_CHIMNEY_Y, z_in_bot, 64.60, WICK_ID, 40)
    cuts = cuts + cyl_z(5.0, W1_CHIMNEY_Y, 56.8, 64.60, 2.0, 16)

    # Self-supporting 45-deg internal chamfer stepping cleanly up to Piezo Silicone Seat (Ø20.6mm at Z=64.60..70.0)
    cuts = cuts + cyl_z(0.0, W1_CHIMNEY_Y, 61.0, 62.90, 14.2, 48)
    cuts = cuts + cone_z(0.0, W1_CHIMNEY_Y, 62.90, 64.60, 14.2, 18.0, 48)
    cuts = cuts + cyl_z(0.0, W1_CHIMNEY_Y, 64.60, 70.0, PIEZO_OD, 56)

    # Piezo 2-Wire Exit Slot & Shoulder Groove along thick boiler vault shoulder back to Cab
    cuts = cuts + box(-2.2, 2.2, W1_CHIMNEY_Y - 12.5, W1_CHIMNEY_Y - 7.0, 64.60, 70.0)
    cuts = cuts + box(-11.8, -1.5, 81.2, 84.0, 61.5, 66.5)
    cuts = cuts + box(-11.8, -8.8, W1_BOILER_Y0 - 0.5, 84.0, 56.2, 61.8)

    # Compact Closeable Refill Bore (Ø11.0mm straight into Water Reservoir!)
    cuts = cuts + cyl_z(0.0, W1_REFILL_Y, 55.0, 68.0, TANK_ORING_BORE_D, 48)

    return hollow - cuts, tank_cavity


# =============================================================================
# WAGON 1 - PART 5: SLEEKER CHIMNEY CROWN CAP (ENCAPSULATES PIEZO DISC!)
# =============================================================================
def build_w1_chimney_piezo_cap():
    outer_skirt = cyl_z(0.0, W1_CHIMNEY_Y, 67.5, 70.8, 25.4, 56)
    outer_flare = cone_z(0.0, W1_CHIMNEY_Y, 70.8, 74.2, 23.8, 26.0, 56)
    inner_clamp = cyl_z(0.0, W1_CHIMNEY_Y, 68.0, 71.2, PIEZO_OD - 0.35, 56)
    cap = outer_skirt + outer_flare + inner_clamp

    slip_bore = cyl_z(0.0, W1_CHIMNEY_Y, 67.0, 69.3, 23.95, 56) - cyl_z(0.0, W1_CHIMNEY_Y, 66.5, 70.0, PIEZO_OD - 0.35, 56)
    piezo_clear = cyl_z(0.0, W1_CHIMNEY_Y, 67.0, 68.2, PIEZO_OD, 56)
    mist_bore = cone_z(0.0, W1_CHIMNEY_Y, 68.1, 75.0, 14.4, 18.6, 56)
    wire_notch = box(-2.2, 2.2, W1_CHIMNEY_Y - 13.5, W1_CHIMNEY_Y - 7.0, 67.0, 69.8)

    return cap - slip_bore - piezo_clear - mist_bore - wire_notch


# =============================================================================
# WAGON 1 - PART 6: COMPACT REFILL CHIMNEY CAP (DAMPFDOM / STEAM DOME CAP)
# =============================================================================
def build_w1_refill_dome_cap():
    rim = cyl_z(0.0, W1_REFILL_Y, 66.8, 68.4, 16.2, 48)
    dome = sphere_at(0.0, W1_REFILL_Y, 63.8, 15.2, 40) ^ box(
        -10.0, 10.0, W1_REFILL_Y - 10.0, W1_REFILL_Y + 10.0, 67.8, 74.0
    )
    knurls = m3d.Manifold()
    for k in range(12):
        ang = math.radians(k * 30.0)
        kx = 8.1 * math.cos(ang)
        ky = W1_REFILL_Y + 8.1 * math.sin(ang)
        knurls = knurls + cyl_z(kx, ky, 66.9, 68.3, 1.2, 12)

    stem = cyl_z(0.0, W1_REFILL_Y, 61.6, 67.0, 10.72, 48)
    lead_in = cone_z(0.0, W1_REFILL_Y, 60.4, 61.7, 9.0, 10.72, 48)
    oring_groove = (
        cyl_z(0.0, W1_REFILL_Y, TANK_ORING_Z0, TANK_ORING_Z1, 11.2, 48)
        - cyl_z(0.0, W1_REFILL_Y, TANK_ORING_Z0 - 0.2, TANK_ORING_Z1 + 0.2, TANK_ORING_GROOVE_ID, 48)
    )

    return (rim + dome + knurls + stem + lead_in) - oring_groove


# =============================================================================
# WAGON 2 - PART 7: SLEEK TENDER LOWER CHASSIS (LENGTHWISE RC522 + Ø18MM WHEELS!)
# =============================================================================
def build_w2_tender_lower_chassis():
    # 1. Center RC522 + Mid-Deck block (X in [-16.8, 16.8], Y in [-74.0, -34.0]) + full-length
    #    flush side frame walls (X in [±15.0, ±16.8]) hiding all lower-level boards & cables!
    rc_housing = box(-16.8, 16.8, -74.0, -34.0, CHASSIS_BOTTOM_Z, MAX_Z_BOT)
    side_wall_l = box(-16.8, -15.0, W2_Y_MIN, W2_Y_MAX, CHASSIS_BOTTOM_Z, W2_DECK_MATE_Z)
    side_wall_r = box( 15.0,  16.8, W2_Y_MIN, W2_Y_MAX, CHASSIS_BOTTOM_Z, W2_DECK_MATE_Z)

    # 2. Rear spine between rear wheels (Y in [-103.5, -74.0], X in [-9.8, +9.8]) for TP4056 USB-C!
    rear_spine = box(-9.8, 9.8, W2_Y_MIN, -74.0, CHASSIS_BOTTOM_Z, TP4056_Z_BOT)
    rear_beam = box(-16.8, 16.8, W2_Y_MIN, -94.0, CHASSIS_BOTTOM_Z, W2_DECK_MATE_Z)

    # 3. Front spine between front wheels (Y in [-34.0, 0.0], X in [-9.8, +9.8])
    front_spine = box(-9.8, 9.8, -34.0, W2_Y_MAX, CHASSIS_BOTTOM_Z, MAX_Z_BOT)
    front_beam = box(-16.8, 16.8, -10.8, W2_Y_MAX, CHASSIS_BOTTOM_Z, W2_DECK_MATE_Z)

    # 4. Mid-Deck Board Locating Cradles:
    #    - MAX98357A cradle on left above RC522 (X in [-15.0, +7.2], Y in [-68.2, -45.5], Z=22.4..25.4)
    max_div = box(6.0, 7.2, -68.2, -45.5, MAX_Z_BOT, MAX_Z_BOT + 3.0)
    max_stop_r = box(-15.0, 7.2, -68.2, -66.6, MAX_Z_BOT, MAX_Z_BOT + 3.0)
    max_stop_f = box(-15.0, 7.2, -47.0, -45.5, MAX_Z_BOT, MAX_Z_BOT + 3.0)

    #    - TP4056 USB-C cradle at rear (X in [-8.8, +8.8], Y in [-102.2, -74.2], Z=26.8..29.8)
    tp_wall_l = box(-9.8, -8.8, -102.5, -74.0, TP4056_Z_BOT, TP4056_Z_BOT + 3.0)
    tp_wall_r = box( 8.8,  9.8, -102.5, -74.0, TP4056_Z_BOT, TP4056_Z_BOT + 3.0)
    tp_stop_f = box(-9.8,  9.8, -75.9, -74.0, TP4056_Z_BOT, TP4056_Z_BOT + 3.0)

    # 5. Four Corner Deck Support Posts rising cleanly to W2_DECK_MATE_Z (32.60mm)
    posts = m3d.Manifold()
    for px, py in W2_DECK_POSTS:
        if py < -80:
            posts = posts + box(px - 2.2, px + 2.2, py - 2.2, py + 2.2, W2_DECK_MATE_Z - 2.0, W2_DECK_MATE_Z)
        else:
            # Grounded solidly on rc_housing (Y in [-39.6, -34.8], Z=MAX_Z_BOT - 0.2..W2_DECK_MATE_Z)
            posts = posts + box(px - 2.2, px + 2.2, py - 2.4, py + 2.4, MAX_Z_BOT - 0.2, W2_DECK_MATE_Z)

    rear_buffers = add_buffers(W2_Y_MIN, direction=-1)

    body = (
        rc_housing + side_wall_l + side_wall_r + rear_spine + rear_beam + front_spine + front_beam
        + max_div + max_stop_r + max_stop_f
        + tp_wall_l + tp_wall_r + tp_stop_f
        + posts + rear_buffers
    )

    cuts = m3d.Manifold()

    # Subtle 0.45mm recessed decorative side-frame panels between the wheel arches (top Z=29.60 matches arch!)
    cuts = cuts + box(-17.0, -16.35, -71.5, -36.5, 19.2, 29.60)
    cuts = cuts + box( 16.35, 17.0, -71.5, -36.5, 19.2, 29.60)

    # A. Exact Bottom-Loaded Lengthwise XFW-ETLIVE RC522 Mini Pocket (25.6 x 38.0mm, Z=17.50..21.20!)
    cuts = cuts + box(
        -RC522_X / 2.0, RC522_X / 2.0,
        RC522_CENTER_Y - RC522_Y / 2.0, RC522_CENTER_Y + RC522_Y / 2.0,
        CHASSIS_BOTTOM_Z - 1.0, 21.20,
    )
    # SPI Wire Pass-Through Slot in open RIGHT cable gutter (X in [+7.2, +13.0], Y in [-45.5, -36.5])!
    cuts = cuts + box(7.2, 13.0, -45.5, -36.5, 20.0, 23.4)

    # B. SHALLOW, WIDE-OPEN, ROCK-SOLID 6.5mm POGO PIN TRAY (X = -6.5, 0, +6.5; Y = -14.0)
    cuts = cuts + box(-7.8, 7.8, POGO_Y - 3.2, POGO_Y + 3.2, POGO_FLANGE_SEAT_Z, 26.0)
    cuts = cuts + box(-9.8, 9.8, POGO_Y - 3.2, POGO_Y + 3.2, 22.8, 26.0)
    for px in POGO_XS:
        cuts = cuts + cyl_z(px, POGO_Y, CHASSIS_BOTTOM_Z - 0.5, POGO_FLANGE_SEAT_Z + 0.5, POGO_BARREL_BORE_D, 28)

    # C. Front & Rear Free-Rolling Axle Bores (Y=-23.5 & Y=-84.5, Z=18.10, Ø3.85mm)
    cuts = cuts + cyl_x(-11.0, 11.0, W2_FRONT_AXLE_Y, TENDER_AXLE_Z, CHASSIS_AXLE_BORE_D, 36)
    cuts = cuts + cyl_x(-11.0, 11.0, W2_REAR_AXLE_Y, TENDER_AXLE_Z, CHASSIS_AXLE_BORE_D, 36)

    # D. Support-Free 45-deg Chamfered Wheel Arches through Side Frame Walls for Ø18mm Tender Wheels
    #    Half-width 10.50 aligns 100% flush with rc_housing (Y=-74.0 and Y=-34.0) with zero slivers!
    for y_ax in (W2_FRONT_AXLE_Y, W2_REAR_AXLE_Y):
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

    # E. Universal Front & Rear Coupler Sockets + Front Wire Riser into Under-XIAO Plenum
    cuts = cuts + make_clevis_cut(W2_Y_MAX, direction=+1, z_top_open=33.6)
    rear_clevis_slot = box(-6.4, 6.4, W2_Y_MIN - 1.0, W2_Y_MIN + 8.8, COUPLER_CENTER_Z - 2.9, COUPLER_CENTER_Z + 2.9)
    rear_clevis_flare = box(-8.4, 8.4, W2_Y_MIN - 1.0, W2_Y_MIN + 2.0, COUPLER_CENTER_Z - 2.9, COUPLER_CENTER_Z + 2.9)
    rear_clevis_pin = cyl_z(0.0, COUP_W2_REAR_PIVOT_Y, CHASSIS_BOTTOM_Z - 0.5, 27.6, FILAMENT_PIN_CHASSIS_D, 32)
    cuts = cuts + rear_clevis_slot + rear_clevis_flare + rear_clevis_pin
    cuts = cuts + box(-6.0, 6.0, -14.0, -7.0, 21.5, 33.6)

    # F. Rear TP4056 USB-C Open-Top Service Slot
    cuts = cuts + box(-6.0, 6.0, W2_Y_MIN - 1.5, -99.0, TP4056_Z_BOT, W2_DECK_MATE_Z + 1.0)
    cuts = cuts + box(-8.8, 8.8, -102.0, -75.9, TP4056_Z_BOT, W2_DECK_MATE_Z + 1.0)

    # G. 4x M2 Mounting Pilot Holes at W2_DECK_POSTS
    for px, py in W2_DECK_POSTS:
        cuts = cuts + cyl_z(px, py, W2_DECK_MATE_Z - 6.5, W2_DECK_MATE_Z + 1.0, M2_PILOT_BORE_D, 24)

    # H. Matched solid 45-deg front corner bevels on Coal Tender ONLY (clears tight R110 BRIO curves!)
    cuts = cuts + front_bevel_cut(11.8, CHASSIS_BOTTOM_Z - 1.0, W2_DECK_MATE_Z + 1.0)

    return body - cuts


# =============================================================================
# WAGON 2 - PART 8: SLEEK TENDER UPPER BODY
# (Speaker relocated to BACK-RIGHT + Giant Right Cable Bay + Spacious Front XIAO Bay!)
# =============================================================================
def build_w2_tender_upper_body():
    # Sleek 33.6mm wide Tender bunker walls (Z = 32.6 .. 55.8) with SOLID 45-deg front bevels!
    outer = (
        box(-16.8, 16.8, W2_Y_MIN, W2_Y_MAX, W2_DECK_MATE_Z, W2_RIM_TOP_Z)
        - front_bevel_cut(11.8, W2_DECK_MATE_Z - 1.0, W2_RIM_TOP_Z + 1.0)
    )
    coping = (
        box(-17.5, 17.5, W2_Y_MIN - 0.5, W2_Y_MAX + 0.5, 54.0, W2_RIM_TOP_Z)
        - front_bevel_cut(12.75, 53.4, W2_RIM_TOP_Z + 1.0)
    )

    # Subtle vertical side frame ribs
    ribs = m3d.Manifold()
    for ry in (-90.0, -72.0, -54.0, -36.0, -18.0):
        ribs = ribs + box(-17.3, -16.6, ry - 0.8, ry + 0.8, W2_DECK_MATE_Z + 1.0, 54.2)
        ribs = ribs + box( 16.6,  17.3, ry - 0.8, ry + 0.8, W2_DECK_MATE_Z + 1.0, 54.2)

    shell = outer + coping + ribs

    # Open interior compartments (1.8mm sturdy side walls -> X in [-15.0, +15.0]!)
    # A. Rear/Mid Main Bay (18650 Battery + Back-Right 2030 Speaker + Front-Mid-Right Cable Bay): Y in [-101.8, -23.4]
    rear_cav = box(-15.0, 15.0, -101.8, -23.4, W2_DECK_FLOOR_Z, W2_RIM_TOP_Z + 2.0)
    # B. Spacious Front XIAO ESP32-C6 Wiring Bay (20.8mm Y length!) with matched inner 45-deg bevel (C=9.25)
    xiao_cav = (
        box(-15.0, 15.0, -22.4, -1.6, W2_DECK_FLOOR_Z, W2_RIM_TOP_Z + 2.0)
        - front_bevel_cut(9.25, W2_DECK_FLOOR_Z - 1.0, W2_RIM_TOP_Z + 3.0)
    )

    # Internal Partition Wall between 18650 Battery (X in [-14.7, +7.4]) and Right Side (Speaker + Cable Bay)
    # Kept clean with front battery-lead notch (Y in [-26.5, -23.4]) & thumb recess for battery swap!
    bat_spk_wall = box(BAT_X_HI + 0.1, SPK_X_LO - 0.1, -101.8, -26.5, W2_DECK_FLOOR_Z, 50.0)
    bat_thumb_cut = box(BAT_X_HI - 1.0, SPK_X_LO + 1.0, -72.0, -48.0, W2_DECK_FLOOR_Z + 3.5, 51.5)

    # Back-Right Waveshare 2030 Speaker front retaining stop (Y = -71.0..-69.6 -> opens huge Y=-69.6..-23.4 cable bay!)
    spk_stop_f = box(SPK_X_LO - 0.1, 15.2, -71.0, -69.6, W2_DECK_FLOOR_Z, 50.0)

    # XIAO ESP32-C6 Elevated End-Rail Cradle over giant 15.1mm wire plenum (trimmed inside 45-deg bevel!)
    xiao_rail_l = box(-11.8, -9.2, -22.4, -3.2, W2_DECK_FLOOR_Z, XIAO_Z_BOT)
    xiao_rail_r = box(  9.2, 11.8, -22.4, -3.2, W2_DECK_FLOOR_Z, XIAO_Z_BOT)
    xiao_lip_l = box(-11.8, -10.8, -22.4, -3.2, XIAO_Z_BOT, XIAO_Z_BOT + 3.2)
    xiao_lip_r_f = box(10.8, 11.8, -5.8, -3.2, XIAO_Z_BOT, XIAO_Z_BOT + 3.2)
    xiao_lip_r_b = box(10.8, 11.8, -22.4, -18.2, XIAO_Z_BOT, XIAO_Z_BOT + 3.2)

    # Subtle Corner & Divider Seating Ledges for Coal Insert (clear of Battery & Back-Right Speaker!)
    ledges = (
        box(  7.5,   8.7, -102.0, -98.0, 50.4, 52.7)
        + box( 13.2,  15.6,  -55.0, -51.0, 50.4, 52.7)
        + box(-15.6, -13.2,  -12.0,  -8.8, 50.4, 52.7)
        + box( 13.2,  15.6,  -12.0,  -8.8, 50.4, 52.7)
    )

    body = (
        (shell - rear_cav - xiao_cav)
        + (bat_spk_wall - bat_thumb_cut)
        + spk_stop_f
        + xiao_rail_l + xiao_rail_r + xiao_lip_l + xiao_lip_r_f + xiao_lip_r_b
        + ledges
    )

    cuts = m3d.Manifold()

    # A. Giant Open Under-XIAO Wire Plenum Window + Wide Bulkhead Wire Doorway
    cuts = cuts + box(-9.2, 9.2, -21.2, -3.6, W2_DECK_MATE_Z - 1.0, W2_DECK_FLOOR_Z + 1.0)
    cuts = cuts + box(-13.5, 15.0, -24.0, -22.0, W2_DECK_FLOOR_Z, 44.0)
    # Trim bulkhead between XIAO & Battery down to Z=52.7 flush with inner walls (zero ribbons!)
    cuts = cuts + box(-15.0, 15.0, -23.8, -22.0, 52.7, W2_RIM_TOP_Z + 2.0)

    # B. Single Clean Straight-Line Right-Side Cable Highway Floor Slot (flush with bat_spk_wall & spk_stop_f!)
    cuts = cuts + box(8.7, 14.4, -69.6, -26.5, W2_DECK_MATE_Z - 1.0, W2_DECK_FLOOR_Z + 1.0)
    #    Small rear battery lead pass-through at rear-left (X in [-13.0, -9.2], Y in [-95.5, -90.0])
    cuts = cuts + box(-13.0, -9.2, -95.5, -90.0, W2_DECK_MATE_Z - 1.0, W2_DECK_FLOOR_Z + 1.0)

    # C. Right-Side XIAO USB-C Service Port (+X, Y in [-17.5, -6.5], Z in [39.5, 48.0])
    cuts = cuts + box(12.0, 18.5, -17.5, -6.5, 39.5, 48.0)

    # D. Right-Rear Integrated Acoustic Speaker Louvers for Back-Right Waveshare 2030 (Y in [-98..-74])
    for sy in (-98.0, -93.5, -89.0, -84.5, -80.0, -75.5):
        cuts = cuts + box(14.4, 18.5, sy - 1.2, sy + 1.2, 37.6, 50.4)

    # E. 4x M2 Mounting Screw Through-Holes
    for px, py in W2_DECK_POSTS:
        cuts = cuts + cyl_z(px, py, W2_DECK_MATE_Z - 1.0, W2_DECK_FLOOR_Z + 1.0, M2_CLEARANCE_BORE_D, 24)

    return body - cuts


# =============================================================================
# WAGON 2 - PART 9: SLEEK RECESSED "COAL-FILLED BUNKER" COAL INSERT
# =============================================================================
def build_w2_tender_coal_insert():
    x0, x1 = -14.6, 14.6
    y0, y1 = -101.4, -2.0
    z_base = 52.80

    bed_pts = [
        (x0, y0, z_base),         (x1, y0, z_base),         (x1, y1, z_base),         (x0, y1, z_base),
        (x0, y0, z_base + 1.0),   (x1, y0, z_base + 1.0),   (x1, y1, z_base + 1.0),   (x0, y1, z_base + 1.0),
        (-12.6, -96.5, 56.2),     (12.6, -96.5, 56.2),      (12.6, -7.0, 56.2),       (-12.6, -7.0, 56.2),
        (-8.6,  -87.0, 58.2),     ( 8.6, -87.0, 58.2),      ( 8.6, -15.5, 58.2),      (-8.6,  -15.5, 58.2),
    ]
    slab = box(x0, x1, y0, y1, z_base, z_base + 1.1)

    def frustum(p_bot, p_top):
        v = np.array(p_bot + p_top, dtype=np.float32)
        t = np.array([
            [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
            [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5],
            [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7],
        ], dtype=np.uint32)
        return m3d.Manifold(m3d.Mesh(vert_properties=v, tri_verts=t))

    tier1 = frustum(bed_pts[4:8], bed_pts[8:12])
    tier2 = frustum(bed_pts[8:12], bed_pts[12:16])
    coal = slab + tier1 + tier2

    lumps = [
        (-3.2, -84.0, 57.4, 8.8, 10.5, 4.0,  18),
        ( 4.0, -78.0, 57.8, 8.4, 10.2, 4.2, -24),
        (-1.8, -68.0, 58.2, 10.4, 12.2, 4.4, 14),
        ( 4.4, -58.0, 58.0, 8.8, 10.5, 4.0,  32),
        (-4.8, -49.0, 57.8, 9.2, 11.2, 4.2, -18),
        ( 1.4, -39.0, 58.2, 10.0, 11.5, 4.2, 22),
        (-3.6, -29.0, 57.6, 8.8, 10.2, 4.0, -28),
        ( 3.6, -20.0, 57.0, 8.4,  9.5, 3.6,  16),
        (-8.6, -90.0, 55.4, 6.8,  8.0, 3.2,  25),
        ( 8.6, -88.0, 55.2, 6.8,  8.0, 3.0, -20),
        (-9.0, -74.0, 55.6, 6.4,  8.2, 3.4, -15),
        ( 9.0, -66.0, 55.5, 6.8,  8.5, 3.2,  28),
        (-8.8, -57.0, 55.8, 6.8,  8.2, 3.2,  12),
        ( 8.8, -43.0, 55.5, 6.8,  8.2, 3.2, -30),
        (-8.6, -34.0, 55.6, 6.8,  8.2, 3.2,  20),
        ( 7.6, -14.0, 54.8, 6.8,  7.5, 2.8, -16),
        (-7.4, -12.0, 55.0, 6.8,  8.0, 2.8,  24),
        ( 0.0, -94.0, 56.0, 8.8,  8.0, 3.4, -12),
        ( 0.0,  -9.0, 55.2, 8.2,  7.0, 3.0,  15),
    ]
    for cx, cy, cz, sx, sy, sz, rot in lumps:
        c = m3d.Manifold.cube([sx, sy, sz], True).rotate([rot * 0.35, -rot * 0.25, rot]).translate([cx, cy, cz])
        coal = coal + c

    coal = (coal ^ box(x0, x1, y0, y1, z_base, 65.0)) - front_bevel_cut(8.85, z_base - 1.0, 66.0)

    # Hollow out underside clearance pocket ONLY directly over the 18650 Battery (Z_top=55.70 -> clear to 56.15!)
    # and over Back-Right Speaker top (Z_top=54.20 -> clear to 54.70!)
    bat_hollow = box(BAT_X_LO - 0.3, BAT_X_HI + 0.3, BAT_Y_MIN + 0.2, BAT_Y_MAX + 0.4, z_base - 1.0, 56.15)
    spk_hollow = box(SPK_X_LO - 0.3, SPK_X_HI + 0.3, SPK_Y_CENTER - 15.6, SPK_Y_CENTER + 15.6, z_base - 1.0, 54.70)
    lift_notch = cyl_z(0.0, y0 + 1.0, z_base - 0.5, 57.5, 5.0, 24)

    return coal - bat_hollow - spk_hollow - lift_notch


# =============================================================================
# UNIVERSAL COUPLER SYSTEM (WIRED DRAWBAR + COVER + BRIO MAGNET ADAPTER + PINS)
# =============================================================================
def build_wired_coupler_drawbar():
    y0 = COUP_W2_FRONT_PIVOT_Y     # -3.5mm
    y1 = COUP_W1_REAR_PIVOT_Y      # +18.5mm (22.0mm pivot-to-pivot!)
    z0 = COUPLER_CENTER_Z - 2.45   # 20.05mm (slimmed for generous ±1.05mm vertical pitch play!)
    z1 = COUPLER_CENTER_Z + 2.45   # 24.95mm

    eye_rear = cyl_z(0.0, y0, z0, z1, 9.4, 36)
    eye_front = cyl_z(0.0, y1, z0, z1, 9.4, 36)
    beam = box(-5.2, 5.2, y0, y1, z0, z1)
    bar = eye_rear + eye_front + beam

    cuts = m3d.Manifold()
    cuts = cuts + cyl_z(0.0, y0, z0 - 1.0, z1 + 1.0, FILAMENT_PIN_PIVOT_D, 32)
    cuts = cuts + cyl_z(0.0, y1, z0 - 1.0, z1 + 1.0, FILAMENT_PIN_PIVOT_D, 32)
    cuts = cuts + box(-2.9, 2.9, y0 + 3.8, y1 - 3.8, z0 + 1.2, z1 + 1.0)
    for sx in (-1, 1):
        x_lo = 2.0 if sx > 0 else -4.2
        x_hi = 4.2 if sx > 0 else -2.0
        cuts = cuts + box(x_lo, x_hi, y0 - 4.8, y1 + 4.8, z0 + 1.2, z1 + 1.0)
    cuts = cuts + box(-3.9, 3.9, y0 + 4.8, y1 - 4.8, z1 - 1.1, z1 + 1.0)

    return bar - cuts


def build_coupler_wire_cover():
    y0 = COUP_W2_FRONT_PIVOT_Y + 5.0
    y1 = COUP_W1_REAR_PIVOT_Y - 5.0
    z0 = COUPLER_CENTER_Z + 1.45
    z1 = COUPLER_CENTER_Z + 2.65
    cap = box(-3.75, 3.75, y0, y1, z0, z1)
    for ry in np.linspace(y0 + 1.5, y1 - 1.5, 5):
        cap = cap + box(-3.75, 3.75, ry - 0.55, ry + 0.55, z1, COUPLER_CENTER_Z + 3.30)
    return cap


def build_brio_magnet_coupler_adapter():
    y_piv = COUP_W2_REAR_PIVOT_Y
    y_head = W2_Y_MIN - 7.0
    z0 = COUPLER_CENTER_Z - 2.8
    z1 = COUPLER_CENTER_Z + 2.8

    pivot_eye = cyl_z(0.0, y_piv, z0, z1, 9.2, 36)
    neck = box(-3.8, 3.8, y_head + 3.0, y_piv, z0, z1)
    cup = cyl_y(0.0, y_head, y_head + 4.8, COUPLER_CENTER_Z, 12.0, 40)
    adapter = pivot_eye + neck + cup

    cuts = m3d.Manifold()
    cuts = cuts + cyl_z(0.0, y_piv, z0 - 1.0, z1 + 1.0, FILAMENT_PIN_PIVOT_D, 32)
    cuts = cuts + cyl_y(0.0, y_head - 0.5, y_head + 3.2, COUPLER_CENTER_Z, 10.3, 40)
    cuts = cuts + cyl_y(0.0, y_head - 0.5, y_head + 6.0, COUPLER_CENTER_Z, 4.2, 28)

    return adapter - cuts


# =============================================================================
# SPOKED STEAM WHEELS (FLUSH OUTER FACE -> 100% FLAT ZERO-SUPPORT PRINT!)
# =============================================================================
def build_rear_drive_wheel(side=1):
    """
    Ø28.0mm spoked steam driving wheel with:
      - Circumferential 1.80mm wide x 1.05mm deep rubber O-ring traction tire groove!
      - Tightened FULL THROUGH-BORE Ø3.24mm / 2.72mm D-shaft with dogbone reliefs, 3 axial 0.08mm
        crush ribs (effective Ø3.08mm / 2.64mm grip), and 1.0mm inner lead-in chamfer so 9-10mm N20
        shafts never bottom out and wheels seat firmly to X = +/-12.85mm!
      - Flush outer tread/hub/crank face; prints inner-hub-down so the visible outer face prints
        cleanly face-up with zero supports on the front face!
    """
    cx = side * GROOVE_CENTER_X
    x_in_tread = cx - side * (REAR_TREAD_W / 2.0)
    x_out_tread = cx + side * (REAR_TREAD_W / 2.0)
    x_hub_in = side * 6.20
    x_hub_out = x_out_tread  # Flush with outer tread face for flat Z=0 printing!

    lo_t, hi_t = min(x_in_tread, x_out_tread), max(x_in_tread, x_out_tread)
    lo_h, hi_h = min(x_hub_in, x_hub_out), max(x_hub_in, x_hub_out)

    rim_d = REAR_WHEEL_D - 0.5   # 27.5mm
    disc = cyl_x(lo_t, hi_t, W1_REAR_AXLE_Y, REAR_AXLE_Z, rim_d, 72)
    hub = cyl_x(lo_h, hi_h, W1_REAR_AXLE_Y, REAR_AXLE_Z, 8.6, 48)
    wheel = disc + hub

    # Circumferential Rubber Traction Tire Groove centered on tread
    gx0 = cx - TIRE_GROOVE_W / 2.0
    gx1 = cx + TIRE_GROOVE_W / 2.0
    groove_floor_d = rim_d - 2.0 * TIRE_GROOVE_DEPTH  # 25.40mm
    tire_groove = (
        cyl_x(gx0, gx1, W1_REAR_AXLE_Y, REAR_AXLE_Z, rim_d + 2.0, 72)
        - cyl_x(gx0 - 0.2, gx1 + 0.2, W1_REAR_AXLE_Y, REAR_AXLE_Z, groove_floor_d, 72)
    )

    # Outer decorative rim recess (cleanly inside groove floor Ø25.4mm)
    x_rec_in = cx + side * 0.6
    x_rec_out = cx + side * (REAR_TREAD_W / 2.0 + 1.0)
    lr, hr = min(x_rec_in, x_rec_out), max(x_rec_in, x_rec_out)
    rim_ring = cyl_x(lr, hr, W1_REAR_AXLE_Y, REAR_AXLE_Z, groove_floor_d - 4.2, 64) - cyl_x(
        lr - 0.5, hr + 0.5, W1_REAR_AXLE_Y, REAR_AXLE_Z, 10.6, 48
    )

    # 6 steam spokes (solid bottom counterbalance crescent!)
    spoke_holes = m3d.Manifold()
    for k in range(6):
        ang_deg = k * 60.0 + 30.0
        if ang_deg == 270.0:
            continue
        ang = math.radians(ang_deg)
        sy = W1_REAR_AXLE_Y + 8.0 * math.cos(ang)
        sz = REAR_AXLE_Z + 8.0 * math.sin(ang)
        spoke_holes = spoke_holes + cyl_x(lo_t - 0.5, hi_t + 0.5, sy, sz, 3.8, 24)

    crank_y = W1_REAR_AXLE_Y
    crank_z = REAR_AXLE_Z + 6.8
    # Keep crankpin boss flush with outer face so wheel rests 100% flat on Z=0
    crank = cyl_x(lo_t, hi_t, crank_y, crank_z, 2.8, 20)

    wheel = (wheel - tire_groove - rim_ring - spoke_holes) + crank

    # FULL THROUGH-HOLE D-shaft bore + 1.0mm 45-deg inner lead-in chamfer!
    x_hub_open = x_hub_in - side * 0.6
    x_out_open = x_hub_out + side * 0.6
    ls, hs = min(x_hub_open, x_out_open), max(x_hub_open, x_out_open)
    bore = d_shaft_cutout_x(ls, hs, W1_REAR_AXLE_Y, REAR_AXLE_Z, N20_SHAFT_D, N20_SHAFT_FLAT)
    if side > 0:
        lead_in = cone_x(x_hub_in - 0.2, x_hub_in + 1.0, W1_REAR_AXLE_Y, REAR_AXLE_Z, N20_SHAFT_D + 1.00, N20_SHAFT_D - 0.18, 48)
    else:
        lead_in = cone_x(x_hub_in - 1.0, x_hub_in + 0.2, W1_REAR_AXLE_Y, REAR_AXLE_Z, N20_SHAFT_D - 0.18, N20_SHAFT_D + 1.00, 48)
    return wheel - bore - lead_in


def build_small_spoked_wheel(
    axle_y,
    side=1,
    wheel_d=W1_FRONT_WHEEL_D,
    tread_w=W1_FRONT_TREAD_W,
    axle_z=W1_FRONT_AXLE_Z,
    bore_d=SMALL_WHEEL_BORE_D,
    hub_in_x=10.60,
):
    """Generic spoked free-rolling wheel with flush outer face for zero-support flat Z=0 printing."""
    cx = side * GROOVE_CENTER_X
    x_in_tread = cx - side * (tread_w / 2.0)
    x_out_tread = cx + side * (tread_w / 2.0)
    x_hub_in = side * hub_in_x
    x_hub_out = x_out_tread  # Flush with outer tread face!

    lo_t, hi_t = min(x_in_tread, x_out_tread), max(x_in_tread, x_out_tread)
    lo_h, hi_h = min(x_hub_in, x_hub_out), max(x_hub_in, x_hub_out)

    disc = cyl_x(lo_t, hi_t, axle_y, axle_z, wheel_d, 64)
    hub_d = 7.4 if wheel_d >= 20.0 else 6.8
    hub = cyl_x(lo_h, hi_h, axle_y, axle_z, hub_d, 48)
    wheel = disc + hub

    spoke_r = wheel_d * 0.30
    spoke_d = 3.2 if wheel_d >= 20.0 else 2.6
    spoke_holes = m3d.Manifold()
    for k in range(5):
        ang = math.radians(k * 72.0)
        sy = axle_y + spoke_r * math.cos(ang)
        sz = axle_z + spoke_r * math.sin(ang)
        spoke_holes = spoke_holes + cyl_x(lo_t - 0.5, hi_t + 0.5, sy, sz, spoke_d, 20)

    bore = cyl_x(lo_h - 0.5, hi_h + 0.5, axle_y, axle_z, bore_d, 36)
    if side > 0:
        lead_in = cone_x(x_hub_in - 0.2, x_hub_in + 0.7, axle_y, axle_z, bore_d + 0.70, bore_d, 36)
    else:
        lead_in = cone_x(x_hub_in - 0.7, x_hub_in + 0.2, axle_y, axle_z, bore_d, bore_d + 0.70, 36)
    return wheel - spoke_holes - bore - lead_in


def build_axle_pin(axle_y, axle_z):
    """Through-axle pin (Ø2.80mm with 0.8mm tapered lead-in tips on both ends)."""
    shaft = cyl_x(-13.8, 13.8, axle_y, axle_z, AXLE_PIN_D, 36)
    tip_l = cone_x(-14.6, -13.8, axle_y, axle_z, AXLE_PIN_D - 0.65, AXLE_PIN_D, 36)
    tip_r = cone_x(13.8, 14.6, axle_y, axle_z, AXLE_PIN_D, AXLE_PIN_D - 0.65, 36)
    return shaft + tip_l + tip_r


def build_mid_stub_axle(side=1):
    """
    Independent stepped stub axle for Wagon 1 middle Ø22mm free-spinning wheel (avoids N20 motor!).
      - Inner press-fit shank: Ø3.25mm (X = ±6.4..±10.0) into blind Ø3.50mm chassis bore
      - Thrust shoulder: Ø4.4mm (X = ±10.0..±10.5)
      - Free-spinning journal: Ø2.70mm (X = ±10.5..±14.4) inside Ø3.45mm wheel bore (~1.15mm axial play!)
      - Outer retaining cap: Ø5.0mm (X = ±14.4..±15.1)
    """
    ax_y = W1_MID_AXLE_Y
    ax_z = W1_MID_AXLE_Z
    if side > 0:
        shank = cyl_x(6.4, 10.0, ax_y, ax_z, 3.25, 32)
        shoulder = cyl_x(10.0, 10.5, ax_y, ax_z, 4.40, 32)
        journal = cyl_x(10.5, 14.4, ax_y, ax_z, 2.70, 32)
        cap = cyl_x(14.4, 15.1, ax_y, ax_z, 5.00, 32)
    else:
        shank = cyl_x(-10.0, -6.4, ax_y, ax_z, 3.25, 32)
        shoulder = cyl_x(-10.5, -10.0, ax_y, ax_z, 4.40, 32)
        journal = cyl_x(-14.4, -10.5, ax_y, ax_z, 2.70, 32)
        cap = cyl_x(-15.1, -14.4, ax_y, ax_z, 5.00, 32)
    return shank + shoulder + journal + cap


def build_tpu_traction_tire(side=1, for_assembly=False):
    """
    Printable flat-profile TPU 95A traction tire ring for the Ø28mm rear drive wheels.
      - Print geometry (for_assembly=False): ID=24.80mm (~2.4% elastic grip on Ø25.40mm groove floor),
        OD=28.00mm, width=1.70mm -> prints flat on Z=0 with zero supports!
      - Assembly geometry (for_assembly=True): seated stretched dimensions (ID=25.46mm, OD=28.32mm).
    """
    cx = side * GROOVE_CENTER_X
    x0 = cx - TPU_TIRE_W / 2.0
    x1 = cx + TPU_TIRE_W / 2.0
    tire_id = TPU_TIRE_ASM_ID if for_assembly else TPU_TIRE_PRINT_ID
    tire_od = TPU_TIRE_ASM_OD if for_assembly else TPU_TIRE_PRINT_OD
    return (
        cyl_x(x0, x1, W1_REAR_AXLE_Y, REAR_AXLE_Z, tire_od, 72)
        - cyl_x(x0 - 0.5, x1 + 0.5, W1_REAR_AXLE_Y, REAR_AXLE_Z, tire_id, 72)
    )


def build_tpu_watertank_oring(for_assembly=False):
    """
    Printable support-free TPU 95A O-ring seal for the boiler water tank refill dome cap.
      - Print geometry (for_assembly=False): ID=8.50mm (~2.35% stretch on Ø8.70mm groove floor),
        OD=11.20mm crowned (base OD=10.16mm with exact 45-deg bevels), H=1.40mm.
      - Assembly geometry (for_assembly=True): seated compressed dimensions clearing the
        Ø8.70mm groove floor and Ø11.00mm refill bore by 0.03mm/side.
    """
    z_mid = (TANK_ORING_Z0 + TANK_ORING_Z1) / 2.0
    h = TANK_ORING_H
    z0 = z_mid - h / 2.0
    if for_assembly:
        r_in = TANK_ORING_ASM_ID / 2.0
        r_peak = TANK_ORING_ASM_OD / 2.0
        bevel = 0.42
        r_base = r_peak - bevel
    else:
        r_in = TANK_ORING_PRINT_ID / 2.0
        r_peak = TANK_ORING_PRINT_OD / 2.0
        r_base = TANK_ORING_BASE_OD / 2.0
        bevel = r_peak - r_base
    pts = [
        (r_in, 0.0),
        (r_base, 0.0),
        (r_peak, bevel),
        (r_peak, h - bevel),
        (r_base, h),
        (r_in, h),
    ]
    return m3d.Manifold.revolve(m3d.CrossSection([pts]), 72).translate([0.0, W1_REFILL_Y, z0])


# =============================================================================
# COMPLETE ELECTRONIC & HARDWARE MOCKUPS (FOR 3D INTERFERENCE VERIFICATION!)
# =============================================================================
def build_component_mockups():
    comps = {}

    # --- WAGON 1 (LOCOMOTIVE) ---
    gearbox = box(-5.0, 5.0, W1_REAR_AXLE_Y - 3.96, W1_REAR_AXLE_Y + 14.04, REAR_AXLE_Z - 6.0, REAR_AXLE_Z + 6.0)
    can = box(-5.0, 5.0, W1_REAR_AXLE_Y + 14.04, W1_REAR_AXLE_Y + 29.04, REAR_AXLE_Z - 6.0, REAR_AXLE_Z + 6.0)
    shaft = cyl_x(-13.0, 13.0, W1_REAR_AXLE_Y, REAR_AXLE_Z, 3.0, 28)
    rear_stub = cyl_y(0.0, W1_REAR_AXLE_Y + 29.04, W1_REAR_AXLE_Y + 30.8, REAR_AXLE_Z, 2.0, 20)
    pin_bot = box(-0.9, 0.9, W1_REAR_AXLE_Y + 29.04, W1_REAR_AXLE_Y + 31.5, REAR_AXLE_Z - 4.2, REAR_AXLE_Z - 3.0)
    pin_top = box(-0.9, 0.9, W1_REAR_AXLE_Y + 29.04, W1_REAR_AXLE_Y + 31.5, REAR_AXLE_Z + 3.0, REAR_AXLE_Z + 4.2)
    comps["Mock_W1_N20_Motor"] = gearbox + can + shaft + rear_stub + pin_bot + pin_top

    # HW-627 DRV8833 FLAT ahead of N20 motor (Y in [71.5, 90.1], Z=24.6..28.6 -> below Boiler, above front axle!)
    comps["Mock_W1_HW627_DRV8833"] = box(-8.0, 8.0, 71.5, 90.1, 24.6, 28.6)

    # 5V Step-Up Boost FLAT on lower shelf below Cab floor
    comps["Mock_W1_Boost_5V_Flat"] = box(-8.75, 8.75, 17.4, 60.0, 30.3, 37.7)

    # Seeed Grove - Water Atomization v1.0 (40x20x10mm) FLAT & CENTERED on Cab floor
    pcb = box(-10.0, 10.0, 17.2, 57.2, W1_CAB_FLOOR_Z + 0.1, W1_CAB_FLOOR_Z + 1.8)
    grove_hdr = box(-5.0, 5.0, 17.8, 24.8, W1_CAB_FLOOR_Z + 1.8, W1_CAB_FLOOR_Z + 10.0)
    jst_hdr = box(-3.0, 3.0, 51.0, 56.5, W1_CAB_FLOOR_Z + 1.8, W1_CAB_FLOOR_Z + 7.8)
    comps["Mock_W1_Seeed_Humidifier"] = pcb + grove_hdr + jst_hdr

    # 3x Cuttable WS2812B LED Strip Segments
    for label, sx in (("Mock_W1_LED0_Front_L", -FRONT_LED_X), ("Mock_W1_LED1_Front_R", FRONT_LED_X)):
        strip = box(sx - 5.0, sx + 5.0, 106.0, 106.8, 22.2, 32.2)
        chip = box(sx - 2.5, sx + 2.5, 106.8, 108.4, 24.7, 29.7)
        comps[label] = strip + chip
    cab_strip = box(-5.0, 5.0, 57.1, 57.9, 48.9, 58.9)
    cab_chip = box(-2.5, 2.5, 55.5, 57.1, 51.4, 56.4)
    comps["Mock_W1_LED2_Cabin_Firebox"] = cab_strip + cab_chip

    comps["Mock_W1_Piezo_Disc_20mm"] = cyl_z(0.0, W1_CHIMNEY_Y, 64.7, 68.1, 20.0, 48)
    comps["Mock_W1_Cotton_Wick"] = cyl_z(0.0, W1_CHIMNEY_Y, 35.0, 64.5, 7.8, 32)

    # --- WAGON 2 (COAL TENDER) ---
    # Exact black XFW-ETLIVE RC522 Mini rotated LENGTHWISE (25.1 x 37.5 x 3.0mm!)
    comps["Mock_W2_RC522_Mini_25x37"] = box(
        -12.55, 12.55, RC522_CENTER_Y - 18.75, RC522_CENTER_Y + 18.75, RC522_Z_BOT, RC522_Z_BOT + 3.0
    )

    pogos = m3d.Manifold()
    for px in POGO_XS:
        plunger = cyl_z(px, POGO_Y, POGO_TIP_Z, POGO_TIP_Z + 2.00, 0.90, 20)
        barrel = cyl_z(px, POGO_Y, POGO_TIP_Z + 2.00, POGO_TIP_Z + 5.07, 1.50, 24)
        flange = cyl_z(px, POGO_Y, POGO_TIP_Z + 5.07, POGO_TIP_Z + 5.79, 2.04, 24)
        tail = cyl_z(px, POGO_Y, POGO_TIP_Z + 5.79, POGO_TIP_Z + 6.51, 0.85, 20)
        pogos = pogos + plunger + barrel + flange + tail
    comps["Mock_W2_3x_Pogo_Pins_6p5mm"] = pogos

    comps["Mock_W2_MAX98357A"] = box(-12.0, 5.8, -66.5, -47.1, MAX_Z_BOT + 0.1, MAX_Z_BOT + 4.1)
    comps["Mock_W2_TP4056_USBC"] = box(-8.6, 8.6, -101.8, -76.0, TP4056_Z_BOT + 0.1, TP4056_Z_BOT + 5.1)
    comps["Mock_W2_XIAO_ESP32C6"] = box(
        -10.5, 10.5, XIAO_Y_CENTER - 8.75, XIAO_Y_CENTER + 8.75, XIAO_Z_BOT + 0.1, XIAO_Z_BOT + 4.1
    )
    comps["Mock_W2_18650_Holder"] = box(
        BAT_X_LO + 0.3, BAT_X_LO + 21.8, BAT_Y_MIN + 0.4, BAT_Y_MIN + 77.9, W2_DECK_FLOOR_Z + 0.1, W2_DECK_FLOOR_Z + 21.4
    )
    comps["Mock_W2_Speaker_2030"] = box(
        SPK_X_LO + 0.2, SPK_X_LO + 5.7, SPK_Y_CENTER - 15.0, SPK_Y_CENTER + 15.0, W2_DECK_FLOOR_Z + 0.1, W2_DECK_FLOOR_Z + 20.0
    )
    comps["Mock_BRIO_Magnet_10x3"] = cyl_y(0.0, W2_Y_MIN - 7.0, W2_Y_MIN - 4.0, COUPLER_CENTER_Z, 10.0, 36)
    comps["Mock_3x_Filament_Pins_1p75"] = (
        cyl_z(0.0, COUP_W1_REAR_PIVOT_Y,  CHASSIS_BOTTOM_Z + 0.2, COUPLER_CENTER_Z + 3.8, 1.75, 24)
        + cyl_z(0.0, COUP_W2_FRONT_PIVOT_Y, CHASSIS_BOTTOM_Z + 0.2, COUPLER_CENTER_Z + 3.8, 1.75, 24)
        + cyl_z(0.0, COUP_W2_REAR_PIVOT_Y,  CHASSIS_BOTTOM_Z + 0.2, COUPLER_CENTER_Z + 3.8, 1.75, 24)
    )

    return comps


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
        f.write(b"SmartRailway 2-Wagon Steam Locomotive CAD v4".ljust(80, b"\x00"))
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


PALETTE = {
    "wood":    ("#D8B480", "BRIO_Wood_Track"),
    "chassis": ("#B82626", "Steam_Red_Chassis"),
    "boiler":  ("#24282E", "Locomotive_Black"),
    "brass":   ("#D4A638", "Brass_Trim"),
    "coal":    ("#1B1D20", "Coal_Black"),
    "rubber":  ("#111315", "Rubber_Tire"),
    "coupler": ("#4A5568", "Coupler_Slate"),
    "pcb":     ("#1E8E5A", "Electronics_PCB"),
    "xiao":    ("#2563EB", "XIAO_Blue"),
    "battery": ("#0E7490", "Battery_18650"),
    "water":   ("#38BDF8", "Water_Reservoir"),
    "metal":   ("#94A3B8", "Metal_Hardware"),
    "led":     ("#F59E0B", "WS2812B_LED"),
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


def load_charging_track_mesh():
    ref_npz = TRACKS_DIR / "charging_track_ref.npz"
    if ref_npz.exists():
        d = np.load(ref_npz)
        return d["verts"], d["tris"]
    return None


def lay_flat_on_z0(man, tx=0.0, ty=0.0):
    bb = man.bounding_box()
    cx = (bb[0] + bb[3]) / 2.0
    cy = (bb[1] + bb[4]) / 2.0
    return man.translate([tx - cx, ty - cy, -bb[2]])


def main():
    print("Building v4 Finer, Support-Free 2-Wagon Steam Locomotive + Coal Tender CAD...")

    # --- Wagon 1 (Steam Locomotive) ---
    w1_lower = build_w1_lower_chassis()
    w1_led_plug_l = build_w1_led_slot_plug(-FRONT_LED_X)
    w1_led_plug_r = build_w1_led_slot_plug(+FRONT_LED_X)
    w1_cab = build_w1_cab_body()
    w1_roof = build_w1_cab_roof()
    w1_boiler, water_cavity = build_w1_boiler_watertank()
    w1_chimney_cap = build_w1_chimney_piezo_cap()
    w1_refill_cap = build_w1_refill_dome_cap()
    w1_tank_oring_asm = build_tpu_watertank_oring(for_assembly=True)
    w1_tank_oring_print = build_tpu_watertank_oring(for_assembly=False)
    w1_wheel_rl = build_rear_drive_wheel(-1)
    w1_wheel_rr = build_rear_drive_wheel(+1)
    w1_tire_asm_l = build_tpu_traction_tire(-1, for_assembly=True)
    w1_tire_asm_r = build_tpu_traction_tire(+1, for_assembly=True)
    w1_tire_print_l = build_tpu_traction_tire(-1, for_assembly=False)
    w1_tire_print_r = build_tpu_traction_tire(+1, for_assembly=False)
    w1_wheel_ml = build_small_spoked_wheel(
        W1_MID_AXLE_Y, -1, W1_MID_WHEEL_D, W1_MID_TREAD_W, W1_MID_AXLE_Z, W1_MID_WHEEL_BORE_D, 11.30
    )
    w1_wheel_mr = build_small_spoked_wheel(
        W1_MID_AXLE_Y, +1, W1_MID_WHEEL_D, W1_MID_TREAD_W, W1_MID_AXLE_Z, W1_MID_WHEEL_BORE_D, 11.30
    )
    w1_mid_stub_l = build_mid_stub_axle(-1)
    w1_mid_stub_r = build_mid_stub_axle(+1)
    w1_wheel_fl = build_small_spoked_wheel(
        W1_FRONT_AXLE_Y, -1, W1_FRONT_WHEEL_D, W1_FRONT_TREAD_W, W1_FRONT_AXLE_Z, SMALL_WHEEL_BORE_D, 10.60
    )
    w1_wheel_fr = build_small_spoked_wheel(
        W1_FRONT_AXLE_Y, +1, W1_FRONT_WHEEL_D, W1_FRONT_TREAD_W, W1_FRONT_AXLE_Z, SMALL_WHEEL_BORE_D, 10.60
    )
    w1_front_axle = build_axle_pin(W1_FRONT_AXLE_Y, W1_FRONT_AXLE_Z)

    # --- Wagon 2 (Sleek Coal Tender) ---
    w2_lower = build_w2_tender_lower_chassis()
    w2_upper = build_w2_tender_upper_body()
    w2_coal_insert = build_w2_tender_coal_insert()
    w2_wheel_fl = build_small_spoked_wheel(
        W2_FRONT_AXLE_Y, -1, TENDER_WHEEL_D, TENDER_TREAD_W, TENDER_AXLE_Z, SMALL_WHEEL_BORE_D, 10.60
    )
    w2_wheel_fr = build_small_spoked_wheel(
        W2_FRONT_AXLE_Y, +1, TENDER_WHEEL_D, TENDER_TREAD_W, TENDER_AXLE_Z, SMALL_WHEEL_BORE_D, 10.60
    )
    w2_wheel_rl = build_small_spoked_wheel(
        W2_REAR_AXLE_Y, -1, TENDER_WHEEL_D, TENDER_TREAD_W, TENDER_AXLE_Z, SMALL_WHEEL_BORE_D, 10.60
    )
    w2_wheel_rr = build_small_spoked_wheel(
        W2_REAR_AXLE_Y, +1, TENDER_WHEEL_D, TENDER_TREAD_W, TENDER_AXLE_Z, SMALL_WHEEL_BORE_D, 10.60
    )
    w2_axle_f = build_axle_pin(W2_FRONT_AXLE_Y, TENDER_AXLE_Z)
    w2_axle_r = build_axle_pin(W2_REAR_AXLE_Y, TENDER_AXLE_Z)

    # --- Universal Couplers (uses flush Ø1.75mm filament sticks as pivot pins!) ---
    coupler_bar = build_wired_coupler_drawbar()
    coupler_cover = build_coupler_wire_cover()
    coupler_brio = build_brio_magnet_coupler_adapter()

    parts = [
        ("W1_Loko_Lower_Chassis",       w1_lower,       "chassis"),
        ("W1_LED_Slot_Plug_L",          w1_led_plug_l,  "chassis"),
        ("W1_LED_Slot_Plug_R",          w1_led_plug_r,  "chassis"),
        ("W1_Loko_Cab_Body",            w1_cab,         "boiler"),
        ("W1_Loko_Cab_Roof",            w1_roof,        "boiler"),
        ("W1_Loko_Boiler_WaterTank",    w1_boiler,      "boiler"),
        ("W1_Loko_Chimney_Piezo_Cap",   w1_chimney_cap, "brass"),
        ("W1_Loko_Refill_Dome_Cap",     w1_refill_cap,  "brass"),
        ("W1_WaterTank_ORing_TPU",      w1_tank_oring_asm, "rubber"),
        ("W1_Rear_Drive_Wheel_L",       w1_wheel_rl,    "chassis"),
        ("W1_Rear_Drive_Wheel_R",       w1_wheel_rr,    "chassis"),
        ("W1_Traction_Tire_TPU_L",      w1_tire_asm_l,  "rubber"),
        ("W1_Traction_Tire_TPU_R",      w1_tire_asm_r,  "rubber"),
        ("W1_Mid_Wheel_L",              w1_wheel_ml,    "chassis"),
        ("W1_Mid_Wheel_R",              w1_wheel_mr,    "chassis"),
        ("W1_Mid_Stub_Axle_L",          w1_mid_stub_l,  "boiler"),
        ("W1_Mid_Stub_Axle_R",          w1_mid_stub_r,  "boiler"),
        ("W1_Front_Wheel_L",            w1_wheel_fl,    "chassis"),
        ("W1_Front_Wheel_R",            w1_wheel_fr,    "chassis"),
        ("W1_Front_Axle_Pin",           w1_front_axle,  "boiler"),
        ("W2_Tender_Lower_Chassis",     w2_lower,       "chassis"),
        ("W2_Tender_Upper_Body",        w2_upper,       "boiler"),
        ("W2_Tender_Coal_Insert",       w2_coal_insert, "coal"),
        ("W2_Tender_Wheel_FL",          w2_wheel_fl,    "chassis"),
        ("W2_Tender_Wheel_FR",          w2_wheel_fr,    "chassis"),
        ("W2_Tender_Wheel_RL",          w2_wheel_rl,    "chassis"),
        ("W2_Tender_Wheel_RR",          w2_wheel_rr,    "chassis"),
        ("W2_Axle_Pin_F",               w2_axle_f,      "boiler"),
        ("W2_Axle_Pin_R",               w2_axle_r,      "boiler"),
        ("Coupler_Wired_Drawbar",       coupler_bar,    "boiler"),
        ("Coupler_Wire_Cover",          coupler_cover,  "coal"),
        ("Coupler_BRIO_Magnet_Adapter", coupler_brio,   "boiler"),
    ]

    print("\n=== WATER-TIGHTNESS & BOUNDING BOX VERIFICATION ===")
    for name, m, _ in parts:
        bb = m.bounding_box()
        sz = (bb[3] - bb[0], bb[4] - bb[1], bb[5] - bb[2])
        shells = len(m.decompose())
        print(
            f"  {name:28s}: {m.status().name:8s} shells={shells} vol={m.volume():8.1f} mm^3"
            f" | size=({sz[0]:5.1f} x {sz[1]:6.1f} x {sz[2]:5.1f}) | Z=[{bb[2]:5.2f}, {bb[5]:5.2f}]"
        )

    usable_water = water_cavity - w1_boiler
    print(f"\n=== WATER RESERVOIR VOLUME ===")
    print(f"  Internal usable water volume : {usable_water.volume() / 1000.0:.2f} mL")

    w1_body = w1_lower + w1_led_plug_l + w1_led_plug_r + w1_cab + w1_roof + w1_boiler + w1_chimney_cap + w1_refill_cap
    w2_body = w2_lower + w2_upper + w2_coal_insert
    all_bodies = w1_body + w2_body
    mockups = build_component_mockups()

    checks = [
        ("W1 Lower vs Cab",             (w1_lower ^ w1_cab).volume()),
        ("W1 Lower vs LED Plug L/R",    (w1_lower ^ (w1_led_plug_l + w1_led_plug_r)).volume()),
        ("W1 Lower vs Boiler",          (w1_lower ^ w1_boiler).volume()),
        ("W1 Cab vs Boiler",            (w1_cab ^ w1_boiler).volume()),
        ("W1 Cab vs Roof",              (w1_cab ^ w1_roof).volume()),
        ("W1 Boiler vs ChimneyCap",     (w1_boiler ^ w1_chimney_cap).volume()),
        ("W1 Boiler vs RefillCap",      (w1_boiler ^ w1_refill_cap).volume()),
        ("W1 Boiler vs TankORing",      (w1_boiler ^ w1_tank_oring_asm).volume()),
        ("W1 RefillCap vs TankORing",   (w1_refill_cap ^ w1_tank_oring_asm).volume()),
        ("W1 Body vs TankORing",        (w1_body ^ w1_tank_oring_asm).volume()),
        ("W2 Lower vs Upper",           (w2_lower ^ w2_upper).volume()),
        ("W2 Upper vs CoalInsert",      (w2_upper ^ w2_coal_insert).volume()),
        ("Bodies vs WiredCoupler",      (all_bodies ^ coupler_bar).volume()),
        ("WiredCoupler vs Cover",       (coupler_bar ^ coupler_cover).volume()),
        ("Bodies vs BRIOAdapter",       (all_bodies ^ coupler_brio).volume()),
        ("W1 Body vs RearWheel L",      (w1_body ^ w1_wheel_rl).volume()),
        ("W1 Body vs RearWheel R",      (w1_body ^ w1_wheel_rr).volume()),
        ("W1 Body vs TPU Tire L",       (w1_body ^ w1_tire_asm_l).volume()),
        ("W1 Body vs TPU Tire R",       (w1_body ^ w1_tire_asm_r).volume()),
        ("W1 WheelL vs TPU Tire L",     (w1_wheel_rl ^ w1_tire_asm_l).volume()),
        ("W1 WheelR vs TPU Tire R",     (w1_wheel_rr ^ w1_tire_asm_r).volume()),
        ("W1 Body vs MidWheel L",       (w1_body ^ w1_wheel_ml).volume()),
        ("W1 Body vs MidWheel R",       (w1_body ^ w1_wheel_mr).volume()),
        ("W1 MidWheelL vs StubAxle L",  (w1_wheel_ml ^ w1_mid_stub_l).volume()),
        ("W1 MidWheelR vs StubAxle R",  (w1_wheel_mr ^ w1_mid_stub_r).volume()),
        ("W1 Body vs MidStubAxle L",    (w1_body ^ w1_mid_stub_l).volume()),
        ("W1 Body vs MidStubAxle R",    (w1_body ^ w1_mid_stub_r).volume()),
        ("W1 Body vs FrontWheel L",     (w1_body ^ w1_wheel_fl).volume()),
        ("W1 Body vs FrontWheel R",     (w1_body ^ w1_wheel_fr).volume()),
        ("W2 Body vs Wheel FL",         (w2_body ^ w2_wheel_fl).volume()),
        ("W2 Body vs Wheel FR",         (w2_body ^ w2_wheel_fr).volume()),
        ("W2 Body vs Wheel RL",         (w2_body ^ w2_wheel_rl).volume()),
        ("W2 Body vs Wheel RR",         (w2_body ^ w2_wheel_rr).volume()),
        ("W2 Body vs AxlePin F",        (w2_body ^ w2_axle_f).volume()),
        ("W2 Body vs AxlePin R",        (w2_body ^ w2_axle_r).volume()),
        ("W1 Body vs N20 Motor",        (w1_body ^ mockups["Mock_W1_N20_Motor"]).volume()),
        ("W1 Body vs HW-627 (Flat)",    (w1_body ^ mockups["Mock_W1_HW627_DRV8833"]).volume()),
        ("W1 Body vs Seeed Humidifier", (w1_body ^ mockups["Mock_W1_Seeed_Humidifier"]).volume()),
        ("W1 Body vs 5V Boost (Flat)",  (w1_body ^ mockups["Mock_W1_Boost_5V_Flat"]).volume()),
        ("W1 Body vs LED0 Front L",     (w1_body ^ mockups["Mock_W1_LED0_Front_L"]).volume()),
        ("W1 Body vs LED1 Front R",     (w1_body ^ mockups["Mock_W1_LED1_Front_R"]).volume()),
        ("W1 Body vs LED2 Cabin Fire",  (w1_body ^ mockups["Mock_W1_LED2_Cabin_Firebox"]).volume()),
        ("W1 Body vs Piezo 20mm",       (w1_body ^ mockups["Mock_W1_Piezo_Disc_20mm"]).volume()),
        ("W1 Body vs Cotton Wick",      (w1_body ^ mockups["Mock_W1_Cotton_Wick"]).volume()),
        ("W2 Body vs RC522 (25x37.5)",  (w2_body ^ mockups["Mock_W2_RC522_Mini_25x37"]).volume()),
        ("W2 Body vs 3x Pogo 6.5mm",    (w2_body ^ mockups["Mock_W2_3x_Pogo_Pins_6p5mm"]).volume()),
        ("W2 Body vs MAX98357A",        (w2_body ^ mockups["Mock_W2_MAX98357A"]).volume()),
        ("W2 Body vs TP4056 USB-C",     (w2_body ^ mockups["Mock_W2_TP4056_USBC"]).volume()),
        ("W2 Body vs XIAO ESP32-C6",    (w2_body ^ mockups["Mock_W2_XIAO_ESP32C6"]).volume()),
        ("W2 Body vs 18650 Holder",     (w2_body ^ mockups["Mock_W2_18650_Holder"]).volume()),
        ("W2 Body vs Speaker 2030",     (w2_body ^ mockups["Mock_W2_Speaker_2030"]).volume()),
        ("BRIOAdapter vs Magnet",       (coupler_brio ^ mockups["Mock_BRIO_Magnet_10x3"]).volume()),
        ("All Parts vs 1.75mm FilPins", ((all_bodies + coupler_bar + coupler_brio) ^ mockups["Mock_3x_Filament_Pins_1p75"]).volume()),
    ]

    print("\n=== 3D INTERFERENCE & CLEARANCE VERIFICATION ===")
    all_ok = True
    for label, iv in checks:
        ok = iv < 0.05
        if not ok:
            all_ok = False
        print(f"  {label:28s}: overlap = {iv:8.4f} mm^3  [{'PASS' if ok else 'COLLISION!'}]")

    motor_bb = mockups["Mock_W1_N20_Motor"].bounding_box()
    w1_bb = w1_lower.bounding_box()
    w2_bb = w2_lower.bounding_box()
    pogo_bb = mockups["Mock_W2_3x_Pogo_Pins_6p5mm"].bounding_box()
    rc_bb = mockups["Mock_W2_RC522_Mini_25x37"].bounding_box()
    print("\n=== KEY TRACK & ENVELOPE CLEARANCES ===")
    print(f"  W1 N20 Motor bottom  Z={motor_bb[2]:.2f} vs Bump Z={TRACK_BUMP_TOP_Z:.2f} -> {motor_bb[2]-TRACK_BUMP_TOP_Z:+.2f} mm CLEAR")
    print(f"  W1 Chassis bottom    Z={w1_bb[2]:.2f} vs Bump Z={TRACK_BUMP_TOP_Z:.2f} -> {w1_bb[2]-TRACK_BUMP_TOP_Z:+.2f} mm CLEAR")
    print(f"  W2 Chassis bottom    Z={w2_bb[2]:.2f} vs Bump Z={TRACK_BUMP_TOP_Z:.2f} -> {w2_bb[2]-TRACK_BUMP_TOP_Z:+.2f} mm CLEAR (100% flat zero-support print!)")
    print(f"  W2 RC522 (25.1x37.5) Z={rc_bb[2]:.2f} vs Wood Z=12.00 -> {rc_bb[2]-12.00:+.2f} mm (Bump: {rc_bb[2]-TRACK_BUMP_TOP_Z:+.2f} mm)")
    print(f"  W2 Pogo 6.5mm tips   Z={pogo_bb[2]:.2f} at Y={POGO_Y:.1f} -> {TRACK_BUMP_TOP_Z-pogo_bb[2]:.2f} mm compression | protrudes {CHASSIS_BOTTOM_Z - pogo_bb[2]:.2f} mm below bottom | vs Wood: {pogo_bb[2]-12.00:+.2f} mm CLEAR")
    print(f"  W1 Overall height    Z_max={w1_chimney_cap.bounding_box()[5]:.2f} ({w1_chimney_cap.bounding_box()[5]-12.0:.1f} mm above wood)")
    print(f"  W2 Overall height    Z_max={w2_coal_insert.bounding_box()[5]:.2f} ({w2_coal_insert.bounding_box()[5]-12.0:.1f} mm above wood | wall rim Z={W2_RIM_TOP_Z:.1f})")
    print(f"  Total Train Y span   Y=[{coupler_brio.bounding_box()[1]:.1f}, {w1_lower.bounding_box()[4]:.1f}] (Track Y=[-117.0, +117.0])")
    print(f"  OVERALL CHECK        : {'ALL PASS (ZERO INTERFERENCE!)' if all_ok else 'NEEDS ADJUSTMENT'}")

    # =========================================================================
    # EXPORT INDIVIDUAL PRINT-ORIENTED STLs + 3 COLOR-SEPARATED PRINT PLATES!
    #   All wheels rotated inner-hub-down onto Z=0 so visible outer wheel faces
    #   print cleanly face-up with zero support marks on the front faces!
    # =========================================================================
    for old_f in STL_DIR.glob("*.stl"):
        old_f.unlink()

    plate_1_red = [
        ("W1_Loko_Lower_Chassis",       lay_flat_on_z0(w1_lower, -48.0,  22.0), "chassis"),
        ("W2_Tender_Lower_Chassis",     lay_flat_on_z0(w2_lower,   4.0,  22.0), "chassis"),
        ("W1_Rear_Drive_Wheel_L",       lay_flat_on_z0(w1_wheel_rl.rotate([0,  90, 0]),  52.0,  58.0), "chassis"),
        ("W1_Rear_Drive_Wheel_R",       lay_flat_on_z0(w1_wheel_rr.rotate([0, -90, 0]),  52.0,  22.0), "chassis"),
        ("W1_Mid_Wheel_L",              lay_flat_on_z0(w1_wheel_ml.rotate([0,  90, 0]),  52.0, -10.0), "chassis"),
        ("W1_Mid_Wheel_R",              lay_flat_on_z0(w1_wheel_mr.rotate([0, -90, 0]),  52.0, -38.0), "chassis"),
        ("W1_Front_Wheel_L",            lay_flat_on_z0(w1_wheel_fl.rotate([0,  90, 0]), -54.0, -48.0), "chassis"),
        ("W1_Front_Wheel_R",            lay_flat_on_z0(w1_wheel_fr.rotate([0, -90, 0]), -28.0, -48.0), "chassis"),
        ("W2_Tender_Wheel_FL",          lay_flat_on_z0(w2_wheel_fl.rotate([0,  90, 0]),  -2.0, -48.0), "chassis"),
        ("W2_Tender_Wheel_FR",          lay_flat_on_z0(w2_wheel_fr.rotate([0, -90, 0]),  22.0, -48.0), "chassis"),
        ("W2_Tender_Wheel_RL",          lay_flat_on_z0(w2_wheel_rl.rotate([0,  90, 0]),  22.0, -74.0), "chassis"),
        ("W2_Tender_Wheel_RR",          lay_flat_on_z0(w2_wheel_rr.rotate([0, -90, 0]),  52.0, -72.0), "chassis"),
        ("W1_LED_Slot_Plug_L",          lay_flat_on_z0(w1_led_plug_l, -42.0, -74.0), "chassis"),
        ("W1_LED_Slot_Plug_R",          lay_flat_on_z0(w1_led_plug_r, -24.0, -74.0), "chassis"),
    ]

    plate_2_black = [
        ("W1_Loko_Cab_Body",            lay_flat_on_z0(w1_cab,   -58.0,  46.0), "boiler"),
        ("W1_Loko_Cab_Roof",            lay_flat_on_z0(w1_roof.rotate([180, 0, 0]), -58.0, -10.0), "boiler"),
        ("W1_Loko_Boiler_WaterTank",    lay_flat_on_z0(w1_boiler, -58.0, -64.0), "boiler"),
        ("W2_Tender_Upper_Body",        lay_flat_on_z0(w2_upper,  -8.0,  16.0), "boiler"),
        ("W2_Tender_Coal_Insert",       lay_flat_on_z0(w2_coal_insert, 40.0, 16.0), "coal"),
        ("Coupler_Wired_Drawbar",       lay_flat_on_z0(coupler_bar,  -18.0, -56.0), "boiler"),
        ("Coupler_Wire_Cover",          lay_flat_on_z0(coupler_cover,  2.0, -56.0), "coal"),
        ("Coupler_BRIO_Magnet_Adapter", lay_flat_on_z0(coupler_brio,  22.0, -56.0), "boiler"),
        ("W1_Mid_Stub_Axle_L",          lay_flat_on_z0(w1_mid_stub_l.rotate([0, -90, 0]), 46.0, -48.0), "boiler"),
        ("W1_Mid_Stub_Axle_R",          lay_flat_on_z0(w1_mid_stub_r.rotate([0,  90, 0]), 56.0, -48.0), "boiler"),
        ("W1_Front_Axle_Pin",           lay_flat_on_z0(w1_front_axle, 46.0, -60.0), "boiler"),
        ("W2_Axle_Pin_F",               lay_flat_on_z0(w2_axle_f,     46.0, -70.0), "boiler"),
        ("W2_Axle_Pin_R",               lay_flat_on_z0(w2_axle_r,     46.0, -80.0), "boiler"),
    ]

    plate_3_brass = [
        ("W1_Loko_Chimney_Piezo_Cap",   lay_flat_on_z0(w1_chimney_cap, -18.0, 0.0), "brass"),
        ("W1_Loko_Refill_Dome_Cap",     lay_flat_on_z0(w1_refill_cap.rotate([180, 0, 0]), 18.0, 0.0), "brass"),
    ]

    plate_4_tpu = [
        ("W1_Traction_Tire_TPU_L",      lay_flat_on_z0(w1_tire_print_l.rotate([0, -90, 0]), -20.0, 0.0), "rubber"),
        ("W1_Traction_Tire_TPU_R",      lay_flat_on_z0(w1_tire_print_r.rotate([0,  90, 0]),  20.0, 0.0), "rubber"),
        ("W1_WaterTank_ORing_TPU",      lay_flat_on_z0(w1_tank_oring_print, 0.0, 22.0), "rubber"),
    ]

    plate_specs = [
        ("print_plate_1_red_chassis_wheels.3mf",       plate_1_red),
        ("print_plate_2_black_body_coal_couplers.3mf", plate_2_black),
        ("print_plate_3_brass_chimney_dome.3mf",       plate_3_brass),
        ("print_plate_4_tpu_traction_tires.3mf",       plate_4_tpu),
    ]

    for fname, p_items in plate_specs:
        items_3mf = []
        for name, m, col in p_items:
            write_stl(STL_DIR / f"{name}.stl", m)
            v, t = mesh_to_arrays(m)
            items_3mf.append((name, v, t, col))
        out_path = TRAINS_DIR / fname
        write_3mf(out_path, items_3mf)
        print(f"Exported color print plate: {out_path}")

    old_combined = TRAINS_DIR / "locomotive_chassis_print.3mf"
    if old_combined.exists():
        old_combined.unlink()

    # =========================================================================
    # EXPORT FULL 2-WAGON ASSEMBLY PREVIEW ON BRIO_CHARGING_TRACK
    # =========================================================================
    asm_items = []
    track = load_charging_track_mesh()
    if track is not None:
        asm_items.append(("BRIO_Charging_Track", track[0], track[1], "wood"))

    for name, m, col in parts:
        v, t = mesh_to_arrays(m)
        asm_items.append((name, v, t, col))

    wv, wt = mesh_to_arrays(usable_water)
    asm_items.append(("Mock_W1_Water_Volume", wv, wt, "water"))

    mock_colors = {
        "Mock_W1_N20_Motor": "metal",
        "Mock_W1_HW627_DRV8833": "pcb",
        "Mock_W1_Seeed_Humidifier": "pcb",
        "Mock_W1_Boost_5V_Flat": "pcb",
        "Mock_W1_LED0_Front_L": "led",
        "Mock_W1_LED1_Front_R": "led",
        "Mock_W1_LED2_Cabin_Firebox": "led",
        "Mock_W1_Piezo_Disc_20mm": "brass",
        "Mock_W1_Cotton_Wick": "water",
        "Mock_W2_RC522_Mini_25x37": "xiao",
        "Mock_W2_3x_Pogo_Pins_6p5mm": "brass",
        "Mock_W2_MAX98357A": "pcb",
        "Mock_W2_TP4056_USBC": "xiao",
        "Mock_W2_XIAO_ESP32C6": "xiao",
        "Mock_W2_18650_Holder": "battery",
        "Mock_W2_Speaker_2030": "coal",
        "Mock_BRIO_Magnet_10x3": "metal",
    }
    for name, m in mockups.items():
        v, t = mesh_to_arrays(m)
        asm_items.append((name, v, t, mock_colors.get(name, "pcb")))

    asm_3mf_path = TRAINS_DIR / "locomotive_assembly_on_track.3mf"
    write_3mf(asm_3mf_path, asm_items)
    print(f"Exported full 2-wagon assembly 3MF: {asm_3mf_path}")


if __name__ == "__main__":
    main()
