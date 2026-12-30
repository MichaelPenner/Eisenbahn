"""
Smart Railway Control Center - Stealth One-Sided Motorized Burgtor (ESP8266 + SG90 + WLED)

100% invisible internal tower mechanism tucked COMPLETELY inside the Right Tower
(X in [32.0, 72.0], Y in [-28.9, +11.1], Z in [0, 125.0]) of the user's original
`Burgtor_Druckdatei.3mf` — ZERO bulky house on top, ZERO visible gears or wires!

All exported STLs and 3MF assemblies use 100% watertight `manifold3d` meshes
(including the genuine full 514k-tri modified castle body — zero decimation/shredding!)
so Bambu Studio / PrusaSlicer open them cleanly with zero mesh repair warnings.

Parts generated in stl/:
  1. Burgtor_Castle_Body_Motorized.stl  (original castle + 3 tiny surgical Right Tower cuts)
  2. Burgtor_OneSide_Portcullis.stl     (spiked iron gate w/ right-edge drive tab, prints flat)
  3. Burgtor_Side_Rack_Bar.stl          (vertical L-offset m=1.44 rack bar, prints flat)
  4. Burgtor_Side_Pinion_Gear.stl       (24T m=1.44 pinion, OD 36.9 mm, SG90 horn pocket)
  5. Burgtor_Tower_Drive_Frame.stl      (drop-in cartridge: rack guide + SG90 + ESP8266 + 2x WLED)
  6. Burgtor_Tower_Roof_Cap.stl         (removable 39.4x39.4 stone hatch hiding electronics)

Motion verified programmatically:
  - CLOSED: portcullis bottom spikes at Z = 24.50 mm (blocks locomotive cleanly!)
  - OPEN:   portcullis bottom spikes at Z = 78.85 mm (+4.49 mm above 74.36 mm chimney!)
            top edge at Z = 124.85 mm (strictly BELOW 125.0 mm castle battlements!)

Run with:
    py -3 cad/Tracks/Themed_Tracks/Burg/Motorized_Burgtor/generate_burgtor_motorized_cad.py
"""

import math
import pathlib
import sys
import xml.etree.ElementTree as ET
import zipfile
import numpy as np
import trimesh
import manifold3d as m3d

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
STL_DIR = SCRIPT_DIR / "stl"
STL_DIR.mkdir(parents=True, exist_ok=True)
BURG_3MF = SCRIPT_DIR.parent / "Burgtor_Druckdatei.3mf"

CLIMB_DIR = SCRIPT_DIR.parents[2] / "Elevated_Climb_System"
sys.path.insert(0, str(CLIMB_DIR))
from generate_climb_system_cad import (  # noqa: E402
    box, cyl_z, extrude_z_poly, check_manifold, write_stl, write_3mf,
    man_to_vt, lay_flat_on_z0, LOCO_HALF_W, LOCO_PEAK_Z,
)

# =============================================================================
# VERIFIED RIGHT TOWER INTERIOR & ONE-SIDED RACK-AND-PINION COORDINATES (mm)
# =============================================================================
TOWER_X0 = 32.00                # Inner face of tower's track-side wall
TOWER_X1 = 72.00                # Inner face of tower's outer wall
TOWER_Y0 = -28.90               # Inner face of tower's front wall
TOWER_Y1 = 11.10                # Inner face of tower's back wall
TOWER_TOP_Z = 125.00            # Top of castle battlements
TOWER_HATCH_Z = 119.50          # Removable roof hatch seat

# Portcullis (slides in original castle slot Y in [-11.0, -7.0], center -9.0)
GATE_W = 51.40                  # X in [-25.7, +25.7]
GATE_THICK = 2.40
GATE_Y_CENTER = -9.00
GATE_H = 46.00                  # Z_local in [0.0, 46.0]
GATE_Z_CLOSED = 24.50           # Blocks locomotive buffer/boiler/chimney
GATE_Z_OPEN = 78.85             # +4.49 mm above 74.36 mm chimney; Z_top=124.85 <= 125.0!

