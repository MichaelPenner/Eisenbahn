"""
Smart Railway Control Center - Reworked BRIO Charging Station Track Generator (v4)
Starter-Kit Edition: Bidirectional NFC + Insulating Cap + Pyramid RGB Light-Well + Screwed ESP Mount

Changes in v4 (over v3):
  1. Extended 100 mm Bidirectional Charging Pad & Exact NFC Tag Alignment (ΔY = ±40.0 mm vs Wagon 2):
       - Flat copper crest Y in [-72.0, +28.0] (100.0 mm flat at Z = 14.20 mm), center Y = -22.0 mm.
       - Cosine entry/exit ramps (10.0 mm): Y in [-82, -72] and [+28, +38].
       - Underside Ø26.0 mm NFC pocket centered at Y = -22.0 mm (Z = 7.60..8.40 mm) so when
         Wagon 2's RC522 Mini reads the tag from EITHER direction, its pogo pins sit dead-on
         the flat copper crest!
  2. Dead-Flat Underside Ceiling (Z = 6.60 mm) + Flush Press-In Insulating NFC Cap:
       - Entire charging bay ceiling flat at Z = 6.60 mm (Y in [-94.0, +49.0], X in [-13.1, +13.1])
         so all 3 underside copper strips run straight & continuously from -Y chutes -> across cap -> +Y chutes.
       - Stepped flush rebate (26.2 x 28.4 mm, Z = 6.60..7.60 mm) accepts Charging_Track_NFC_Cap.stl
         (25.8 x 28.0 x 1.00 mm w/ 0.25 mm copper-tape alignment grooves at X = -6.5, 0.0, +6.5 mm).
  3. Exact Official Waveshare ESP32-C6-LCD-1.47 Bay (from ESP32-C6-LCD-1.47.pdf):
       - PCB: 20.32 x 36.37 mm, LCM: 19.39 x 36.28 x 1.45 mm, total stack incl. PMMA RGB diffuser = 5.10 mm.
       - 4x M2.00-2.5H brass standoffs (2.50 mm tall) -> total glass-top-to-standoff-bottom = 7.60 mm.
       - Display centered at Y = +73.50 mm, LCD glass FLUSH at Z = 12.00 mm -> standoff bottoms at Z = 4.40 mm!
  4. 4-Sided Pyramid RGB Light-Well Opening:
       - Reveals the inbuilt side RGB LEDs through the clear PMMA acrylic diffuser:
         * Along +/-Y (Z = 8.80..12.00 mm): dramatic 45° outward flare from ±18.60 -> ±21.80 mm.
         * Along +/-X: ±10.45 mm up to Z = 10.75 mm (crisp 1.65 mm wheel-groove guide edge!), then
           chamfers outward to ±10.90 mm (strictly clear of X = ±10.95 mm locomotive wheel inner tread!).
  5. Screwed Bottom-Plate Mount (Charging_Track_Bottom_Cover.stl):
       - 4x integrated cylindrical M2 bosses rising from Z = 1.60 to exact Z = 4.40 mm at the
         exact official factory M2 standoff coordinates:
           USB-C end (-Y): X = ±8.16 mm, Y = +57.715 mm
           Antenna end (+Y): X = ±6.64 mm, Y = +89.715 mm  (exact 32.00 mm spacing!)
       - Countersunk Ø2.25 mm clearance holes for 4x M2 x 5 mm flat-head screws lock the ESP
         rigidly to the bottom plate with the screen perfectly flush at Z = 12.00 mm!

Run with:
    py -3 cad/Tracks/Smart_Motorized/Charging_Track/generate_charging_track_cad.py
"""

import math
import pathlib
import struct
import zipfile
import numpy as np
import manifold3d as m3d

TRACKS_DIR = pathlib.Path(__file__).resolve().parent
REF_NPZ = TRACKS_DIR / "charging_track_ref.npz"
V2_BACKUP_NPZ = TRACKS_DIR / "charging_track_ref_v2_backup.npz"
OUT_STL = TRACKS_DIR / "Charging_Track.stl"
OUT_COVER_STL = TRACKS_DIR / "Charging_Track_Bottom_Cover.stl"
OUT_NFC_CAP_STL = TRACKS_DIR / "Charging_Track_NFC_Cap.stl"
OUT_ASM_3MF = TRACKS_DIR / "Charging_Track_Assembly.3mf"
OUT_PLATE_3MF = TRACKS_DIR / "Charging_Track_Print_Plate.3mf"

WOOD_TOP_Z = 12.00
GROOVE_FLOOR_Z = 9.10
BUMP_PEAK_Z = 14.20
POGO_XS = (-6.50, 0.00, 6.50)

# Extended 100 mm Bidirectional Charging Pad (Y axis, centered at Y = -22.0 mm)
PAD_Y_START = -82.0
PAD_RAMP_LEN = 10.0
PAD_FLAT_Y0 = PAD_Y_START + PAD_RAMP_LEN   # -72.0
PAD_FLAT_Y1 = 28.0                         # +28.0 (100.0 mm flat crest!)
PAD_Y_END = PAD_FLAT_Y1 + PAD_RAMP_LEN     # +38.0
PAD_CENTER_Y = -22.0