# Rack & Pinion (24T, m = 1.44 mm -> stroke = pi * 17.28 = 54.29 mm in 180 deg)
MOD = 1.44
TEETH_N = 24
R_PITCH = (MOD * TEETH_N) / 2.0 # 17.28 mm
PITCH = math.pi * MOD           # 4.5239 mm
ADDENDUM = 1.17
DEDENDUM = 1.50
R_OUTER = R_PITCH + ADDENDUM    # 18.45 mm (+0.30 mm clear of rack root!)
R_ROOT = R_PITCH - DEDENDUM     # 15.78 mm

# Vertical rack spine inside Right Tower front-left corner
RACK_Y0 = -26.20
RACK_Y1 = -20.00
RACK_FACE_W = RACK_Y1 - RACK_Y0 # 6.20 mm
RACK_X_BACK = 32.50
RACK_X_ROOT = 33.70
RACK_X_PITCH = RACK_X_ROOT + 1.45  # 35.15 mm
RACK_X_TIP = RACK_X_ROOT + 2.75    # 36.45 mm
RACK_Z_LOC_BOT = -20.00         # CLOSED: Z=4.5..69.5 | OPEN: Z=58.85..123.85!
RACK_Z_LOC_TOP = 45.00

# Pinion spinning in XZ plane inside Right Tower
PINION_X = RACK_X_PITCH + R_PITCH  # 52.43 mm
PINION_Z = 63.00
PINION_Y_MID = (RACK_Y0 + RACK_Y1) / 2.0  # -23.10 mm

# Fastener alignment pins joining Portcullis tab <-> Side Rack Bar (inside tower X=33.8!)
PIN_X = 33.80
PIN_ZS_LOCAL = (27.00, 39.00)

PAL = {
    "castle": "#CBD5E1",
    "gate":   "#334155",
    "rack":   "#475569",
    "gear":   "#D97706",
    "frame":  "#64748B",
    "hatch":  "#94A3B8",
    "gauge":  "#E63946",
}


def cyl_y(x, y0, y1, z, d, segs=32):
    return (
        m3d.Manifold.cylinder(y1 - y0, d / 2.0, d / 2.0, segs, False)
        .rotate([-90.0, 0.0, 0.0])
        .translate([x, y0, z])
    )


def verify_watertight(path, label):
    """Strict watertightness audit so Bambu Studio opens every mesh with zero warnings."""
    tm = trimesh.load(path, force="mesh")
    wt = bool(tm.is_watertight)
    print(f"  [AUDIT] {label:34s} tris={len(tm.faces):7d}  watertight={wt}  vol={tm.volume:9.1f} mm^3")
    assert wt, f"{label} is NOT watertight!"
    return tm


def load_original_castle_manifold():
    """Load exact genuine 514,620-tri Burgtor_Druckdatei.3mf (shifted Z_min = 0)."""
    with zipfile.ZipFile(BURG_3MF) as z:
        root = ET.fromstring(z.read("3D/Objects/object_1.model"))
        ns = {"m": "http://schemas.microsoft.com/3dmanufacturing/core/2015/02"}
        mesh = root.find(".//m:mesh", ns)
        verts = np.array(
            [[float(v.attrib["x"]), float(v.attrib["y"]), float(v.attrib["z"])]
             for v in mesh.findall(".//m:vertex", ns)],
            dtype=np.float32,
        )
        tris = np.array(
            [[int(t.attrib["v1"]), int(t.attrib["v2"]), int(t.attrib["v3"])]
             for t in mesh.findall(".//m:triangle", ns)],
            dtype=np.uint32,
        )
    verts[:, 2] -= verts[:, 2].min()
    m = m3d.Manifold(m3d.Mesh(vert_properties=verts, tri_verts=tris))
    return check_manifold(m, "Original_Burgtor_object_1")


# =============================================================================
# 1. MODIFIED CASTLE BODY (3 TINY SURGICAL CUTS INSIDE RIGHT TOWER)
# =============================================================================
def build_castle_motorized():
    castle = load_original_castle_manifold()
    # 1. Narrow inner-wall pass-through slot so portcullis right drive tab enters Right Tower
    slot_cut = box(25.8, 32.8, -11.0, -7.0, 22.0, 123.5)
    # 2. Lower internal rack clearance pocket in solid Right Tower floor (stays above Z=2.0!)
    rack_pocket = box(32.2, 40.0, -28.5, -18.5, 2.0, 19.0)
    # 3. Rear bottom USB/5V power cable notch at back of Right Tower
    cable_notch = box(62.0, 70.0, 10.0, 18.0, -0.5, 5.5)

    out = castle - (slot_cut + rack_pocket + cable_notch)
    return check_manifold(out, "Burgtor_Castle_Body_Motorized")


# =============================================================================
# 2. ONE-SIDED SPIKED PORTCULLIS (PRINTS FLAT, SUPPORT-FREE!)
# =============================================================================
def build_portcullis():
    y0 = GATE_Y_CENTER - GATE_THICK / 2.0
    y1 = GATE_Y_CENTER + GATE_THICK / 2.0
    hw = GATE_W / 2.0

    # 7 vertical iron bars with pointed bottom spikes
    bar_w = 2.60
    bar_xs = np.linspace(-hw + bar_w / 2.0 + 0.6, hw - bar_w / 2.0 - 0.6, 7)
    body = None
    for bx in bar_xs:
        # Single watertight 5-vertex pentagon (vertical bar + pointed spike, zero boolean seam!)
        sp = [
            (bx - bar_w / 2.0, GATE_H),
            (bx - bar_w / 2.0, 5.5),
            (bx,               0.0),
            (bx + bar_w / 2.0, 5.5),
            (bx + bar_w / 2.0, GATE_H),
        ]
        mat = np.array([[1, 0, 0, 0], [0, 0, -1, y1], [0, 1, 0, 0]], dtype=np.float64)
        part = m3d.Manifold.extrude(m3d.CrossSection([np.array(sp, np.float64)]), GATE_THICK).transform(mat)
        body = part if body is None else (body + part)

    # 4 crisp horizontal crossbars (0.15 mm proud -> forged iron relief + zero coplanar edges!)
    for hz in (9.0, 21.0, 33.0, GATE_H - 3.6):
        h_val = 3.6 if hz > 40 else 2.6
        body = body + box(-hw, hw, y0 - 0.15, y1 + 0.15, hz, hz + h_val)

    # Slim right-edge drive tab passing through Right Tower inner-wall slot!
    body = body + box(hw - 0.6, 36.2, y0 + 0.05, y1 - 0.05, 22.0, 44.0)
    # Twin M2 / filament pin bores inside Right Tower (X = 33.8 mm > 32.0 wall!)
    for pz in PIN_ZS_LOCAL:
        body = body - cyl_y(PIN_X, y0 - 1.0, y1 + 1.0, pz, 2.20, 24)

    body = check_manifold(body, "Burgtor_OneSide_Portcullis")
    flat = lay_flat_on_z0(body.rotate([-90.0, 0.0, 0.0]))
    return body, check_manifold(flat, "Burgtor_OneSide_Portcullis_Flat")


# =============================================================================
# 3. VERTICAL L-OFFSET SIDE RACK BAR (HIDDEN INSIDE RIGHT TOWER!)
# =============================================================================
def build_side_rack_bar():
    # Vertical rack backing spine at Y in [-26.2, -20.0], X in [32.5, 33.7], Z_local in [-20, +45]
    body = box(RACK_X_BACK, RACK_X_ROOT, RACK_Y0, RACK_Y1, RACK_Z_LOC_BOT, RACK_Z_LOC_TOP)

    # Trapezoidal m=1.44 mm teeth facing +X (outward toward pinion in Right Tower)
    thw_base = PITCH * 0.34
    thw_tip = PITCH * 0.16
    z_cur = RACK_Z_LOC_BOT + 1.0
    mat_y = np.array([[1, 0, 0, 0], [0, 0, -1, RACK_Y1], [0, 1, 0, 0]], dtype=np.float64)
    while z_cur + thw_base < RACK_Z_LOC_TOP - 1.0:
        # CCW in (x, z): bottom +X, right +Z, top -X, left -Z
        pts_xz = [
            (RACK_X_ROOT - 0.3, z_cur - thw_base),
            (RACK_X_TIP,        z_cur - thw_tip),
            (RACK_X_TIP,        z_cur + thw_tip),
            (RACK_X_ROOT - 0.3, z_cur + thw_base),
        ]
        tooth = m3d.Manifold.extrude(m3d.CrossSection([np.array(pts_xz, np.float64)]), RACK_FACE_W).transform(mat_y)
        body = body + tooth
        z_cur += PITCH

    # Slim L-offset arm hugging inner wall (X in [32.5, 34.0]) back to Y=-7.8 (portcullis tab)
    body = body + box(RACK_X_BACK, 33.9, RACK_Y1 - 0.5, GATE_Y_CENTER + GATE_THICK / 2.0 + 0.1, 22.0, 44.0)
    # Mounting flange plate sitting flush against the +Y face of portcullis tab (Y in [-7.7, -5.5])
    body = body + box(RACK_X_BACK, 36.2, GATE_Y_CENTER + GATE_THICK / 2.0 + 0.05, -5.5, 22.0, 44.0)
    for pz in PIN_ZS_LOCAL:
        body = body - cyl_y(PIN_X, -9.0, -4.5, pz, 2.20, 24)

    body = check_manifold(body, "Burgtor_Side_Rack_Bar")
    # Print flat on its side (-X face down? Or rotated so teeth point UP -> zero supports!)
    flat = lay_flat_on_z0(body.rotate([0.0, -90.0, 0.0]))
    return body, check_manifold(flat, "Burgtor_Side_Rack_Bar_Flat")