# Dead-flat underside charging bay ceiling & flush NFC Cap rebate
BAY_CEILING_Z = 6.60
NFC_POCKET_D = 26.0
NFC_POCKET_Z0 = 7.60
NFC_POCKET_Z1 = 8.40   # leaves 0.70 mm solid plastic below Z = 9.10 wheel groove floor!
NFC_CAP_REBATE_W = 26.20
NFC_CAP_REBATE_L = 28.40
NFC_CAP_W = 25.80      # 0.20 mm per-side print clearance
NFC_CAP_L = 28.00
NFC_CAP_Z0 = BAY_CEILING_Z  # 6.60 (flush with bay ceiling!)
NFC_CAP_Z1 = 7.60           # 1.00 mm thick insulating cap

# Exact Official Waveshare ESP32-C6-LCD-1.47 Dimensions (ESP32-C6-LCD-1.47.pdf)
DISP_CENTER_Y = 73.50
DISP_PCB_W = 20.32
DISP_PCB_L = 36.37
DISP_Y_USB_EDGE = DISP_CENTER_Y - DISP_PCB_L / 2.0   # +55.315 mm (USB-C faces -Y toward bay)
DISP_Y_ANT_EDGE = DISP_CENTER_Y + DISP_PCB_L / 2.0   # +91.685 mm
DISP_LCM_W = 19.39
DISP_LCM_L = 36.28
DISP_LCM_THICK = 1.45
DISP_STACK_TO_PCB_BOT = 5.10     # LCD top to PCB underside (incl. PMMA acrylic RGB diffuser)
DISP_STANDOFF_H = 2.50           # 4x M2.00-2.5H brass standoffs
DISP_TOTAL_STACK = DISP_STACK_TO_PCB_BOT + DISP_STANDOFF_H  # 7.60 mm
DISP_LCD_TOP_Z = WOOD_TOP_Z      # 12.00 mm (flush with track top!)
DISP_STANDOFF_BOT_Z = DISP_LCD_TOP_Z - DISP_TOTAL_STACK     # 4.40 mm

# Exact factory M2 standoff coordinates (32.00 mm longitudinal spacing!)
ESP_M2_HOLES = [
    (-8.16, DISP_Y_USB_EDGE + 2.40),   # (-8.16, 57.715)
    ( 8.16, DISP_Y_USB_EDGE + 2.40),   # (+8.16, 57.715)
    (-6.64, DISP_Y_ANT_EDGE - 1.97),   # (-6.64, 89.715)
    ( 6.64, DISP_Y_ANT_EDGE - 1.97),   # (+6.64, 89.715)
]
ESP_BOOT_Y = DISP_Y_USB_EDGE + 7.04  # +62.355 mm

# Bottom cover & perimeter M2 screw posts
COVER_Z_TOP = 1.60
RABBET_Z_TOP = 1.80
RABBET_X = 18.20
RABBET_Y0 = -94.5
RABBET_Y1 = 94.8
M2_POSTS = [
    (-16.8, -82.0),
    ( 16.8, -82.0),
    (-16.8,  86.0),
    ( 16.8,  86.0),
]


def box(x0, x1, y0, y1, z0, z1):
    return m3d.Manifold.cube([x1 - x0, y1 - y0, z1 - z0], False).translate([x0, y0, z0])


def rounded_box(x0, x1, y0, y1, z0, z1, r=1.5, segs=24):
    w = x1 - x0
    l = y1 - y0
    r = min(r, w / 2.0 - 0.05, l / 2.0 - 0.05)
    cs = (
        m3d.CrossSection.square([w - 2 * r, l], True)
        + m3d.CrossSection.square([w, l - 2 * r], True)
    )
    for sx in (-1, 1):
        for sy in (-1, 1):
            cs = cs + m3d.CrossSection.circle(r, segs).translate([sx * (w / 2 - r), sy * (l / 2 - r)])
    return m3d.Manifold.extrude(cs, z1 - z0).translate([(x0 + x1) / 2.0, (y0 + y1) / 2.0, z0])


def cyl_z(x, y, z0, z1, d, segs=64):
    return m3d.Manifold.cylinder(z1 - z0, d / 2.0, d / 2.0, segs, False).translate([x, y, z0])


def cyl_y(x, y0, y1, z, d, segs=36):
    return (
        m3d.Manifold.cylinder(y1 - y0, d / 2.0, d / 2.0, segs, False)
        .rotate([-90, 0, 0])
        .translate([x, y0, z])
    )