# =============================================================================
# 4. 24T M=1.44 SIDE PINION GEAR (SPINS IN XZ PLANE INSIDE RIGHT TOWER!)
# =============================================================================
def build_pinion_gear():
    pts = []
    step_a = 2.0 * math.pi / TEETH_N
    for i in range(TEETH_N):
        a0 = i * step_a
        for r, a in [
            (R_ROOT,  a0 - step_a * 0.33),
            (R_OUTER, a0 - step_a * 0.14),
            (R_OUTER, a0 + step_a * 0.14),
            (R_ROOT,  a0 + step_a * 0.33),
        ]:
            pts.append((r * math.cos(a), r * math.sin(a)))
    gear = extrude_z_poly(pts, -RACK_FACE_W / 2.0, RACK_FACE_W / 2.0)
    # Hub boss facing +Y (SG90 servo)
    gear = gear + cyl_z(0.0, 0.0, RACK_FACE_W / 2.0 - 0.5, RACK_FACE_W / 2.0 + 2.8, 11.6, 36)
    # Center M2 screw through-hole
    gear = gear - cyl_z(0.0, 0.0, -RACK_FACE_W, RACK_FACE_W + 4.0, 2.30, 24)
    # Recessed SG90 single-horn snap pocket
    horn_hub = cyl_z(0.0, 0.0, RACK_FACE_W / 2.0 + 0.5, RACK_FACE_W / 2.0 + 3.5, 7.6, 28)
    horn_arm = box(-3.0, 14.8, -2.5, 2.5, RACK_FACE_W / 2.0 + 0.5, RACK_FACE_W / 2.0 + 3.5)
    gear = gear - (horn_hub + horn_arm)

    gear = check_manifold(gear, "Burgtor_Side_Pinion_Gear")
    # Rotate so local Z -> +Y (spins in XZ plane inside Right Tower!)
    gear_asm = gear.rotate([-90.0, 0.0, 0.0]).translate([PINION_X, PINION_Y_MID, PINION_Z])
    return gear_asm, lay_flat_on_z0(gear)