def frustum_box(cx, cy, wx0, wy0, wx1, wy1, z0, z1):
    verts = np.array([
        [cx - wx0, cy - wy0, z0], [cx + wx0, cy - wy0, z0],
        [cx + wx0, cy + wy0, z0], [cx - wx0, cy + wy0, z0],
        [cx - wx1, cy - wy1, z1], [cx + wx1, cy - wy1, z1],
        [cx + wx1, cy + wy1, z1], [cx - wx1, cy + wy1, z1],
    ], dtype=np.float32)
    tris = np.array([
        [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
        [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5],
        [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7],
    ], dtype=np.uint32)
    return m3d.Manifold(m3d.Mesh(vert_properties=verts, tri_verts=tris))


def write_stl(path, manifold, header_text="Smart Railway BRIO Charging Track v4 (mm)"):
    mesh = manifold.to_mesh()
    verts = np.asarray(mesh.vert_properties, dtype=np.float32)[:, :3]
    tris = np.asarray(mesh.tri_verts, dtype=np.uint32)
    tri_pts = verts[tris]
    v0 = tri_pts[:, 1] - tri_pts[:, 0]
    v1 = tri_pts[:, 2] - tri_pts[:, 0]
    normals = np.cross(v0, v1)
    lengths = np.linalg.norm(normals, axis=1, keepdims=True)
    lengths[lengths == 0] = 1.0
    normals = (normals / lengths).astype(np.float32)

    header = header_text.encode("ascii", "ignore").ljust(80, b"\x00")[:80]
    rec_dtype = np.dtype([("n", "<f4", (3,)), ("v", "<f4", (3, 3)), ("attr", "<u2")])
    records = np.zeros(len(tris), dtype=rec_dtype)
    records["n"] = normals
    records["v"] = tri_pts
    with open(path, "wb") as f:
        f.write(header)
        f.write(struct.pack("<I", len(tris)))
        records.tofile(f)


PALETTE = {
    "wood":    ("#D8B480", "BRIO_Track_Body"),
    "cover":   ("#334155", "Bottom_Cover"),
    "cap":     ("#0EA5E9", "NFC_Insulating_Cap"),
    "copper":  ("#D97706", "Copper_Strips"),
    "pcb":     ("#15803D", "Waveshare_PCB"),
    "pmma":    ("#E0F2FE", "PMMA_RGB_Diffuser"),
    "lcd":     ("#0F172A", "ST7789_Display"),
    "brass":   ("#EAB308", "M2_Brass_Standoffs"),
    "ina":     ("#2563EB", "INA219_Sensor"),
    "mosfet":  ("#7C3AED", "HighSide_Switch_PTC"),
    "nfc":     ("#F59E0B", "NTAG213_25mm"),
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

    for idx, (name, man, color_key) in enumerate(named_parts, start=2):
        mesh = man.to_mesh()
        verts = np.asarray(mesh.vert_properties, dtype=np.float64)[:, :3]
        tris = np.asarray(mesh.tri_verts, dtype=np.int32)
        pidx = mat_idx.get(color_key, 0)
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


def build_base_solid_track():
    """Loads v2 backup NPZ and restores a clean solid 216 mm BRIO track deck (Z=0..12.00)."""
    src = V2_BACKUP_NPZ if V2_BACKUP_NPZ.exists() else REF_NPZ
    data = np.load(src)
    ref_m = m3d.Manifold(
        m3d.Mesh(vert_properties=np.asarray(data["verts"], np.float32), tri_verts=np.asarray(data["tris"], np.uint32))
    )
    plug_cavity = box(-10.05, 10.05, -78.2, 78.2, 0.0, 8.60)
    plug_side_cables = box(-19.99, 19.99, -8.2, 8.2, 0.0, 7.10)
    # Close leftover v3 side cable cutout (Y = 23..35 mm) with exact BRIO 1.06 mm bottom chamfer
    v3_side_profile_xz = [
        (-18.94, 0.00),
        ( 18.94, 0.00),
        ( 20.00, 1.06),
        ( 20.00, 7.50),
        (-20.00, 7.50),
        (-20.00, 1.06),
    ]
    mat_y = np.array([
        [1.0, 0.0, 0.0,  0.0],
        [0.0, 0.0, 1.0, 21.5],
        [0.0, 1.0, 0.0,  0.0],
    ], dtype=np.float32)
    plug_v3_side_cables = m3d.Manifold.extrude(m3d.CrossSection([v3_side_profile_xz]), 16.0).transform(mat_y)
    plug_chutes = (
        box(-9.45, 9.45, -75.0, -52.0, 8.0, 12.10)
        + box(-9.45, 9.45,  52.0,  75.0, 8.0, 12.10)
    )
    shave_old_bump = box(-9.60, 9.60, -85.0, 85.0, WOOD_TOP_Z, 16.5)
    base = (ref_m + plug_cavity + plug_side_cables + plug_v3_side_cables + plug_chutes) - shave_old_bump
    base = base + box(-9.45, 9.45, -90.0, 90.0, 0.0, WOOD_TOP_Z)
    return base


def build_extended_charging_pad():
    """Smooth cosine-ramped & side-chamfered 100 mm flat charging pad (Y in [-82.0, +38.0])."""
    pts_yz = [(PAD_Y_START, 10.60), (PAD_Y_END, 10.60)]
    for i in range(12, -1, -1):
        u = i / 12.0
        y = PAD_FLAT_Y1 + u * PAD_RAMP_LEN
        s = 0.5 * (1.0 + math.cos(math.pi * u))
        z = (WOOD_TOP_Z - 0.10) + (BUMP_PEAK_Z - (WOOD_TOP_Z - 0.10)) * s
        pts_yz.append((y, z))
    for i in range(12, -1, -1):
        u = i / 12.0
        y = PAD_Y_START + u * PAD_RAMP_LEN
        s = 0.5 * (1.0 - math.cos(math.pi * u))
        z = (WOOD_TOP_Z - 0.10) + (BUMP_PEAK_Z - (WOOD_TOP_Z - 0.10)) * s
        pts_yz.append((y, z))

    mat_pad = np.array([
        [0.0, 0.0, 1.0, -9.45],
        [1.0, 0.0, 0.0,  0.00],
        [0.0, 1.0, 0.0,  0.00],
    ], dtype=np.float32)
    pad = m3d.Manifold.extrude(m3d.CrossSection([pts_yz]), 18.90).transform(mat_pad)

    pad_len = (PAD_Y_END - PAD_Y_START) + 4.0
    mat_wedge = np.array([
        [1.0, 0.0,  0.0,  0.0],
        [0.0, 0.0, -1.0, PAD_Y_END + 2.0],
        [0.0, 1.0,  0.0,  0.0],
    ], dtype=np.float32)
    for sx in (-1, 1):
        w_pts = [
            (sx * 9.50, WOOD_TOP_Z - 0.05),
            (sx * 11.0, WOOD_TOP_Z - 0.05),
            (sx * 11.0, BUMP_PEAK_Z + 1.0),
            (sx * 8.50, BUMP_PEAK_Z + 1.0),
        ]
        if sx < 0:
            w_pts = list(reversed(w_pts))
        wedge = m3d.Manifold.extrude(m3d.CrossSection([w_pts]), pad_len).transform(mat_wedge)
        pad = pad - wedge

    assert pad.status() == m3d.Error.NoError and pad.volume() > 1000
    return pad


def build_divider_groove(x0, x1, depth=0.50):
    """Surface-following 0.50 mm insulating groove along extended charging pad."""
    pts_yz = [
        (PAD_Y_START - 2.0, BUMP_PEAK_Z + 1.0),
        (PAD_Y_START - 2.0, WOOD_TOP_Z - depth),
    ]
    for i in range(13):
        u = i / 12.0
        y = PAD_Y_START + u * PAD_RAMP_LEN
        s = 0.5 * (1.0 - math.cos(math.pi * u))
        z = (WOOD_TOP_Z - depth) + (BUMP_PEAK_Z - WOOD_TOP_Z) * s
        pts_yz.append((y, z))
    for i in range(13):
        u = i / 12.0
        y = PAD_FLAT_Y1 + u * PAD_RAMP_LEN
        s = 0.5 * (1.0 + math.cos(math.pi * u))
        z = (WOOD_TOP_Z - depth) + (BUMP_PEAK_Z - WOOD_TOP_Z) * s
        pts_yz.append((y, z))
    pts_yz.extend([
        (PAD_Y_END + 2.0, WOOD_TOP_Z - depth),
        (PAD_Y_END + 2.0, BUMP_PEAK_Z + 1.0),
    ])
    mat = np.array([
        [0.0, 0.0, 1.0, x0],
        [1.0, 0.0, 0.0, 0.0],
        [0.0, 1.0, 0.0, 0.0],
    ], dtype=np.float32)
    return m3d.Manifold.extrude(m3d.CrossSection([pts_yz]), x1 - x0).transform(mat)


def build_one_way_feed_chute(x0, x1, y_near, y_far, direction=-1, z_bot=BAY_CEILING_Z, z_top=WOOD_TOP_Z):
    """Support-free funneled copper-tape feed chute ending cleanly at the dead-flat ceiling Z=6.60."""
    ramp_len = 2.6
    far_flare = 0.65
    if direction < 0:
        pts = [
            (y_near - ramp_len, z_bot - 0.5),
            (y_far + far_flare, z_bot - 0.5),
            (y_far + far_flare, z_bot),
            (y_far,             z_top),
            (y_far,             z_top + 0.5),
            (y_near,            z_top + 0.5),
            (y_near,            z_top),
            (y_near - ramp_len, z_bot),
        ]
        pts = list(reversed(pts))
    else:
        pts = [
            (y_near + ramp_len, z_bot - 0.5),
            (y_far - far_flare, z_bot - 0.5),
            (y_far - far_flare, z_bot),
            (y_far,             z_top),
            (y_far,             z_top + 0.5),
            (y_near,            z_top + 0.5),
            (y_near,            z_top),
            (y_near + ramp_len, z_bot),
        ]
    mat = np.array([
        [0.0, 0.0, 1.0, x0],
        [1.0, 0.0, 0.0, 0.0],
        [0.0, 1.0, 0.0, 0.0],
    ], dtype=np.float32)
    return m3d.Manifold.extrude(m3d.CrossSection([pts]), x1 - x0).transform(mat)


def build_display_cutouts():
    """
    Exact Waveshare ESP32-C6-LCD-1.47 bay + 4-sided outward-flaring Pyramid RGB Light-Well:
      - Lower PCB bay (Z = -0.5..8.10): X in [-12.6, +12.6] (clears side BOOT/RST buttons!),
        Y in [52.2, 93.8] (leaves 1.00 mm solid deck under Z=9.10 wheel grooves!).
      - Middle acrylic/glass aperture (Z = 8.05..10.75): X in [-10.45, +10.45], Y in [54.90, 92.10]
        (keeps wheel groove floors at X=±10.48 untouched & leaves a crisp 1.65 mm wheel-guide edge!).
      - 4-sided Pyramid RGB Light-Well Flare:
          * Along ±Y (Z = 8.80..12.00): 45° outward flare ±18.60 -> ±21.80 mm (reveals glowing PMMA sides!)
          * Along ±X (Z = 10.75..12.00): gentle outward chamfer ±10.45 -> ±10.90 mm (clears X=±10.95 wheel tread!)
    """
    pcb_bay = box(-12.6, 12.6, 52.2, 93.8, -0.5, 8.10)
    mid_aperture = box(-10.45, 10.45, DISP_CENTER_Y - 18.60, DISP_CENTER_Y + 18.60, 8.05, 10.75)

    # Lower-to-top Y-flaring pyramid revealing both glowing PMMA ends
    pyramid_y = frustum_box(0.0, DISP_CENTER_Y, 10.45, 18.60, 10.45, 21.80, 8.80, WOOD_TOP_Z + 0.02)
    # Upper X-and-Y chamfer completing the 4-sided pyramid frame while strictly clearing X=±10.95 wheel treads
    pyramid_top = frustum_box(0.0, DISP_CENTER_Y, 10.45, 20.55, 10.90, 21.80, 10.75, WOOD_TOP_Z + 0.02)
    return pcb_bay + mid_aperture + pyramid_y + pyramid_top


def build_nfc_cap():
    """Flush press-in insulating cap (25.8 x 28.0 x 1.00 mm) with 3 straight copper-tape guide grooves."""
    cap = rounded_box(
        -NFC_CAP_W / 2.0, NFC_CAP_W / 2.0,
        PAD_CENTER_Y - NFC_CAP_L / 2.0, PAD_CENTER_Y + NFC_CAP_L / 2.0,
        NFC_CAP_Z0, NFC_CAP_Z1,
        r=1.6,
    )
    # Subtle 0.25 mm deep guide grooves on the underside (Z=6.60) matching the 3 straight copper strips
    grooves = m3d.Manifold()
    for px in POGO_XS:
        grooves = grooves + box(
            px - 1.9, px + 1.9,
            PAD_CENTER_Y - NFC_CAP_L / 2.0 - 0.2, PAD_CENTER_Y + NFC_CAP_L / 2.0 + 0.2,
            NFC_CAP_Z0 - 0.05, NFC_CAP_Z0 + 0.25,
        )
    # Tiny pry-slot notch at one edge so the cap can be popped back out cleanly if ever replacing the tag
    grooves = grooves + box(-2.5, 2.5, PAD_CENTER_Y + NFC_CAP_L / 2.0 - 1.1, PAD_CENTER_Y + NFC_CAP_L / 2.0 + 0.2, NFC_CAP_Z0 - 0.05, NFC_CAP_Z0 + 0.55)
    res = cap - grooves
    shells = [s for s in res.decompose() if s.volume() > 0.1]
    assert res.status() == m3d.Error.NoError and len(shells) == 1
    return shells[0]


def build_bottom_cover():
    """Flush 1.60 mm bottom cover with 4x integrated M2 bosses fixing the Waveshare ESP flush at Z=12.00 mm."""
    plate = box(-RABBET_X + 0.2, RABBET_X - 0.2, RABBET_Y0 + 0.2, RABBET_Y1 - 0.2, 0.0, COVER_Z_TOP)

    # 4x integrated cylindrical M2 mounting bosses rising to exact Z = 4.40 mm (standoff bottom!)
    bosses = m3d.Manifold()
    for ex, ey in ESP_M2_HOLES:
        bosses = bosses + cyl_z(ex, ey, COVER_Z_TOP - 0.1, DISP_STANDOFF_BOT_Z, 4.60, 28)

    cover = plate + bosses
    cuts = m3d.Manifold()

    # 4x perimeter cover screws (M2 flat-head)
    for px, py in M2_POSTS:
        cuts = cuts + cyl_z(px, py, -0.5, COVER_Z_TOP + 0.5, 2.25, 24)
        cuts = cuts + m3d.Manifold.cylinder(0.9, 2.1, 1.125, 24, False).translate([px, py, -0.05])

    # 4x countersunk M2 x 5 mm screw holes through the Waveshare ESP mounting bosses
    for ex, ey in ESP_M2_HOLES:
        cuts = cuts + cyl_z(ex, ey, -0.5, DISP_STANDOFF_BOT_Z + 0.5, 2.25, 24)
        cuts = cuts + m3d.Manifold.cylinder(1.10, 2.20, 1.125, 24, False).translate([ex, ey, -0.05])

    # BOOT button paperclip access hole aligned to exact factory position
    cuts = cuts + cyl_z(-7.8, ESP_BOOT_Y, -0.5, COVER_Z_TOP + 0.5, 3.2, 24)

    # Subtle ventilation / RGB LED glow slots under charging bay
    for sy in (-55.0, -45.0, -35.0, -10.0, 0.0, 10.0, 20.0):
        cuts = cuts + box(-5.5, 5.5, sy - 1.1, sy + 1.1, -0.5, COVER_Z_TOP + 0.5)

    res = cover - cuts
    shells = [s for s in res.decompose() if s.volume() > 0.1]
    assert res.status() == m3d.Error.NoError and len(shells) == 1
    return shells[0]


def build_hardware_mockups():
    """Exact official hardware mockups for collision & flush-fit verification."""
    # Official Waveshare ESP32-C6-LCD-1.47 (screen top FLUSH at Z = 12.00 mm!)
    ws_lcd = box(-DISP_LCM_W / 2.0, DISP_LCM_W / 2.0, DISP_CENTER_Y - DISP_LCM_L / 2.0, DISP_CENTER_Y + DISP_LCM_L / 2.0, 10.55, 12.00)
    ws_pmma = box(-10.16, 10.16, DISP_Y_USB_EDGE, DISP_Y_ANT_EDGE, 8.50, 10.55)
    ws_pcb = box(-10.16, 10.16, DISP_Y_USB_EDGE, DISP_Y_ANT_EDGE, 6.90, 8.50)
    ws_standoffs = m3d.Manifold()
    for ex, ey in ESP_M2_HOLES:
        ws_standoffs = ws_standoffs + cyl_z(ex, ey, DISP_STANDOFF_BOT_Z, 6.90, 3.50, 20)

    # INA219 sensor breakout (25.5 x 22.3 x 4.0 mm) + MOSFET/PTC board (24 x 28 x 4.2 mm)
    ina = box(-11.15, 11.15, 14.0, 36.3, 2.00, 6.00)
    mos = box(-12.0, 12.0, -68.0, -40.0, 2.00, 6.20)
    # Ø25 mm NTAG213 tag inside Z=7.60..8.40 pocket above flush cap
    nfc = cyl_z(0.0, PAD_CENTER_Y, 7.75, 8.20, 25.0, 48)
    # 3 copper tape strips along top flat crest
    copper = (
        box(-8.4, -4.6, PAD_FLAT_Y0, PAD_FLAT_Y1, BUMP_PEAK_Z + 0.02, BUMP_PEAK_Z + 0.12)
        + box(-1.9,  1.9, PAD_FLAT_Y0, PAD_FLAT_Y1, BUMP_PEAK_Z + 0.02, BUMP_PEAK_Z + 0.12)
        + box( 4.6,  8.4, PAD_FLAT_Y0, PAD_FLAT_Y1, BUMP_PEAK_Z + 0.02, BUMP_PEAK_Z + 0.12)
    )
    # Locomotive inner wheel tread clearance gauge (X in [10.95, 14.75], Z >= 9.15)
    wheel_gauge = (
        box(-14.75, -10.95, -90.0, 95.0, 9.15, 22.0)
        + box( 10.95,  14.75, -90.0, 95.0, 9.15, 22.0)
    )
    return {
        "Waveshare_LCD": (ws_lcd, "lcd"),
        "Waveshare_PMMA": (ws_pmma, "pmma"),
        "Waveshare_PCB": (ws_pcb, "pcb"),
        "Waveshare_Standoffs": (ws_standoffs, "brass"),
        "INA219_Module": (ina, "ina"),
        "MOSFET_PTC_Board": (mos, "mosfet"),
        "NTAG213_25mm_Tag": (nfc, "nfc"),
        "Copper_Strips": (copper, "copper"),
        "Wheel_Clearance_Gauge": (wheel_gauge, "wood"),
    }


def lay_flat_on_z0(man, tx=0.0, ty=0.0):
    bb = man.bounding_box()
    cx = (bb[0] + bb[3]) / 2.0
    cy = (bb[1] + bb[4]) / 2.0
    return man.translate([tx - cx, ty - cy, -bb[2]])


def main():
    print("Building BRIO Charging Track v4 (Bidirectional NFC + Cap + Pyramid Light-Well + Screwed ESP Mount)...")
    base = build_base_solid_track()
    pad = build_extended_charging_pad()
    track = base + pad

    cuts = m3d.Manifold()

    # 1. Dead-flat underside charging bay ceiling (Z = 6.60 mm, Y in [-94.0, +49.0])
    cuts = cuts + box(-13.1, 13.1, -94.0, 49.0, -0.5, BAY_CEILING_Z)

    # 2. Dual side cable-exit channels (Y in [38.5, 49.5], Z = 0..5.5 mm)
    cuts = cuts + box(-21.0, 21.0, 38.5, 49.5, -0.5, 5.50)
    cuts = cuts + cyl_y(-19.5, 38.5, 49.5, 5.50, 3.0, 24)
    cuts = cuts + cyl_y( 19.5, 38.5, 49.5, 5.50, 3.0, 24)

    # 3. Underside circular NFC pocket (Ø26.0 mm, Z = 7.60..8.40 mm) + flush cap rebate (Z = 6.60..7.60 mm)
    cuts = cuts + cyl_z(0.0, PAD_CENTER_Y, NFC_POCKET_Z0 - 0.1, NFC_POCKET_Z1, NFC_POCKET_D, 64)
    cuts = cuts + rounded_box(
        -NFC_CAP_REBATE_W / 2.0, NFC_CAP_REBATE_W / 2.0,
        PAD_CENTER_Y - NFC_CAP_REBATE_L / 2.0, PAD_CENTER_Y + NFC_CAP_REBATE_L / 2.0,
        NFC_CAP_Z0 - 0.1, NFC_CAP_Z1,
        r=1.6,
    )

    # Subtle alignment guide marks on flat bay ceiling outside cap
    for px in POGO_XS:
        cuts = cuts + box(px - 0.4, px + 0.4, -84.0, -36.5, BAY_CEILING_Z - 0.05, BAY_CEILING_Z + 0.25)
        cuts = cuts + box(px - 0.4, px + 0.4,  -7.5,  39.0, BAY_CEILING_Z - 0.05, BAY_CEILING_Z + 0.25)

    # 4. Insulating divider grooves along extended 100 mm charging pad
    cuts = cuts + build_divider_groove(-3.60, -2.80)
    cuts = cuts + build_divider_groove( 2.80,  3.60)

    # 5. Staggered copper-tape feed chutes ending flush at Z = 6.60 mm
    cuts = cuts + build_one_way_feed_chute(-8.75, -3.55, y_near=-83.5, y_far=-89.0, direction=-1)
    cuts = cuts + build_one_way_feed_chute( 3.55,  8.75, y_near=-83.5, y_far=-89.0, direction=-1)
    cuts = cuts + build_one_way_feed_chute(-2.75,  2.75, y_near=-87.5, y_far=-93.0, direction=-1)
    cuts = cuts + build_one_way_feed_chute(-8.75, -3.55, y_near= 39.5, y_far= 44.5, direction=+1)
    cuts = cuts + build_one_way_feed_chute( 3.55,  8.75, y_near= 39.5, y_far= 44.5, direction=+1)
    cuts = cuts + build_one_way_feed_chute(-2.75,  2.75, y_near= 43.5, y_far= 48.5, direction=+1)

    # 6. Exact Waveshare ESP32-C6-LCD-1.47 bay + 4-sided Pyramid RGB Light-Well
    cuts = cuts + build_display_cutouts()

    # 7. Perimeter bottom rabbet & 4x M2 pilot holes
    cuts = cuts + box(-RABBET_X, RABBET_X, RABBET_Y0, RABBET_Y1, -0.5, RABBET_Z_TOP)
    for px, py in M2_POSTS:
        cuts = cuts + cyl_z(px, py, RABBET_Z_TOP - 0.1, 8.30, 1.75, 24)

    result = track - cuts
    real_shells = [s for s in result.decompose() if s.volume() > 0.1]
    assert result.status() == m3d.Error.NoError and len(real_shells) == 1, (
        f"Expected 1 solid shell, got {len(real_shells)} (status={result.status().name})"
    )
    result = real_shells[0]

    cover = build_bottom_cover()
    nfc_cap = build_nfc_cap()
    mockups = build_hardware_mockups()

    # === GEOMETRIC VERIFICATION SUITE ===
    bb = result.bounding_box()
    print(f"Charging Track v4: status={result.status().name}, shells=1, vol={result.volume():.1f} mm^3")
    print(f"  BBox: X=[{bb[0]:.2f}, {bb[3]:.2f}] Y=[{bb[1]:.2f}, {bb[4]:.2f}] Z=[{bb[2]:.2f}, {bb[5]:.2f}]")
    assert bb[5] <= BUMP_PEAK_Z + 0.02, f"Unexpected Z_max={bb[5]:.2f}"

    # Verify wheel groove floor intact beneath deck (Z = 8.15..9.05) across display bay
    disp_groove_l = box(-12.5, -10.55, 53.0, 93.0, 8.15, 9.05)
    disp_groove_r = box( 10.55,  12.5, 53.0, 93.0, 8.15, 9.05)
    assert abs((result ^ disp_groove_l).volume() - disp_groove_l.volume()) < 0.1, "Display bay breached L groove floor!"
    assert abs((result ^ disp_groove_r).volume() - disp_groove_r.volume()) < 0.1, "Display bay breached R groove floor!"
    print("  Solid groove floor above display bay (Z=8.15..9.05): PASS")

    # Verify unbroken 100 mm charging crest across Y in [-71, +27]
    for px in POGO_XS:
        for y in range(-71, 28, 4):
            cb = box(px - 0.8, px + 0.8, y - 0.5, y + 0.5, 13.0, 14.18)
            ov = result ^ cb
            assert abs(ov.volume() - cb.volume()) < 0.05, f"Crest void at X={px}, Y={y}"
    print("  Unbroken 100 mm bidirectional charging crest: PASS")

    # Verify solid roof above NFC pocket (Z=8.45..9.05)
    nfc_roof = box(-12.0, 12.0, PAD_CENTER_Y - 8.0, PAD_CENTER_Y + 8.0, 8.45, 9.05)
    assert abs((result ^ nfc_roof).volume() - nfc_roof.volume()) < 0.1, "NFC pocket roof breached!"
    print("  Solid roof above NFC pocket: PASS")

    # Verify strictly ONE side cable opening per side (Y inside [37, 51]), zero leftover v3 hole at Y=23..35
    for sx in (-19.5, 19.5):
        gaps = []
        in_gap = False
        g_start = None
        for y in range(-95, 96):
            cb = box(sx - 0.4, sx + 0.4, y - 0.4, y + 0.4, 3.6, 4.4)
            solid_here = (result ^ cb).volume() > 0.1
            if not solid_here and not in_gap:
                in_gap = True
                g_start = y
            elif solid_here and in_gap:
                in_gap = False
                gaps.append((g_start, y - 1))
        if in_gap:
            gaps.append((g_start, 95))
        print(f"  Side wall X={sx:+5.1f} openings at Z=4.0: {gaps}")
        assert len(gaps) == 1 and gaps[0][0] >= 37 and gaps[0][1] <= 51, f"Unexpected side openings on X={sx}: {gaps}"
    print("  Single clean cable opening per side (no v3 hole): PASS")

    # Verify zero collisions across track, bottom cover, NFC cap & all mockups
    assert (result ^ nfc_cap).volume() < 0.05, "Track collides with NFC cap!"
    assert (cover ^ nfc_cap).volume() < 0.05, "Cover collides with NFC cap!"
    for name, (m, _) in mockups.items():
        ov_t = (result ^ m).volume()
        ov_c = (cover ^ m).volume()
        ov_n = (nfc_cap ^ m).volume()
        print(f"  Mockup {name:22s}: track={ov_t:.4f}, cover={ov_c:.4f}, cap={ov_n:.4f} mm^3")
        assert ov_t < 0.05 and ov_c < 0.05 and ov_n < 0.05, f"Collision with {name}!"

    # Export STLs & 3MFs
    write_stl(OUT_STL, result, "Smart Railway BRIO Charging Track v4 + Pyramid RGB + NFC Cap (mm)")
    write_stl(OUT_COVER_STL, cover, "Smart Railway Charging Track v4 Bottom Cover (mm)")
    write_stl(OUT_NFC_CAP_STL, nfc_cap, "Smart Railway Charging Track v4 NFC Insulating Cap (mm)")

    asm_parts = [
        ("Charging_Track_v4", result, "wood"),
        ("Bottom_Cover", cover, "cover"),
        ("NFC_Insulating_Cap", nfc_cap, "cap"),
    ]
    for name, (m, col) in mockups.items():
        if name != "Wheel_Clearance_Gauge":
            asm_parts.append((name, m, col))
    write_3mf(OUT_ASM_3MF, asm_parts)

    plate_parts = [
        ("Charging_Track_v4",  lay_flat_on_z0(result,  -32.0,  0.0), "wood"),
        ("Bottom_Cover",       lay_flat_on_z0(cover,    24.0,  0.0), "cover"),
        ("NFC_Insulating_Cap", lay_flat_on_z0(nfc_cap,  64.0,  0.0), "cap"),
    ]
    write_3mf(OUT_PLATE_3MF, plate_parts)

    # Sync charging_track_ref.npz
    m_mesh = result.to_mesh()
    np.savez(
        REF_NPZ,
        verts=np.asarray(m_mesh.vert_properties, dtype=np.float32)[:, :3],
        tris=np.asarray(m_mesh.tri_verts, dtype=np.uint32),
    )

    print(f"Exported: {OUT_STL.name}, {OUT_COVER_STL.name}, {OUT_NFC_CAP_STL.name}, {OUT_ASM_3MF.name}, {OUT_PLATE_3MF.name}")


if __name__ == "__main__":
    main()