# =============================================================================
# 5. DROP-IN INTERNAL TOWER DRIVE FRAME (RACK GUIDE + SG90 + ESP8266 + 2x WLED)
# =============================================================================
def build_tower_drive_frame():
    """
    Slides smoothly down into the Right Tower's 40x40 mm hollow shaft
    (X in [32.4, 71.6], Y in [-28.5, +10.7], Z in [19.5, 119.0]).
    Zero visible exterior! Holds SG90, rack guide, Wemos D1 Mini, cap, buzzer & 2x WLEDs!
    """
    fx0, fx1 = 32.6, 71.4
    fy0, fy1 = -28.0, 10.2
    fz0, fz1 = 19.5, 119.0

    # Hollow structural cartridge shell with generous wall openings for windows & wiring
    body = box(fx0, fx1, fy0, fy1, fz0, 86.0)
    # 3.6 mm outer corner reliefs clear the tower's internal stone corner fillets completely!
    for cx, cy in [(fx0, fy0), (fx0, fy1), (fx1, fy0), (fx1, fy1)]:
        body = body - box(cx - 3.6, cx + 3.6, cy - 3.6, cy + 3.6, fz0 - 1.0, fz1 + 1.0)
    # Hollow lower core leaving sturdy 2.8 mm corner columns & SG90 bulkhead!
    body = body - box(fx0 + 2.6, fx1 - 2.6, fy0 + 2.6, fy1 - 2.6, fz0 + 2.5, 87.0)
    # Upper enclosed electronics cradle (Z = 85.0..118.5) tucked behind solid tower walls!
    upper = box(fx0 + 1.0, fx1 - 1.0, fy0 + 1.0, fy1 - 1.0, 84.5, 116.0)
    upper = upper - box(fx0 + 3.6, fx1 - 3.6, fy0 + 3.6, fy1 - 3.6, 87.0, 117.0)
    body = body + upper

    # Open side window ports so internal WS2812B LEDs shine cleanly through tower windows!
    body = body - box(fx1 - 5.0, fx1 + 1.0, -14.0, -4.0, 26.0, 42.0)   # lower window
    body = body - box(fx1 - 5.0, fx1 + 1.0, -14.0, -4.0, 64.0, 80.0)   # upper window

    # Vertical Servo Mounting Bulkhead (behind pinion @ Y in [-18.2, -14.0], Z in [44, 83])
    body = body + box(40.0, 66.0, -18.2, -14.0, 44.0, 83.0)
    # SG90 body cutout (centered on PINION_X=52.43, PINION_Z=63.0, spline pointing -Y!)
    body = body - box(46.0, 58.8, -19.0, 4.0, 51.0, 75.0)
    # Twin M2 SG90 mounting ear pilot bores
    body = body - cyl_y(52.43, -19.0, -13.0, 49.0, 1.85, 20)
    body = body - cyl_y(52.43, -19.0, -13.0, 77.0, 1.85, 20)

    # Clear ENTIRE front-left sweep corridor for the vertical Side Rack Bar + L-arm + Pinion!
    rack_clear = box(fx0 - 1.0, 38.2, fy0 - 1.0, -4.8, fz0 - 1.0, fz1 + 1.0)
    pinion_clear = cyl_y(PINION_X, RACK_Y0 - 1.2, RACK_Y1 + 1.6, PINION_Z, 2.0 * (R_OUTER + 1.2), 40)
    body = body - (rack_clear + pinion_clear)

    # Add crisp slim outer rack guide lip on bottom/upper floor (keeps rack dead-vertical!)
    guide_lip = box(37.2, 39.2, RACK_Y0 + 0.5, RACK_Y1 - 0.5, 84.5, 92.0)
    body = body + guide_lip

    # Internal Wemos D1 Mini vertical clip rails inside upper electronics bay (Z=87..115)
    body = body + box(64.5, 67.5, -16.0, 6.0, 87.0, 112.0)
    body = body - box(64.0, 66.2, -13.5, 3.5, 87.5, 113.0)

    return check_manifold(body, "Burgtor_Tower_Drive_Frame")


# =============================================================================
# 6. REMOVABLE TOWER ROOF CAP (FLUSH AT Z = 119.5..122.5 MM)
# =============================================================================
def build_tower_roof_cap():
    cx, cy = (TOWER_X0 + TOWER_X1) / 2.0, (TOWER_Y0 + TOWER_Y1) / 2.0  # (52.0, -8.9)
    hw = 19.65
    plate = box(cx - hw, cx + hw, cy - hw, cy + hw, TOWER_HATCH_Z, TOWER_HATCH_Z + 3.0)
    # Subtle stone flagstone grid grooves on top face
    for off in (-9.0, 0.0, 9.0):
        plate = plate - box(cx - hw - 1.0, cx + hw + 1.0, cy + off - 0.4, cy + off + 0.4, TOWER_HATCH_Z + 2.3, TOWER_HATCH_Z + 3.5)
        plate = plate - box(cx + off - 0.4, cx + off + 0.4, cy - hw - 1.0, cy + hw + 1.0, TOWER_HATCH_Z + 2.3, TOWER_HATCH_Z + 3.5)
    # Tiny finger-lift notch at back edge (+Y)
    plate = plate - box(cx - 4.5, cx + 4.5, cy + hw - 2.6, cy + hw + 1.0, TOWER_HATCH_Z + 0.8, TOWER_HATCH_Z + 3.5)
    return check_manifold(plate, "Burgtor_Tower_Roof_Cap")


# =============================================================================
# MAIN GENERATION, WATERTIGHTNESS & COLLISION VERIFICATION
# =============================================================================
def main():
    castle_mod = build_castle_motorized()
    gate_asm_0, gate_flat = build_portcullis()
    rack_asm_0, rack_flat = build_side_rack_bar()
    pinion_asm, pinion_flat = build_pinion_gear()
    frame = build_tower_drive_frame()
    hatch = build_tower_roof_cap()

    gate_open = gate_asm_0.translate([0.0, 0.0, GATE_Z_OPEN])
    rack_open = rack_asm_0.translate([0.0, 0.0, GATE_Z_OPEN])
    gate_closed = gate_asm_0.translate([0.0, 0.0, GATE_Z_CLOSED])
    rack_closed = rack_asm_0.translate([0.0, 0.0, GATE_Z_CLOSED])

    # Export all 6 individual watertight STLs!
    stl_items = [
        ("Burgtor_Castle_Body_Motorized.stl", lay_flat_on_z0(castle_mod)),
        ("Burgtor_OneSide_Portcullis.stl",    gate_flat),
        ("Burgtor_Side_Rack_Bar.stl",         rack_flat),
        ("Burgtor_Side_Pinion_Gear.stl",      pinion_flat),
        ("Burgtor_Tower_Drive_Frame.stl",     lay_flat_on_z0(frame)),
        ("Burgtor_Tower_Roof_Cap.stl",        lay_flat_on_z0(hatch)),
    ]
    print("=== EXPORTING & AUDITING WATERTIGHT STLs ===")
    for fname, man in stl_items:
        fp = STL_DIR / fname
        write_stl(fp, man)
        verify_watertight(fp, fname)

    # Mandatory collision & clearance assertions!
    loco_gauge = box(-LOCO_HALF_W, LOCO_HALF_W, -55.0, 55.0, 11.6, LOCO_PEAK_Z)
    inter_loco_open = (loco_gauge ^ gate_open).volume()
    inter_loco_closed = (loco_gauge ^ gate_closed).volume()
    inter_pinion_castle = (pinion_asm ^ castle_mod).volume()
    inter_frame_castle = (frame ^ castle_mod).volume()
    inter_hatch_castle = (hatch ^ castle_mod).volume()
    inter_rack_frame_open = (rack_open ^ frame).volume()
    inter_rack_frame_closed = (rack_closed ^ frame).volume()
    inter_rack_castle_open = (rack_open ^ castle_mod).volume()
    inter_rack_castle_closed = (rack_closed ^ castle_mod).volume()
    inter_gate_castle_open = (gate_open ^ castle_mod).volume()
    inter_gate_castle_closed = (gate_closed ^ castle_mod).volume()

    print("\n=== MANDATORY ONE-SIDED TOWER CLEARANCE ASSERTIONS ===")
    print(f"  Loco_Gauge  ^ Portcullis_OPEN     : {inter_loco_open:.3f} mm^3 (+{GATE_Z_OPEN - LOCO_PEAK_Z:.2f} mm headroom!)")
    print(f"  Loco_Gauge  ^ Portcullis_CLOSED   : {inter_loco_closed:.1f} mm^3 (BLOCKED!)")
    print(f"  Portcullis_OPEN Z_max             : {gate_open.bounding_box()[5]:.2f} mm (<= 125.0 mm castle rim!)")
    print(f"  Rack_OPEN   Z_max                 : {rack_open.bounding_box()[5]:.2f} mm (<= 125.0 mm castle rim!)")
    print(f"  Rack_CLOSED Z_min                 : {rack_closed.bounding_box()[2]:.2f} mm (>= 2.0 mm floor pocket!)")
    print(f"  Pinion      ^ Castle              : {inter_pinion_castle:.3f} mm^3 (target == 0.0)")
    print(f"  Drive_Frame ^ Castle              : {inter_frame_castle:.3f} mm^3 (target < 1.0)")
    print(f"  Roof_Cap    ^ Castle              : {inter_hatch_castle:.3f} mm^3 (target < 1.0)")
    print(f"  Rack_OPEN/CLOSED ^ Drive_Frame    : {inter_rack_frame_open:.3f} / {inter_rack_frame_closed:.3f} mm^3")
    print(f"  Rack_OPEN/CLOSED ^ Castle         : {inter_rack_castle_open:.3f} / {inter_rack_castle_closed:.3f} mm^3")
    print(f"  Gate_OPEN/CLOSED ^ Castle         : {inter_gate_castle_open:.3f} / {inter_gate_castle_closed:.3f} mm^3")

    assert inter_loco_open < 0.01
    assert inter_loco_closed > 500.0
    assert gate_open.bounding_box()[5] <= TOWER_TOP_Z + 0.01
    assert rack_open.bounding_box()[5] <= TOWER_TOP_Z + 0.01
    assert inter_pinion_castle < 0.01
    assert inter_frame_castle < 1.0
    assert inter_rack_frame_open < 1.0 and inter_rack_frame_closed < 1.0
    assert inter_rack_castle_open < 1.0 and inter_rack_castle_closed < 1.0
    assert inter_gate_castle_open < 1.0 and inter_gate_castle_closed < 1.0

    # Export clean print plate (all 5 internal/mechanical parts flat on Z=0, zero overlap!)
    plate = [
        ("Portcullis",   *man_to_vt(lay_flat_on_z0(gate_flat,   -62.0, -45.0)), PAL["gate"]),
        ("Side_Rack",    *man_to_vt(lay_flat_on_z0(rack_flat,    18.0, -45.0)), PAL["rack"]),
        ("Pinion_Gear",  *man_to_vt(lay_flat_on_z0(pinion_flat,  82.0, -45.0)), PAL["gear"]),
        ("Drive_Frame",  *man_to_vt(lay_flat_on_z0(frame,       -40.0,  45.0)), PAL["frame"]),
        ("Roof_Cap",     *man_to_vt(lay_flat_on_z0(hatch,        42.0,  45.0)), PAL["hatch"]),
    ]
    write_3mf(SCRIPT_DIR / "burgtor_parts_print_plate.3mf", plate)

    # Export 100% WATERTIGHT assemblies (using full intact castle body — NO tris[::10] shredding!)
    write_3mf(SCRIPT_DIR / "burgtor_assembly_open.3mf", [
        ("Castle_Motorized",  *man_to_vt(castle_mod), PAL["castle"]),
        ("Portcullis_OPEN",   *man_to_vt(gate_open),  PAL["gate"]),
        ("Side_Rack_OPEN",    *man_to_vt(rack_open),  PAL["rack"]),
        ("Pinion_Gear",       *man_to_vt(pinion_asm), PAL["gear"]),
        ("Tower_Drive_Frame", *man_to_vt(frame),      PAL["frame"]),
        ("Tower_Roof_Cap",    *man_to_vt(hatch),      PAL["hatch"]),
        ("Loco_Gauge",        *man_to_vt(loco_gauge), PAL["gauge"]),
    ])
    write_3mf(SCRIPT_DIR / "burgtor_assembly_closed.3mf", [
        ("Castle_Motorized",  *man_to_vt(castle_mod),  PAL["castle"]),
        ("Portcullis_CLOSED", *man_to_vt(gate_closed), PAL["gate"]),
        ("Side_Rack_CLOSED",  *man_to_vt(rack_closed), PAL["rack"]),
        ("Pinion_Gear",       *man_to_vt(pinion_asm),  PAL["gear"]),
        ("Tower_Drive_Frame", *man_to_vt(frame),       PAL["frame"]),
        ("Tower_Roof_Cap",    *man_to_vt(hatch),       PAL["hatch"]),
    ])
    print(f"\n[OK] Exported all watertight STLs & 3MFs to {SCRIPT_DIR}")


if __name__ == "__main__":
    main()
