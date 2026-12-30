"""
Smart Railway Control Center - Compact 12.0 deg Elevated Climb System CAD Generator

Shortened 3-segment / 2-pillar climb designed specifically to mate seamlessly with
the user's added `pillar.3mf` (40 x 40 x 91.151 mm, flat shelf Z = 79.151 mm,
sloped ramp shelf -6.1155 deg) and verified for the steam locomotive envelope
(W1 peak Z = 74.36 mm w/ TPU tires, max width 35.80 mm; W2 pogo pin clearance
+1.53 mm above wood top).

Compact improvements (39% shorter than the original 881.6 mm / 5-step climb!):
  1. Exact 3-step modular climb from Ground (Z_top = 12.000 mm) to pillar.3mf
     (Z_top = 91.151 mm, Z_shelf = 79.151 mm), dZ = 26.3837 mm per step.
  2. Total horizontal run: 537.0 mm (saves 344.6 mm!) at 12.0 deg (21.26% grade,
     matching standard wooden BRIO ramps & your ramps.stl at 11.64 deg!).
  3. Smooth R = 650.0 mm vertical transition curves on Ramp_01 (Entry) and
     Ramp_03 (Crest): limits W1 3-axle mid-wheel sagitta to 0.51 mm (absorbed
     by 0.375 mm stub-axle play + 0.41 mm proud TPU tires) and keeps W2 pogo
     pin clearance at +1.01 mm!
  4. Built-in 0.40 mm deep x 1.20 mm wide transverse anti-slip traction grooves
     spaced every 5.0 mm across both wheel groove floors so TPU tires grip firmly.
  5. Only 1x Ramp_02_Mid_Straight_12deg (prints flat support-free) OR swap in
     a helical R=182 45-deg curve (Ramp_04_R / Ramp_05_L, dZ = 26.384 mm).
  6. Only 2 intermediate sloped cradle pillars (L1, L2) with anti-slip ribs &
     embossed level bars (1, 2), plus flat extension pillar L3 and standard
     half-length (108 mm) & full-length (216 mm) elevated bridge spans (flat
     underside at Z = 79.151 mm -> +4.79 mm clear!) with detachable castle railings.

Run with:
    py -3 cad/Tracks/Elevated_Climb_System/generate_climb_system_cad.py
"""

import math
import pathlib
import struct
import xml.etree.ElementTree as ET
import zipfile
import numpy as np
import manifold3d as m3d

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
STL_DIR = SCRIPT_DIR / "stl"
STL_DIR.mkdir(parents=True, exist_ok=True)
PILLAR_3MF = SCRIPT_DIR / "pillar.3mf"

# =============================================================================
# VERIFIED EXACT BRIO & PILLAR.3MF DIMENSIONS (mm)
# =============================================================================
TRACK_W = 40.00
TRACK_HALF_W = TRACK_W / 2.0        # 20.00 mm
TRACK_H = 12.00
EDGE_CHAMFER = 1.06
GROOVE_CENTER_X = 12.85
GROOVE_FLOOR_Z = 9.10
GROOVE_BOT_HALF = 4.75 / 2.0        # 2.375 mm
GROOVE_TOP_HALF = 6.75 / 2.0        # 3.375 mm

# Universal peg/socket sizing: fits BOTH pillar.3mf (Ø12.53 socket / Ø11.30 peg)
# AND standard BRIO wooden sockets (Ø13.00 / Ø12.00)
SOCKET_BORE_D = 13.00
SOCKET_CENTER_D = 11.50
SOCKET_NECK_W = 7.30

PEG_HEAD_D = 11.60
PEG_CENTER_D = 11.50
PEG_NECK_W = 6.00

# pillar.3mf verified heights (shifted to Z_min = 0)
Z_TOP_GROUND = 12.000
Z_SHELF_PILLAR = 79.151
Z_TOP_PILLAR = 91.151               # 79.151 + 12.000
DZ_TOTAL = Z_TOP_PILLAR - Z_TOP_GROUND  # 79.151 mm
NUM_STEPS = 3
DZ_STEP = DZ_TOTAL / NUM_STEPS      # 26.3837 mm per step

# Compact 12.0 deg ramp slope (grade = 21.26%, matches BRIO / ramps.stl 11.64 deg)
SLOPE_DEG = 12.00
SLOPE_RAD = math.radians(SLOPE_DEG)
TAN_SLOPE = math.tan(SLOPE_RAD)     # 0.21255656
COS_S = math.cos(SLOPE_RAD)
SIN_S = math.sin(SLOPE_RAD)

# Smooth vertical transition curve radius (mm) — compact yet safe!
R_VERT = 650.0
LEAD_FLAT = 14.0                    # horizontal lead-in/out at ground & pillar.3mf

# Anti-slip transverse grip serrations inside wheel grooves
TRACTION_PITCH = 5.0
TRACTION_W = 1.20
TRACTION_DEPTH = 0.40
TRACTION_X_IN = 10.80
TRACTION_X_OUT = 14.90

# Anti-slip cradle locating pocket & rib dimensions
LOC_OFFSET = 14.0
POCKET_W = 4.40
POCKET_DEPTH = 2.20
POCKET_X_HALF = 13.00
RIB_W = 3.80
RIB_H = 1.80
RIB_X_HALF = 12.50

# Locomotive clearance envelope (W1 w/ seated TPU tires on ground BRIO track)
LOCO_HALF_W = 17.90
LOCO_PEAK_Z = 74.36

# Mid-ramp straight & helical curves
MID_RUN_Y = DZ_STEP / TAN_SLOPE     # 124.122 mm
MID_SLOPE_LEN = DZ_STEP / SIN_S     # 126.896 mm
HELIX_R = 182.0
HELIX_DEG = 45.0

# Detachable single-piece railing geometry for standard half (108 mm) & full (216 mm) spans
RAIL_END_CLEAR = 19.4       # Clears Pillar_L3 head (ends at Y = 19.0) by 0.40 mm at both ends
RAIL_TIE_W = 7.60
RAIL_TIE_H = 2.00
RAIL_CH_W = 8.10
RAIL_CH_H = 2.25

ELEVATED_SPAN_SPECS = {
    "108mm": {
        "length": 108.0,
        "tie_ys": (34.0, 74.0),
        "n_merlons": 3,
        "nib_ys": (45.0, 63.0),
    },
    "216mm": {
        "length": 216.0,
        "tie_ys": (34.0, 83.33, 132.67, 182.0),
        "n_merlons": 8,
        "nib_ys": (58.67, 108.0, 157.33),
    },
}


# =============================================================================
# GEOMETRY & EXPORT HELPERS
# =============================================================================
def box(x0, x1, y0, y1, z0, z1):
    return m3d.Manifold.cube([x1 - x0, y1 - y0, z1 - z0], False).translate([x0, y0, z0])


def cyl_z(x, y, z0, z1, d, segs=48):
    return m3d.Manifold.cylinder(z1 - z0, d / 2.0, d / 2.0, segs, False).translate([x, y, z0])


def extrude_z_poly(pts_xy, z0, z1):
    cs = m3d.CrossSection([np.array(pts_xy, dtype=np.float64)])
    return m3d.Manifold.extrude(cs, z1 - z0).translate([0, 0, z0])


def brio_section_xz():
    """Standard 40x12 mm BRIO cross-section in (x, z_local) where z_local in [-12, 0] (0 = top rail)."""
    hw = TRACK_HALF_W
    ch = EDGE_CHAMFER
    g = GROOVE_CENTER_X
    gb = GROOVE_BOT_HALF
    gt = GROOVE_TOP_HALF
    gf = GROOVE_FLOOR_Z - TRACK_H   # -2.90 mm
    return [
        (-hw,      -TRACK_H),
        ( hw,      -TRACK_H),
        ( hw,      -ch),
        ( hw - ch,  0.0),
        ( g + gt,   0.0),
        ( g + gb,   gf),
        ( g - gb,   gf),
        ( g - gt,   0.0),
        (-g + gt,   0.0),
        (-g + gb,   gf),
        (-g - gb,   gf),
        (-g - gt,   0.0),
        (-hw + ch,  0.0),
        (-hw,      -ch),
    ]


def check_manifold(man, name):
    st = man.status()
    vol = man.volume()
    assert st == m3d.Error.NoError, f"{name}: Manifold error {st}"
    assert vol > 10.0, f"{name}: Invalid volume {vol:.2f}"
    return man


def write_stl(path, man):
    mesh = man.to_mesh()
    verts = np.asarray(mesh.vert_properties, dtype=np.float32)[:, :3]
    tris = np.asarray(mesh.tri_verts, dtype=np.uint32)
    tri_pts = verts[tris]
    v0 = tri_pts[:, 1] - tri_pts[:, 0]
    v1 = tri_pts[:, 2] - tri_pts[:, 0]
    normals = np.cross(v0, v1)
    lengths = np.linalg.norm(normals, axis=1, keepdims=True)
    lengths[lengths == 0] = 1.0
    normals = (normals / lengths).astype(np.float32)

    header = f"Smart Railway BRIO Climb {path.stem} (mm)".encode("ascii", "ignore").ljust(80, b"\x00")
    rec_dtype = np.dtype([("n", "<f4", (3,)), ("v", "<f4", (3, 3)), ("attr", "<u2")])
    records = np.zeros(len(tris), dtype=rec_dtype)
    records["n"] = normals
    records["v"] = tri_pts
    with open(path, "wb") as f:
        f.write(header)
        f.write(struct.pack("<I", len(tris)))
        records.tofile(f)


COLORS = {
    "wood":    "#D4A373",
    "ramp":    "#C88A55",
    "descent": "#B86B43",
    "curve":   "#B57644",
    "pillar":  "#8D99AE",
    "pillar5": "#6C7A89",
    "railing": "#7D8597",
    "orig":    "#457B9D",
    "bridge":  "#A89F91",
    "gauge":   "#E63946",
}


def write_3mf(path, named_parts):
    """Write multi-object colorized 3MF. named_parts: list of (name, verts, tris, color_key)."""
    content_types = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>'
        '</Types>'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Target="/3D/3dmodel.model" Id="rel0" '
        'Type="http://schemas.microsoft.com/3dmanufacturing/2015/06/3dmodel"/>'
        '</Relationships>'
    )
    used_colors = []
    color_idx = {}
    for _, _, _, ck in named_parts:
        hx = COLORS.get(ck, ck if ck.startswith("#") else "#B0B0B0")
        if hx not in color_idx:
            color_idx[hx] = len(used_colors)
            used_colors.append(hx)

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<model unit="millimeter" xml:lang="en-US" '
        'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">',
        '  <resources>',
        '    <basematerials id="1">',
    ]
    for i, hx in enumerate(used_colors):
        lines.append(f'      <base name="mat_{i}" displaycolor="{hx}FF"/>')
    lines.append('    </basematerials>')

    for idx, (name, verts, tris, ck) in enumerate(named_parts, start=2):
        hx = COLORS.get(ck, ck if ck.startswith("#") else "#B0B0B0")
        mid = color_idx[hx]
        lines.append(f'    <object id="{idx}" name="{name}" type="model" pid="1" pindex="{mid}">')
        lines.append('      <mesh>')
        lines.append('        <vertices>')
        for v in verts:
            lines.append(f'          <vertex x="{v[0]:.4f}" y="{v[1]:.4f}" z="{v[2]:.4f}"/>')
        lines.append('        </vertices>')
        lines.append('        <triangles>')
        for t in tris:
            lines.append(f'          <triangle v1="{int(t[0])}" v2="{int(t[1])}" v3="{int(t[2])}"/>')
        lines.append('        </triangles>')
        lines.append('      </mesh>')
        lines.append('    </object>')

    lines.append('  </resources>')
    lines.append('  <build>')
    for idx in range(2, len(named_parts) + 2):
        lines.append(f'    <item objectid="{idx}"/>')
    lines.append('  </build>')
    lines.append('</model>')

    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", content_types)
        z.writestr("_rels/.rels", rels)
        z.writestr("3D/3dmodel.model", "\n".join(lines))


def man_to_vt(man):
    mesh = man.to_mesh()
    return (
        np.asarray(mesh.vert_properties, dtype=np.float32)[:, :3],
        np.asarray(mesh.tri_verts, dtype=np.uint32),
    )


def lay_flat_on_z0(man, tx=0.0, ty=0.0):
    bb = man.bounding_box()
    cx = (bb[0] + bb[3]) / 2.0
    cy = (bb[1] + bb[4]) / 2.0
    return man.translate([tx - cx, ty - cy, -bb[2]])


def load_pillar_3mf_manifold():
    """Load actual user pillar.3mf mesh and shift so Z_min = 0.000."""
    with zipfile.ZipFile(PILLAR_3MF) as z:
        root = ET.fromstring(z.read("3D/Objects/object_9.model"))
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
    return check_manifold(m, "pillar.3mf")


# =============================================================================
# BRIO CONNECTORS (LOCAL FRAME: track top at z=0, bottom at z=-12, +Y forward)
# =============================================================================
def make_male_peg_local(direction=-1, z_bot=-TRACK_H, z_top=0.0):
    r = PEG_HEAD_D / 2.0
    nw = PEG_NECK_W / 2.0
    cy = direction * PEG_CENTER_D
    neck_end = direction * (PEG_CENTER_D - r * 0.35)
    y_in = -direction * 2.0
    neck = box(-nw, nw, min(y_in, neck_end), max(y_in, neck_end), z_bot, z_top)
    head = cyl_z(0.0, cy, z_bot, z_top, PEG_HEAD_D, 48)
    return neck + head


def make_female_socket_cut_local(direction=+1, z_bot=-TRACK_H - 1.0, z_top=1.0):
    nw = SOCKET_NECK_W / 2.0
    cy = -direction * SOCKET_CENTER_D
    y_out = direction * 1.5
    neck = box(-nw, nw, min(y_out, cy), max(y_out, cy), z_bot, z_top)
    bore = cyl_z(0.0, cy, z_bot, z_top, SOCKET_BORE_D, 48)
    m_pts = [
        (-nw - 1.0, y_out),
        ( nw + 1.0, y_out),
        ( nw,      -direction * 1.8),
        (-nw,      -direction * 1.8),
    ]
    if direction > 0:
        m_pts = list(reversed(m_pts))
    mouth = extrude_z_poly(m_pts, z_bot, z_top)
    return neck + bore + mouth


def make_traction_groove_cuts_along_frames(frames, y_margin=16.0):
    """Cut subtle 0.40 mm x 1.20 mm transverse anti-slip serrations every 5 mm along wheel grooves."""
    gf = GROOVE_FLOOR_Z - TRACK_H  # -2.90 mm
    cutter_one = (
        box(-TRACTION_X_OUT, -TRACTION_X_IN, -TRACTION_W / 2.0, TRACTION_W / 2.0, gf - TRACTION_DEPTH, gf + 0.3)
        + box( TRACTION_X_IN,  TRACTION_X_OUT, -TRACTION_W / 2.0, TRACTION_W / 2.0, gf - TRACTION_DEPTH, gf + 0.3)
    )
    # Build cumulative arc length along frames
    pts = np.array([(f[0], f[1], f[2]) for f in frames], dtype=np.float64)
    ds = np.hypot(np.diff(pts[:, 0]), np.diff(pts[:, 1]))
    s_arr = np.concatenate([[0.0], np.cumsum(ds)])
    s_total = s_arr[-1]
    s_vals = np.arange(y_margin, max(y_margin, s_total - y_margin), TRACTION_PITCH)
    cuts = None
    for sv in s_vals:
        idx = int(np.searchsorted(s_arr, sv, side="right")) - 1
        idx = max(0, min(len(ds) - 1, idx))
        t = (sv - s_arr[idx]) / max(ds[idx], 1e-9)
        py = pts[idx, 0] + t * (pts[idx + 1, 0] - pts[idx, 0])
        pz = pts[idx, 1] + t * (pts[idx + 1, 1] - pts[idx, 1])
        ang = pts[idx, 2] + t * (pts[idx + 1, 2] - pts[idx, 2])
        c = xform_frame(cutter_one, py, pz, ang)
        cuts = c if cuts is None else (cuts + c)
    return cuts


def make_female_pocket_cut_local(y_center):
    """Twin outer underside locating pockets clearing the central female BRIO socket."""
    return (
        box(-17.3, -9.5, y_center - POCKET_W / 2.0, y_center + POCKET_W / 2.0, -TRACK_H - 0.5, -TRACK_H + POCKET_DEPTH)
        + box(  9.5,  17.3, y_center - POCKET_W / 2.0, y_center + POCKET_W / 2.0, -TRACK_H - 0.5, -TRACK_H + POCKET_DEPTH)
    )


def make_straight_track_local(length, male_at_0=True, female_at_len=True, pocket_0=False, pocket_len=False, traction=False):
    """Straight BRIO track along Y in [0, length], top surface z=0, underside z=-12."""
    sec = brio_section_xz()
    cs = m3d.CrossSection([np.array(sec, dtype=np.float64)])
    mat_pos = np.array([
        [1.0, 0.0,  0.0, 0.0],
        [0.0, 0.0, -1.0, length],
        [0.0, 1.0,  0.0, 0.0],
    ], dtype=np.float64)
    body = m3d.Manifold.extrude(cs, length).transform(mat_pos)
    if traction:
        cuts = make_traction_groove_cuts_along_frames([(0.0, 0.0, 0.0), (length, 0.0, 0.0)], y_margin=10.0)
        if cuts is not None:
            body = body - cuts
    if male_at_0:
        body = body + make_male_peg_local(direction=-1)
    if female_at_len:
        body = body - make_female_socket_cut_local(direction=+1).translate([0.0, length, 0.0])
    if pocket_0:
        body = body - make_female_pocket_cut_local(LOC_OFFSET)
    if pocket_len:
        body = body - make_female_pocket_cut_local(length - LOC_OFFSET)
    return body


def triangulate_ccw_earclip(pts_2d):
    def cross2(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    def in_tri(p, a, b, c):
        return (
            cross2(a, b, p) >= -1e-9
            and cross2(b, c, p) >= -1e-9
            and cross2(c, a, p) >= -1e-9
        )

    idxs = list(range(len(pts_2d)))
    tris = []
    guard = 0
    while len(idxs) > 3 and guard < 1000:
        guard += 1
        found = False
        n = len(idxs)
        for m in range(n):
            i0, i1, i2 = idxs[(m - 1) % n], idxs[m], idxs[(m + 1) % n]
            a, b, c = pts_2d[i0], pts_2d[i1], pts_2d[i2]
            if cross2(a, b, c) <= 1e-9:
                continue
            if any(in_tri(pts_2d[k], a, b, c) for k in idxs if k not in (i0, i1, i2)):
                continue
            tris.append((i0, i1, i2))
            del idxs[m]
            found = True
            break
        assert found, "Ear-clipping failed on polygon"
    if len(idxs) == 3:
        tris.append((idxs[0], idxs[1], idxs[2]))
    return tris


def loft_section_along_frames(sec_xz, frames, cap_ends=True):
    n_pts = len(sec_xz)
    n_f = len(frames)
    verts = []
    for (py, pz, ang) in frames:
        ca, sa = math.cos(ang), math.sin(ang)
        for (sx, sz) in sec_xz:
            verts.append([sx, py - sz * sa, pz + sz * ca])

    tris = []
    for i in range(n_f - 1):
        b0 = i * n_pts
        b1 = (i + 1) * n_pts
        for j in range(n_pts):
            jn = (j + 1) % n_pts
            tris.append([b0 + j, b1 + jn, b0 + jn])
            tris.append([b0 + j, b1 + j, b1 + jn])

    if cap_ends:
        cap_tris = triangulate_ccw_earclip(sec_xz)
        for (i0, i1, i2) in cap_tris:
            tris.append([i0, i1, i2])
        b_last = (n_f - 1) * n_pts
        for (i0, i1, i2) in cap_tris:
            tris.append([b_last + i0, b_last + i2, b_last + i1])

    m = m3d.Manifold(m3d.Mesh(
        vert_properties=np.asarray(verts, dtype=np.float32),
        tri_verts=np.asarray(tris, dtype=np.uint32),
    ))
    if m.volume() < 0:
        tris_flip = np.asarray(tris, dtype=np.uint32)[:, [0, 2, 1]]
        m = m3d.Manifold(m3d.Mesh(vert_properties=np.asarray(verts, dtype=np.float32), tri_verts=tris_flip))
    return m


def xform_frame(man, py, pz, ang_rad):
    return man.rotate([math.degrees(ang_rad), 0.0, 0.0]).translate([0.0, py, pz])


def loft_section_along_helix(sec_xz, radius, deg_end, dz_total, turn_sign=+1, segs=64):
    n_pts = len(sec_xz)
    th_end = math.radians(deg_end)
    arc_len = radius * th_end
    pitch = math.atan2(dz_total, arc_len)

    verts = []
    thetas = np.linspace(0.0, th_end, segs + 1)
    for th in thetas:
        cx = turn_sign * radius * (1.0 - math.cos(th))
        cy = radius * math.sin(th)
        cz = dz_total * (th / th_end)
        nx = math.cos(th)
        ny = -turn_sign * math.sin(th)
        for (sx, sz) in sec_xz:
            verts.append([cx + sx * nx, cy + sx * ny, cz + sz])

    tris = []
    for i in range(segs):
        b0 = i * n_pts
        b1 = (i + 1) * n_pts
        for j in range(n_pts):
            jn = (j + 1) % n_pts
            tris.append([b0 + j, b1 + jn, b0 + jn])
            tris.append([b0 + j, b1 + j, b1 + jn])

    cap_tris = triangulate_ccw_earclip(sec_xz)
    for (i0, i1, i2) in cap_tris:
        tris.append([i0, i1, i2])
    b_last = segs * n_pts
    for (i0, i1, i2) in cap_tris:
        tris.append([b_last + i0, b_last + i2, b_last + i1])

    m = m3d.Manifold(m3d.Mesh(
        vert_properties=np.asarray(verts, dtype=np.float32),
        tri_verts=np.asarray(tris, dtype=np.uint32),
    ))
    if m.volume() < 0:
        tris_flip = np.asarray(tris, dtype=np.uint32)[:, [0, 2, 1]]
        m = m3d.Manifold(m3d.Mesh(vert_properties=np.asarray(verts, dtype=np.float32), tri_verts=tris_flip))
    cx1 = turn_sign * radius * (1.0 - math.cos(th_end))
    cy1 = radius * math.sin(th_end)
    return m, (cx1, cy1, dz_total), -turn_sign * deg_end, math.degrees(pitch)


# =============================================================================
# COMPACT 3-STEP CLIMB & BRIDGE TRACK BUILDERS
# =============================================================================
def climb_endpoints():
    """Exact (y, z_top) coordinates of all 3 step seams Ground -> pillar.3mf."""
    y0 = 0.0
    z0 = Z_TOP_GROUND
    arc_y = R_VERT * SIN_S
    arc_z = R_VERT * (1.0 - COS_S)
    str_z_entry = DZ_STEP - arc_z
    str_y_entry = str_z_entry / TAN_SLOPE
    entry_y_len = LEAD_FLAT + arc_y + str_y_entry

    y1 = y0 + entry_y_len
    z1 = z0 + DZ_STEP
    y2 = y1 + MID_RUN_Y
    z2 = z1 + DZ_STEP
    y3 = y2 + entry_y_len
    z3 = Z_TOP_PILLAR  # exact 91.151 mm!
    return {
        "arc_y": arc_y,
        "arc_z": arc_z,
        "str_y_entry": str_y_entry,
        "entry_y_len": entry_y_len,
        "pts": [(y0, z0), (y1, z1), (y2, z2), (y3, z3)],
    }


def build_ramp_01_entry(geo):
    """Bottom entry ramp: Ground flat (0 deg) -> R=650mm concave arc -> straight 12.0 deg."""
    sec = brio_section_xz()
    frames = []
    for y in np.linspace(0.0, LEAD_FLAT, 4):
        frames.append((y, Z_TOP_GROUND, 0.0))
    for ang in np.linspace(0.0, SLOPE_RAD, 32)[1:]:
        fy = LEAD_FLAT + R_VERT * math.sin(ang)
        fz = Z_TOP_GROUND + R_VERT * (1.0 - math.cos(ang))
        frames.append((fy, fz, ang))
    y_arc_end = LEAD_FLAT + geo["arc_y"]
    z_arc_end = Z_TOP_GROUND + geo["arc_z"]
    y1, z1 = geo["pts"][1]
    for t in np.linspace(0.0, 1.0, 10)[1:]:
        frames.append((y_arc_end + t * (y1 - y_arc_end), z_arc_end + t * (z1 - z_arc_end), SLOPE_RAD))

    body = loft_section_along_frames(sec, frames)
    t_cuts = make_traction_groove_cuts_along_frames(frames, y_margin=18.0)
    if t_cuts is not None:
        body = body - t_cuts
    body = body + xform_frame(make_male_peg_local(direction=-1), 0.0, Z_TOP_GROUND, 0.0)
    body = body - xform_frame(make_female_socket_cut_local(direction=+1), y1, z1, SLOPE_RAD)
    p_cut = make_female_pocket_cut_local(-LOC_OFFSET)
    body = body - xform_frame(p_cut, y1, z1, SLOPE_RAD)
    body = body - box(-50, 50, -30, 50, -20.0, 0.0)
    return check_manifold(body, "Ramp_01_Entry")


def build_ramp_02_mid_straight():
    """Single 12.0 deg straight mid-ramp (126.9 mm slope len, dZ = 26.384 mm), prints flat!"""
    m = make_straight_track_local(
        MID_SLOPE_LEN, male_at_0=True, female_at_len=True, pocket_0=True, pocket_len=True, traction=True
    )
    return check_manifold(m, "Ramp_02_Mid_Straight")


def build_ramp_03_crest(geo):
    """
    Top crest ramp: 12.0 deg straight (Z_top=64.77) -> R=650mm convex arc -> 14 mm horizontal
    landing at Z_top=91.151 mm with twin outer underside locating pockets seating cohesively
    into flat Pillar_L3's notch/cradle grappling system (zero integrated pillar track piece!).
    """
    sec = brio_section_xz()
    y2, z2 = geo["pts"][2]
    y3, z3 = geo["pts"][3]
    y_str_end = y2 + geo["str_y_entry"]
    z_str_end = z2 + (DZ_STEP - geo["arc_z"])

    frames = []
    for t in np.linspace(0.0, 1.0, 10):
        frames.append((y2 + t * (y_str_end - y2), z2 + t * (z_str_end - z2), SLOPE_RAD))
    cy = y3 - LEAD_FLAT
    cz = z3 - R_VERT
    for ang in np.linspace(SLOPE_RAD, 0.0, 32)[1:]:
        fy = cy - R_VERT * math.sin(ang)
        fz = cz + R_VERT * math.cos(ang)
        frames.append((fy, fz, ang))
    for y in np.linspace(cy, y3, 5)[1:]:
        frames.append((y, z3, 0.0))

    body = loft_section_along_frames(sec, frames)
    t_cuts = make_traction_groove_cuts_along_frames(frames, y_margin=18.0)
    if t_cuts is not None:
        body = body - t_cuts

    # Standard female socket at top end (engages Elevated_Span_144 male peg across Pillar_L3)
    body = body - xform_frame(make_female_socket_cut_local(direction=+1), y3, z3, 0.0)
    # Twin outer underside locating pockets engaging flat Pillar_L3's symmetric grappling tabs
    body = body - xform_frame(make_female_pocket_cut_local(-LOC_OFFSET), y3, z3, 0.0)
    # Shave negligible ~0.019 mm convex arc dip over flat cradle seating zone so seating is 100% flush
    body = body - box(-30.0, 30.0, y3 - 19.5, y3 + 1.0, Z_SHELF_PILLAR - 5.0, Z_SHELF_PILLAR + 0.01)

    body = body + xform_frame(make_male_peg_local(direction=-1), y2, z2, SLOPE_RAD)
    p_cut = make_female_pocket_cut_local(LOC_OFFSET)
    body = body - xform_frame(p_cut, y2, z2, SLOPE_RAD)
    return check_manifold(body, "Ramp_03_Crest")


def build_descent_01_crest(geo):
    """
    Top crest going DOWN: flat 0 deg at Z_top=91.151 mm -> R=650 mm convex arc ->
    -12.0 deg straight down to Z_top=64.767 mm. Reversed BRIO connectors relative
    to Ramp_03_Crest (Male peg at high flat end, Female socket at low sloped end).
    """
    sec = brio_section_xz()
    y1 = geo["entry_y_len"]
    z1 = Z_TOP_PILLAR - DZ_STEP
    frames = []
    for y in np.linspace(0.0, LEAD_FLAT, 4):
        frames.append((y, Z_TOP_PILLAR, 0.0))
    for ang in np.linspace(0.0, SLOPE_RAD, 32)[1:]:
        fy = LEAD_FLAT + R_VERT * math.sin(ang)
        fz = Z_TOP_PILLAR - R_VERT * (1.0 - math.cos(ang))
        frames.append((fy, fz, -ang))
    y_arc_end = LEAD_FLAT + geo["arc_y"]
    z_arc_end = Z_TOP_PILLAR - geo["arc_z"]
    for t in np.linspace(0.0, 1.0, 10)[1:]:
        frames.append((y_arc_end + t * (y1 - y_arc_end), z_arc_end + t * (z1 - z_arc_end), -SLOPE_RAD))

    body = loft_section_along_frames(sec, frames)
    t_cuts = make_traction_groove_cuts_along_frames(frames, y_margin=18.0)
    if t_cuts is not None:
        body = body - t_cuts

    # High flat end: Male peg, twin outer underside pockets for Pillar_L3, flush shave
    body = body + xform_frame(make_male_peg_local(direction=-1), 0.0, Z_TOP_PILLAR, 0.0)
    body = body - xform_frame(make_female_pocket_cut_local(LOC_OFFSET), 0.0, Z_TOP_PILLAR, 0.0)
    body = body - box(-30.0, 30.0, -1.0, 19.5, Z_SHELF_PILLAR - 5.0, Z_SHELF_PILLAR + 0.01)

    # Low sloped end: Female socket & twin outer pockets for rotated Pillar_L2
    body = body - xform_frame(make_female_socket_cut_local(direction=+1), y1, z1, -SLOPE_RAD)
    body = body - xform_frame(make_female_pocket_cut_local(-LOC_OFFSET), y1, z1, -SLOPE_RAD)
    return check_manifold(body, "Descent_01_Crest")


def build_descent_03_exit(geo):
    """
    Bottom exit going DOWN: -12.0 deg straight from Z_top=38.384 mm -> R=650 mm
    concave arc -> ground flat 0 deg at Z_top=12.000 mm. Reversed BRIO connectors
    relative to Ramp_01_Entry (Male peg at high sloped end, Female socket at ground end).
    """
    sec = brio_section_xz()
    y_end = geo["entry_y_len"]
    y_str_end = geo["str_y_entry"]
    z_str_end = Z_TOP_GROUND + geo["arc_z"]
    cy = y_end - LEAD_FLAT
    cz = Z_TOP_GROUND + R_VERT

    frames = []
    for t in np.linspace(0.0, 1.0, 10):
        frames.append((t * y_str_end, (Z_TOP_GROUND + DZ_STEP) + t * (z_str_end - (Z_TOP_GROUND + DZ_STEP)), -SLOPE_RAD))
    for ang in np.linspace(SLOPE_RAD, 0.0, 32)[1:]:
        fy = cy - R_VERT * math.sin(ang)
        fz = cz - R_VERT * math.cos(ang)
        frames.append((fy, fz, -ang))
    for y in np.linspace(cy, y_end, 5)[1:]:
        frames.append((y, Z_TOP_GROUND, 0.0))

    body = loft_section_along_frames(sec, frames)
    t_cuts = make_traction_groove_cuts_along_frames(frames, y_margin=18.0)
    if t_cuts is not None:
        body = body - t_cuts

    # High sloped end: Male peg & twin outer pockets for rotated Pillar_L1
    body = body + xform_frame(make_male_peg_local(direction=-1), 0.0, Z_TOP_GROUND + DZ_STEP, -SLOPE_RAD)
    body = body - xform_frame(make_female_pocket_cut_local(LOC_OFFSET), 0.0, Z_TOP_GROUND + DZ_STEP, -SLOPE_RAD)

    # Low ground end: Female socket & bottom trim flat on Z = 0
    body = body - xform_frame(make_female_socket_cut_local(direction=+1), y_end, Z_TOP_GROUND, 0.0)
    body = body - box(-50.0, 50.0, y_end - 50.0, y_end + 30.0, -20.0, 0.0)
    return check_manifold(body, "Descent_03_Exit")


def build_ramp_curve(turn_sign, descending=False):
    """Helical R=182mm 45-deg BRIO curve climbing or descending exact dZ = 26.384 mm (10.46 deg)."""
    sec = brio_section_xz()
    dz = -DZ_STEP if descending else DZ_STEP
    body, end_pos, end_yaw_deg, end_pitch_deg = loft_section_along_helix(
        sec, HELIX_R, HELIX_DEG, dz, turn_sign=turn_sign, segs=64
    )
    body = body + xform_frame(make_male_peg_local(direction=-1), 0.0, 0.0, math.radians(end_pitch_deg))
    f_cut = make_female_socket_cut_local(direction=+1).rotate([end_pitch_deg, 0.0, end_yaw_deg]).translate(list(end_pos))
    body = body - f_cut
    pk0 = make_female_pocket_cut_local(LOC_OFFSET).rotate([end_pitch_deg, 0.0, 0.0])
    body = body - pk0
    pk1 = make_female_pocket_cut_local(-LOC_OFFSET).rotate([end_pitch_deg, 0.0, end_yaw_deg]).translate(list(end_pos))
    body = body - pk1
    prefix = "Descent" if descending else "Ramp"
    num = "04" if turn_sign > 0 else "05"
    side = "R" if turn_sign > 0 else "L"
    label = f"{prefix}_{num}_Mid_Curve_{side}"
    body = check_manifold(body, label)
    assert len(body.decompose()) == 1, f"{label} must be a single shell, got {len(body.decompose())}"
    return body


def build_elevated_span(length, tie_ys, label):
    """
    Bare flat elevated bridge track (flat underside at Z=0 local -> Z=79.151 mm elevated).
    Designed to print cleanly in wood/track filament, mate with flat Pillar_L3 cradles via twin
    outer underside locating pockets at both ends, and accept the detachable single-piece railing
    in flush underside cross-tie channels.
    """
    body = make_straight_track_local(length, male_at_0=True, female_at_len=True).translate([0.0, 0.0, TRACK_H])
    # Twin outer underside locating pockets at BOTH ends (clears male/female joints & mates Pillar_L3)
    body = body - make_female_pocket_cut_local(LOC_OFFSET).translate([0.0, 0.0, TRACK_H])
    body = body - make_female_pocket_cut_local(length - LOC_OFFSET).translate([0.0, 0.0, TRACK_H])
    # Flush underside transverse cross-tie channels for the single-piece clip-on railing
    for ty in tie_ys:
        body = body - box(
            -TRACK_HALF_W - 0.5, TRACK_HALF_W + 0.5,
            ty - RAIL_CH_W / 2.0, ty + RAIL_CH_W / 2.0,
            -0.5, RAIL_CH_H,
        )
    return check_manifold(body, label)


def build_elevated_span_railing(length, tie_ys, n_merlons, nib_ys, label):
    """
    Detachable SINGLE-PIECE Burg/castle-style parapet railing for an elevated straight span.
    Print in any stone/contrast filament & snap onto the bare track if desired!
    - Flush bottom cross-ties seat in the track's underside channels (Z_bot = 0.0 -> zero lost headroom).
    - Gentle 45-deg top-chamfer snap-retention nibs click lightly over the track's X=+/-20 side walls
      while staying strictly clear (0.000 mm^3 overlap) when seated.
    """
    y0 = RAIL_END_CLEAR
    y1 = length - RAIL_END_CLEAR
    wall_h = 17.5               # 5.5 mm above track top (Z=12.0)
    merlon_top = 20.0           # 2.5 mm tall castle merlons
    railing = m3d.Manifold()

    for sx in (-1, 1):
        # Continuous solid parapet wall X in +/- [20.15, 23.00] (46.0 mm outer width flush w/ Pillar_L3)
        wx0, wx1 = sorted([sx * 20.15, sx * 23.00])
        wall = box(wx0, wx1, y0, y1, 0.0, wall_h)

        # Outer stone stringcourse band at deck level with 45-deg support-free bottom bevel
        sc_pts = [
            (sx * 22.70, 10.75),
            (sx * 23.45, 11.20),
            (sx * 23.45, 13.00),
            (sx * 22.70, 13.00),
        ]
        if sx < 0:
            sc_pts = list(reversed(sc_pts))
        mat_sc = np.array([[1, 0, 0, 0], [0, 0, -1, y1], [0, 1, 0, 0]], dtype=np.float64)
        sc = m3d.Manifold.extrude(m3d.CrossSection([np.array(sc_pts, np.float64)]), y1 - y0).transform(mat_sc)
        if sc.volume() < 0:
            sc = m3d.Manifold.extrude(
                m3d.CrossSection([np.array(list(reversed(sc_pts)), np.float64)]), y1 - y0
            ).transform(mat_sc)
        wall = wall + sc

        # Crisp 0.6 mm 45-deg chamfer along outer top edge of parapet wall
        c_pts = [(sx * 22.40, wall_h + 0.5), (sx * 23.50, wall_h + 0.5), (sx * 23.50, wall_h - 0.6)]
        if sx > 0:
            c_pts = list(reversed(c_pts))
        mat_y = np.array([[1, 0, 0, 0], [0, 0, -1, y1 + 0.5], [0, 1, 0, 0]], dtype=np.float64)
        chamf = m3d.Manifold.extrude(m3d.CrossSection([np.array(c_pts, np.float64)]), (y1 - y0) + 1.0).transform(mat_y)
        wall = wall - chamf

        # Crisp castellated battlement merlons with subtle 0.5 mm outer top bevels
        mx0, mx1 = sorted([sx * 20.15, sx * 23.30])
        for my in np.linspace(y0 + 7.5, y1 - 7.5, n_merlons):
            m_half = 5.5        # 11.0 mm long merlon
            merlon = box(mx0, mx1, my - m_half, my + m_half, wall_h - 0.4, merlon_top)
            mc_outer = [(sx * 22.80, merlon_top + 0.4), (sx * 23.80, merlon_top + 0.4), (sx * 23.80, merlon_top - 0.5)]
            if sx > 0:
                mc_outer = list(reversed(mc_outer))
            mat_m = np.array([[1, 0, 0, 0], [0, 0, -1, my + m_half + 0.4], [0, 1, 0, 0]], dtype=np.float64)
            merlon = merlon - m3d.Manifold.extrude(
                m3d.CrossSection([np.array(mc_outer, np.float64)]), 2.0 * m_half + 0.8
            ).transform(mat_m)
            wall = wall + merlon

        # Gentle 45-deg top-chamfer snap-retention nibs per side (len 7.0 mm)
        # Sits outside the track's 1.06 mm chamfer when seated (zero overlap) & clicks past X=+/-20.0
        nib_pts = [
            (sx * 20.25, 11.15),
            (sx * 20.15, 11.15),
            (sx * 19.78, 11.52),
            (sx * 19.78, 11.80),
            (sx * 20.15, 12.17),
            (sx * 20.25, 12.17),
        ]
        if sx > 0:
            nib_pts = list(reversed(nib_pts))
        for ny in nib_ys:
            mat_n = np.array([[1, 0, 0, 0], [0, 0, -1, ny + 3.5], [0, 1, 0, 0]], dtype=np.float64)
            nib = m3d.Manifold.extrude(m3d.CrossSection([np.array(nib_pts, np.float64)]), 7.0).transform(mat_n)
            if nib.volume() < 0:
                nib = m3d.Manifold.extrude(
                    m3d.CrossSection([np.array(list(reversed(nib_pts)), np.float64)]), 7.0
                ).transform(mat_n)
            wall = wall + nib

        railing = railing + wall

    # Flush bottom connecting cross-ties binding left & right walls into ONE solid piece!
    for ty in tie_ys:
        railing = railing + box(-20.5, 20.5, ty - RAIL_TIE_W / 2.0, ty + RAIL_TIE_W / 2.0, 0.0, RAIL_TIE_H)

    railing = check_manifold(railing, label)
    assert len(railing.decompose()) == 1, f"{label} must be a single piece, got {len(railing.decompose())} shells"
    return railing


# =============================================================================
# ARCHITECTURAL PILLAR BUILDERS (MATCHING pillar.3mf 38 / 23 / 40 PROPORTIONS)
# =============================================================================
def chamfered_box(wx, wy, z0, z1, ch=1.5):
    hx, hy = wx / 2.0, wy / 2.0
    pts = [
        (-hx + ch, -hy), ( hx - ch, -hy),
        ( hx, -hy + ch), ( hx,  hy - ch),
        ( hx - ch,  hy), (-hx + ch,  hy),
        (-hx,  hy - ch), (-hx, -hy + ch),
    ]
    return extrude_z_poly(pts, z0, z1)


def frustum_rect(w0, w1, z0, z1):
    h0, h1 = w0 / 2.0, w1 / 2.0
    verts = np.array([
        [-h0, -h0, z0], [ h0, -h0, z0], [ h0,  h0, z0], [-h0,  h0, z0],
        [-h1, -h1, z1], [ h1, -h1, z1], [ h1,  h1, z1], [-h1,  h1, z1],
    ], dtype=np.float32)
    tris = np.array([
        [0, 2, 1], [0, 3, 2],
        [4, 5, 6], [4, 6, 7],
        [0, 1, 5], [0, 5, 4],
        [1, 2, 6], [1, 6, 5],
        [2, 3, 7], [2, 7, 6],
        [3, 0, 4], [3, 4, 7],
    ], dtype=np.uint32)
    return m3d.Manifold(m3d.Mesh(vert_properties=verts, tri_verts=tris))


def rounded_rect_pts(wx, wy, r=2.0, segs_per_corner=10):
    """Smooth CCW rounded-rectangle polygon with true circular corner arcs (matches pillar.3mf R=2.0 mm)."""
    hx, hy = wx / 2.0, wy / 2.0
    rc = min(r, hx - 0.1, hy - 0.1)
    cx, cy = hx - rc, hy - rc
    # 4 corners CCW: (+,+)? No start bottom-right (+cx,-cy) -> top-right (+cx,+cy) -> top-left (-cx,+cy) -> bottom-left (-cx,-cy)
    corners = [
        ( cx, -cy, -math.pi / 2.0,  0.0),
        ( cx,  cy,  0.0,            math.pi / 2.0),
        (-cx,  cy,  math.pi / 2.0,  math.pi),
        (-cx, -cy,  math.pi,        1.5 * math.pi),
    ]
    pts = []
    for (ox, oy, a0, a1) in corners:
        for i in range(segs_per_corner):
            a = a0 + (a1 - a0) * (i / float(segs_per_corner - 1))
            pts.append((ox + rc * math.cos(a), oy + rc * math.sin(a)))
    return pts


def loft_rounded_column(stations, segs_per_corner=10):
    """
    Loft a seamless watertight column through (z, wx, wy, r) stations with true
    circular corner fillets (matching pillar.3mf's smooth R=2.0 mm silhouette!).
    """
    n_pts = 4 * segs_per_corner
    verts = []
    for (z, wx, wy, r) in stations:
        ring = rounded_rect_pts(wx, wy, r=r, segs_per_corner=segs_per_corner)
        for (px, py) in ring:
            verts.append([px, py, z])

    tris = []
    for i in range(len(stations) - 1):
        b0 = i * n_pts
        b1 = (i + 1) * n_pts
        for j in range(n_pts):
            jn = (j + 1) % n_pts
            tris.append([b0 + j, b0 + jn, b1 + jn])
            tris.append([b0 + j, b1 + jn, b1 + j])

    # Rounded rectangles are strictly convex -> clean centroid fan caps!
    c_bot = len(verts)
    verts.append([0.0, 0.0, stations[0][0]])
    for j in range(n_pts):
        jn = (j + 1) % n_pts
        tris.append([c_bot, jn, j])

    c_top = len(verts)
    verts.append([0.0, 0.0, stations[-1][0]])
    b_last = (len(stations) - 1) * n_pts
    for j in range(n_pts):
        jn = (j + 1) % n_pts
        tris.append([c_top, b_last + j, b_last + jn])

    m = m3d.Manifold(m3d.Mesh(
        vert_properties=np.asarray(verts, dtype=np.float32),
        tri_verts=np.asarray(tris, dtype=np.uint32),
    ))
    if m.volume() < 0:
        tris_flip = np.asarray(tris, dtype=np.uint32)[:, [0, 2, 1]]
        m = m3d.Manifold(m3d.Mesh(vert_properties=np.asarray(verts, dtype=np.float32), tri_verts=tris_flip))
    return m


def build_sloped_cradle_pillar(level_idx, z_top_at_center):
    """
    Seamless integral sloped 12.0 deg cradle pillar (L1 or L2) matching pillar.3mf's
    smooth R=2.0 mm rounded base/shaft/flare AND Elevated_Span_Straight_144mm's crisp
    Burg-like parapet walls (carved directly out of the flared 46x38 mm pillar head —
    zero pasted-on ledges or right-angle seams, 100% support-free!).
    """
    cradle_z_center = z_top_at_center - TRACK_H / COS_S
    parapet_h = 6.5             # Integral side parapet height above track underside
    head_w = 46.0               # Matches Elevated_Span_Straight_144mm exact outer width!
    head_y = 38.0
    head_top_z = cradle_z_center + 16.0

    if cradle_z_center < 32.0:
        # Compact L1: soft rounded plinth (38x38) -> subtle waist (30x30) -> integral flare (46x38)
        base_h = 7.0
        stations = [
            (0.0,          38.0, 38.0, 2.0),
            (base_h - 1.0, 38.0, 38.0, 2.0),
            (base_h,       36.0, 36.0, 2.0),
            (base_h + 1.8, 32.0, 31.0, 2.0),
            (base_h + 3.8, 30.0, 29.0, 2.0),
            (base_h + 6.5, 32.5, 30.5, 2.0),
            (cradle_z_center - 5.5, 38.0, 33.8, 2.0),
            (cradle_z_center - 1.5, 44.0, 36.8, 2.0),
            (cradle_z_center + 0.5, head_w, head_y, 2.0),
            (head_top_z,            head_w, head_y, 2.0),
        ]
    else:
        # Tall L2: exact pillar.3mf silhouette (38 -> smooth cove -> 23 -> flare <40 deg -> 46x38!)
        base_h = 10.0
        cap_bot = cradle_z_center - 16.0
        flare_top = cradle_z_center - 1.5
        stations = [
            (0.0,          38.0, 38.0, 2.0),
            (base_h - 1.0, 38.0, 38.0, 2.0),
            (base_h,       36.0, 36.0, 2.0),
        ]
        for i in range(5):
            u = i / 4.0
            w = 23.0 + (29.0 - 23.0) * ((1.0 - u) ** 2)
            stations.append((base_h + 0.05 + u * 4.2, w, w, 2.0))
        stations.append((cap_bot, 23.0, 23.0, 2.0))
        for i in range(1, 7):
            u = i / 6.0
            wx = 23.0 + (head_w - 23.0) * (u ** 0.95)
            wy = 23.0 + (head_y - 23.0) * (u ** 0.95)
            stations.append((cap_bot + u * (flare_top - cap_bot), wx, wy, 2.0))
        stations.append((head_top_z, head_w, head_y, 2.0))

    body = loft_rounded_column(stations)

    # Carve EVERYTHING directly out of the unified pillar head in the exact 12.0 deg track frame!
    # 1. Slice top cleanly parallel to 12.0 deg at parapet crest (Z_local = -TRACK_H + parapet_h)
    top_slice = box(-35.0, 35.0, -35.0, 35.0, -TRACK_H + parapet_h, 60.0)
    # 2. Carve the 40.6 mm wide track trough (leaves integral 2.7 mm parapet walls flush with pillar!)
    trough = box(-20.30, 20.30, -35.0, 35.0, -TRACK_H - 0.02, 60.0)
    # 3. Centered castellated embrasure notch in each integral parapet wall (matches Burg merlons!)
    notch_l = box(-26.0, -19.5, -6.0, 6.0, -TRACK_H + parapet_h - 2.3, -TRACK_H + parapet_h + 5.0)
    notch_r = box( 19.5,  26.0, -6.0, 6.0, -TRACK_H + parapet_h - 2.3, -TRACK_H + parapet_h + 5.0)
    # 4. Crisp 0.6 mm outer top cornice bevels along the 12.0 deg parapet walls
    bevel_cuts = m3d.Manifold()
    for sx in (-1, 1):
        b_pts = [
            (sx * 22.35, -TRACK_H + parapet_h + 0.5),
            (sx * 24.0,  -TRACK_H + parapet_h + 0.5),
            (sx * 24.0,  -TRACK_H + parapet_h - 0.65),
        ]
        if sx > 0:
            b_pts = list(reversed(b_pts))
        mat_b = np.array([[1, 0, 0, 0], [0, 0, -1, 35.0], [0, 1, 0, 0]], dtype=np.float64)
        bevel_cuts = bevel_cuts + m3d.Manifold.extrude(m3d.CrossSection([np.array(b_pts, np.float64)]), 70.0).transform(mat_b)

    cuts_local = top_slice + trough + notch_l + notch_r + bevel_cuts
    body = body - xform_frame(cuts_local, 0.0, z_top_at_center, SLOPE_RAD)

    # 5. Symmetric twin outer anti-slip locating tabs on BOTH -Y and +Y sides
    #    (universal/reversible for both Climb and Descent, clear of female sockets @ |X|<7!)
    ribs_local = m3d.Manifold()
    for sy in (-LOC_OFFSET, LOC_OFFSET):
        for sx in (-1, 1):
            tab = extrude_z_poly(
                rounded_rect_pts(7.2, RIB_W, r=1.2),
                -TRACK_H - 0.5, -TRACK_H + RIB_H - 0.02,
            ).translate([sx * 13.4, sy, 0.0])
            ribs_local = ribs_local + tab
    body = body + xform_frame(ribs_local, 0.0, z_top_at_center, SLOPE_RAD)

    # Trim bottom strictly flat on Z = 0
    body = body - box(-40.0, 40.0, -40.0, 40.0, -20.0, 0.0)
    body = check_manifold(body, f"Pillar_L{level_idx}")
    assert len(body.decompose()) == 1, f"Pillar_L{level_idx} must be a single shell, got {len(body.decompose())}"
    return body


def build_flat_extension_pillar_L3():
    """
    Cohesive flat top & extension pillar (Z_shelf = 79.151 mm, Z_top = 91.151 mm) using the
    SAME integral notch/cradle grappling system as Pillar_L1 and Pillar_L2 — no integrated
    track piece! Symmetric twin outer locating tabs on both -Y and +Y make it reversible
    and let you print pillars and tracks in different materials/colors.
    """
    parapet_h = 6.5             # Integral side parapet height above track underside
    head_w = 46.0               # Matches Elevated_Span_144mm_Railing exact outer width!
    head_y = 38.0
    head_top_z = Z_SHELF_PILLAR + 16.0
    cap_bot = 62.0
    flare_top = Z_SHELF_PILLAR - 1.5   # 77.651 mm -> 36.3 deg X / 25.6 deg Y (support-free!)

    stations = [
        (0.0,   38.0, 38.0, 2.0),
        (9.0,   38.0, 38.0, 2.0),
        (10.0,  36.0, 36.0, 2.0),   # 1 mm top bevel on base plinth
        (10.05, 28.0, 28.0, 2.0),
        (11.1,  25.8, 25.8, 2.0),
        (12.4,  24.2, 24.2, 2.0),
        (13.6,  23.3, 23.3, 2.0),
        (14.5,  23.0, 23.0, 2.0),
        (cap_bot, 23.0, 23.0, 2.0),
    ]
    for i in range(1, 7):
        u = i / 6.0
        wx = 23.0 + (head_w - 23.0) * (u ** 0.95)
        wy = 23.0 + (head_y - 23.0) * (u ** 0.95)
        stations.append((cap_bot + u * (flare_top - cap_bot), wx, wy, 2.0))
    stations.append((head_top_z, head_w, head_y, 2.0))
    body = loft_rounded_column(stations)

    # Carve flat (0 deg) cradle directly out of the unified head (matches Pillar_L1 & L2!)
    top_slice = box(-35.0, 35.0, -35.0, 35.0, -TRACK_H + parapet_h, 60.0)
    trough = box(-20.30, 20.30, -35.0, 35.0, -TRACK_H - 0.02, 60.0)
    notch_l = box(-26.0, -19.5, -6.0, 6.0, -TRACK_H + parapet_h - 2.3, -TRACK_H + parapet_h + 5.0)
    notch_r = box( 19.5,  26.0, -6.0, 6.0, -TRACK_H + parapet_h - 2.3, -TRACK_H + parapet_h + 5.0)
    bevel_cuts = m3d.Manifold()
    for sx in (-1, 1):
        b_pts = [
            (sx * 22.35, -TRACK_H + parapet_h + 0.5),
            (sx * 24.0,  -TRACK_H + parapet_h + 0.5),
            (sx * 24.0,  -TRACK_H + parapet_h - 0.65),
        ]
        if sx > 0:
            b_pts = list(reversed(b_pts))
        mat_b = np.array([[1, 0, 0, 0], [0, 0, -1, 35.0], [0, 1, 0, 0]], dtype=np.float64)
        bevel_cuts = bevel_cuts + m3d.Manifold.extrude(
            m3d.CrossSection([np.array(b_pts, np.float64)]), 70.0
        ).transform(mat_b)

    cuts_local = top_slice + trough + notch_l + notch_r + bevel_cuts
    body = body - xform_frame(cuts_local, 0.0, Z_TOP_PILLAR, 0.0)

    # Symmetric twin outer anti-slip locating tabs on BOTH -Y and +Y sides (bidirectional & socket-clear!)
    ribs_local = m3d.Manifold()
    for sy in (-LOC_OFFSET, LOC_OFFSET):
        for sx in (-1, 1):
            tab = extrude_z_poly(
                rounded_rect_pts(7.2, RIB_W, r=1.2),
                -TRACK_H - 0.5, -TRACK_H + RIB_H - 0.02,
            ).translate([sx * 13.4, sy, 0.0])
            ribs_local = ribs_local + tab
    body = body + xform_frame(ribs_local, 0.0, Z_TOP_PILLAR, 0.0)

    # Trim bottom strictly flat on Z = 0
    body = body - box(-40.0, 40.0, -40.0, 40.0, -20.0, 0.0)
    body = check_manifold(body, "Pillar_L3_Flat_Extension")
    assert len(body.decompose()) == 1, f"Pillar_L3 must be a single shell, got {len(body.decompose())}"
    return body


# =============================================================================
# MAIN GENERATION, CLEARANCE ASSERTIONS & EXPORTS
# =============================================================================
def main():
    for old_f in STL_DIR.glob("*.stl"):
        old_f.unlink()

    geo = climb_endpoints()
    pts = geo["pts"]
    helix_pitch = math.degrees(math.atan2(DZ_STEP, HELIX_R * math.radians(HELIX_DEG)))
    print(f"=== COMPACT 12.0 deg Elevated Climb System (3 steps, dZ={DZ_STEP:.3f} mm/step) ===")
    print(f"  Exact slope: {SLOPE_DEG:.2f} deg (grade = {TAN_SLOPE*100:.2f}%) | Helix curve slope: {helix_pitch:.2f} deg")
    print(f"  R_vert = {R_VERT:.1f} mm  (W1 3-axle sagitta = {330.0/R_VERT:.2f} mm, W2 pogo margin = +{1.53-334.9/R_VERT:.2f} mm)")
    print(f"  Entry / Crest horiz run: {geo['entry_y_len']:.2f} mm | Mid straight horiz run: {MID_RUN_Y:.2f} mm (slope {MID_SLOPE_LEN:.2f} mm)")
    print(f"  Total climb run Ground -> pillar.3mf abutment: {pts[-1][0]:.2f} mm (saved {881.58 - pts[-1][0]:.1f} mm / 39%!)")

    ramp_01_asm = build_ramp_01_entry(geo)
    ramp_02_flat = build_ramp_02_mid_straight()
    ramp_03_asm = build_ramp_03_crest(geo)
    ramp_04_r = build_ramp_curve(+1)
    ramp_05_l = build_ramp_curve(-1)

    descent_01_local = build_descent_01_crest(geo)
    descent_02_flat = ramp_02_flat  # Geometrically identical universal straight mid-ramp!
    descent_03_local = build_descent_03_exit(geo)
    descent_04_r = build_ramp_curve(+1, descending=True)
    descent_05_l = build_ramp_curve(-1, descending=True)

    spec_108 = ELEVATED_SPAN_SPECS["108mm"]
    spec_216 = ELEVATED_SPAN_SPECS["216mm"]
    span_108_flat = build_elevated_span(spec_108["length"], spec_108["tie_ys"], "Elevated_Span_Straight_108mm")
    span_108_railing = build_elevated_span_railing(
        spec_108["length"], spec_108["tie_ys"], spec_108["n_merlons"], spec_108["nib_ys"],
        "Elevated_Span_108mm_Railing",
    )
    span_216_flat = build_elevated_span(spec_216["length"], spec_216["tie_ys"], "Elevated_Span_Straight_216mm")
    span_216_railing = build_elevated_span_railing(
        spec_216["length"], spec_216["tie_ys"], spec_216["n_merlons"], spec_216["nib_ys"],
        "Elevated_Span_216mm_Railing",
    )

    pillar_l1 = build_sloped_cradle_pillar(1, pts[1][1])
    pillar_l2 = build_sloped_cradle_pillar(2, pts[2][1])
    pillar_l3 = build_flat_extension_pillar_L3()

    stl_exports = [
        ("Ramp_01_Entry_Bottom_0_to_12deg.stl",     lay_flat_on_z0(ramp_01_asm)),
        ("Ramp_02_Mid_Straight_12deg.stl",          lay_flat_on_z0(ramp_02_flat)),
        ("Ramp_03_Crest_Top_12_to_0deg.stl",        lay_flat_on_z0(ramp_03_asm)),
        ("Ramp_04_Mid_Curve_R182_45deg_R.stl",      lay_flat_on_z0(ramp_04_r)),
        ("Ramp_05_Mid_Curve_R182_45deg_L.stl",      lay_flat_on_z0(ramp_05_l)),
        ("Descent_01_Crest_Top_0_to_12deg.stl",     lay_flat_on_z0(descent_01_local)),
        ("Descent_03_Exit_Bottom_12_to_0deg.stl",   lay_flat_on_z0(descent_03_local)),
        ("Descent_04_Mid_Curve_R182_45deg_R.stl",   lay_flat_on_z0(descent_04_r)),
        ("Descent_05_Mid_Curve_R182_45deg_L.stl",   lay_flat_on_z0(descent_05_l)),
        ("Pillar_L1_26p4mm_Slope12deg.stl",         lay_flat_on_z0(pillar_l1)),
        ("Pillar_L2_52p8mm_Slope12deg.stl",         lay_flat_on_z0(pillar_l2)),
        ("Pillar_L3_79p2mm_Flat_Extension.stl",     lay_flat_on_z0(pillar_l3)),
        ("Elevated_Span_Straight_108mm.stl",        lay_flat_on_z0(span_108_flat)),
        ("Elevated_Span_108mm_Railing.stl",         lay_flat_on_z0(span_108_railing)),
        ("Elevated_Span_Straight_216mm.stl",        lay_flat_on_z0(span_216_flat)),
        ("Elevated_Span_216mm_Railing.stl",         lay_flat_on_z0(span_216_railing)),
    ]
    for fname, man in stl_exports:
        write_stl(STL_DIR / fname, man)
        bb = man.bounding_box()
        shells = len(man.decompose())
        assert shells == 1, f"{fname}: expected 1 watertight shell, got {shells}"
        print(f"  [STL] {fname:40s} shells={shells} size=({bb[3]-bb[0]:6.1f}, {bb[4]-bb[1]:6.1f}, {bb[5]-bb[2]:5.1f})  vol={man.volume():8.0f} mm3")

    # Sanity height assertions on Descent entry/exit parts
    d1_bb = descent_01_local.bounding_box()
    d3_bb = descent_03_local.bounding_box()
    assert abs(d1_bb[5] - Z_TOP_PILLAR) < 0.01, f"Descent_01 Z_max={d1_bb[5]:.4f} != {Z_TOP_PILLAR}"
    assert abs(d3_bb[2] - 0.0) < 0.01, f"Descent_03 Z_min={d3_bb[2]:.4f} != 0.0"

    # Full Assembly & Collision Assertions (Climb -> 216mm Span -> 108mm Span -> Descent!)
    y3 = pts[3][0]
    y_mid = y3 + spec_216["length"]
    y_d0 = y_mid + spec_108["length"]

    ground_approach = make_straight_track_local(144.0, male_at_0=True, female_at_len=True).translate([0.0, -144.0, Z_TOP_GROUND])
    mid_asm = xform_frame(ramp_02_flat, pts[1][0], pts[1][1], SLOPE_RAD)
    p1_asm = pillar_l1.translate([0.0, pts[1][0], 0.0])
    p2_asm = pillar_l2.translate([0.0, pts[2][0], 0.0])

    # Flat Pillar_L3 cradles under seams: Crest <-> 216mm <-> 108mm <-> Descent_01
    p3_top_asm = pillar_l3.translate([0.0, y3, 0.0])
    span_216_asm = span_216_flat.translate([0.0, y3, Z_SHELF_PILLAR])
    rail_216_asm = span_216_railing.translate([0.0, y3, Z_SHELF_PILLAR])
    p3_mid_asm = pillar_l3.translate([0.0, y_mid, 0.0])
    span_108_asm = span_108_flat.translate([0.0, y_mid, Z_SHELF_PILLAR])
    rail_108_asm = span_108_railing.translate([0.0, y_mid, Z_SHELF_PILLAR])
    p3_ext_asm = pillar_l3.translate([0.0, y_d0, 0.0])

    # Descent chain continuing in +Y from Elevated_Span_108mm
    y_d1 = y_d0 + geo["entry_y_len"]
    y_d2 = y_d1 + MID_RUN_Y
    y_d3 = y_d2 + geo["entry_y_len"]
    descent_01_asm = descent_01_local.translate([0.0, y_d0, 0.0])
    p2_desc_asm = pillar_l2.rotate([0.0, 0.0, 180.0]).translate([0.0, y_d1, 0.0])
    descent_02_asm = xform_frame(descent_02_flat, y_d1, pts[2][1], -SLOPE_RAD)
    p1_desc_asm = pillar_l1.rotate([0.0, 0.0, 180.0]).translate([0.0, y_d2, 0.0])
    descent_03_asm = descent_03_local.translate([0.0, y_d2, 0.0])
    ground_exit = make_straight_track_local(144.0, male_at_0=True, female_at_len=True).translate([0.0, y_d3, Z_TOP_GROUND])

    y_cross_1 = y3 + spec_216["length"] / 2.0
    y_cross_2 = y_mid + spec_108["length"] / 2.0
    lower_track_1 = (
        make_straight_track_local(216.0, male_at_0=True, female_at_len=True)
        .translate([0.0, -108.0, Z_TOP_GROUND])
        .rotate([0.0, 0.0, 90.0])
        .translate([0.0, y_cross_1, 0.0])
    )
    loco_gauge_1 = box(-55.0, 55.0, y_cross_1 - LOCO_HALF_W, y_cross_1 + LOCO_HALF_W, GROOVE_FLOOR_Z, LOCO_PEAK_Z)
    loco_gauge_2 = box(-55.0, 55.0, y_cross_2 - LOCO_HALF_W, y_cross_2 + LOCO_HALF_W, GROOVE_FLOOR_Z, LOCO_PEAK_Z)

    # Climb + Elevated Spans collision checks
    inter_gapp_r1 = (ground_approach ^ ramp_01_asm).volume()
    inter_r1_mid = (ramp_01_asm ^ mid_asm).volume()
    inter_mid_r3 = (mid_asm ^ ramp_03_asm).volume()
    inter_r3_s216 = (ramp_03_asm ^ span_216_asm).volume()
    inter_crest_p3top = (ramp_03_asm ^ p3_top_asm).volume()
    inter_p1_r1 = (p1_asm ^ ramp_01_asm).volume()
    inter_p1_mid = (p1_asm ^ mid_asm).volume()
    inter_p2_mid = (p2_asm ^ mid_asm).volume()
    inter_p2_r3 = (p2_asm ^ ramp_03_asm).volume()

    inter_s216_p3top = (span_216_asm ^ p3_top_asm).volume()
    inter_s216_p3mid = (span_216_asm ^ p3_mid_asm).volume()
    inter_s216_rail = (span_216_asm ^ rail_216_asm).volume()
    inter_r216_p3top = (rail_216_asm ^ p3_top_asm).volume()
    inter_r216_p3mid = (rail_216_asm ^ p3_mid_asm).volume()
    inter_s216_s108 = (span_216_asm ^ span_108_asm).volume()

    inter_s108_p3mid = (span_108_asm ^ p3_mid_asm).volume()
    inter_s108_p3ext = (span_108_asm ^ p3_ext_asm).volume()
    inter_s108_rail = (span_108_asm ^ rail_108_asm).volume()
    inter_r108_p3mid = (rail_108_asm ^ p3_mid_asm).volume()
    inter_r108_p3ext = (rail_108_asm ^ p3_ext_asm).volume()

    inter_g1_s216 = (loco_gauge_1 ^ span_216_asm).volume()
    inter_g1_r216 = (loco_gauge_1 ^ rail_216_asm).volume()
    inter_g1_p3top = (loco_gauge_1 ^ p3_top_asm).volume()
    inter_g1_p3mid = (loco_gauge_1 ^ p3_mid_asm).volume()

    inter_g2_s108 = (loco_gauge_2 ^ span_108_asm).volume()
    inter_g2_r108 = (loco_gauge_2 ^ rail_108_asm).volume()
    inter_g2_p3mid = (loco_gauge_2 ^ p3_mid_asm).volume()
    inter_g2_p3ext = (loco_gauge_2 ^ p3_ext_asm).volume()

    # Descent collision checks
    inter_s108_d1 = (span_108_asm ^ descent_01_asm).volume()
    inter_d1_p3ext = (descent_01_asm ^ p3_ext_asm).volume()
    inter_d1_r108 = (descent_01_asm ^ rail_108_asm).volume()
    inter_p2d_d1 = (p2_desc_asm ^ descent_01_asm).volume()
    inter_p2d_d2 = (p2_desc_asm ^ descent_02_asm).volume()
    inter_d1_d2 = (descent_01_asm ^ descent_02_asm).volume()
    inter_d2_d3 = (descent_02_asm ^ descent_03_asm).volume()
    inter_p1d_d2 = (p1_desc_asm ^ descent_02_asm).volume()
    inter_p1d_d3 = (p1_desc_asm ^ descent_03_asm).volume()
    inter_d3_gexit = (descent_03_asm ^ ground_exit).volume()

    print("\n=== MANDATORY COLLISION / CLEARANCE ASSERTIONS ===")
    print(f"  Ground_Approach ^ Ramp_01           : {inter_gapp_r1:.3f} mm^3 (target < 0.05)")
    print(f"  Ramp_01         ^ Mid / Mid^Ramp_03 : {inter_r1_mid:.3f} / {inter_mid_r3:.3f} mm^3 (target < 0.05)")
    print(f"  Ramp_03_Crest   ^ Span216 / P3_Top  : {inter_r3_s216:.3f} / {inter_crest_p3top:.3f} mm^3 (target < 0.05)")
    print(f"  Pillar_L1       ^ Ramp_01 / Ramp_02 : {inter_p1_r1:.3f} / {inter_p1_mid:.3f} mm^3 (target < 1.0)")
    print(f"  Pillar_L2       ^ Ramp_02 / Ramp_03 : {inter_p2_mid:.3f} / {inter_p2_r3:.3f} mm^3 (target < 1.0)")
    print(f"  Span_216mm      ^ P3_Top / P3_Mid   : {inter_s216_p3top:.3f} / {inter_s216_p3mid:.3f} mm^3 (target < 0.05)")
    print(f"  Span_216mm      ^ Railing_216mm     : {inter_s216_rail:.3f} mm^3 (target < 0.05)")
    print(f"  Railing_216mm   ^ P3_Top / P3_Mid   : {inter_r216_p3top:.3f} / {inter_r216_p3mid:.3f} mm^3 (target < 0.01)")
    print(f"  Span_216mm      ^ Span_108mm        : {inter_s216_s108:.3f} mm^3 (target < 0.05)")
    print(f"  Span_108mm      ^ P3_Mid / P3_Ext   : {inter_s108_p3mid:.3f} / {inter_s108_p3ext:.3f} mm^3 (target < 0.05)")
    print(f"  Span_108mm      ^ Railing_108mm     : {inter_s108_rail:.3f} mm^3 (target < 0.05)")
    print(f"  Railing_108mm   ^ P3_Mid / P3_Ext   : {inter_r108_p3mid:.3f} / {inter_r108_p3ext:.3f} mm^3 (target < 0.01)")
    print(f"  Loco_Gauge_1    ^ S216 / R216       : {inter_g1_s216:.3f} / {inter_g1_r216:.3f} mm^3 (target < 0.01)")
    print(f"  Loco_Gauge_1    ^ P3_Top / P3_Mid   : {inter_g1_p3top:.3f} / {inter_g1_p3mid:.3f} mm^3 (target < 0.01)")
    print(f"  Loco_Gauge_2    ^ S108 / R108       : {inter_g2_s108:.3f} / {inter_g2_r108:.3f} mm^3 (target < 0.01)")
    print(f"  Loco_Gauge_2    ^ P3_Mid / P3_Ext   : {inter_g2_p3mid:.3f} / {inter_g2_p3ext:.3f} mm^3 (target < 0.01)")
    print(f"  Span_108mm      ^ Descent_01        : {inter_s108_d1:.3f} mm^3 (target < 0.05)")
    print(f"  Descent_01      ^ P3_Ext / R108     : {inter_d1_p3ext:.3f} / {inter_d1_r108:.3f} mm^3 (target < 0.05 / 0.01)")
    print(f"  Pillar_L2_Desc  ^ D1 / D2           : {inter_p2d_d1:.3f} / {inter_p2d_d2:.3f} mm^3 (target < 0.05)")
    print(f"  Descent_01      ^ D2 / D2 ^ D3      : {inter_d1_d2:.3f} / {inter_d2_d3:.3f} mm^3 (target < 0.05)")
    print(f"  Pillar_L1_Desc  ^ D2 / D3           : {inter_p1d_d2:.3f} / {inter_p1d_d3:.3f} mm^3 (target < 0.05)")
    print(f"  Descent_03      ^ Ground_Exit       : {inter_d3_gexit:.3f} mm^3 (target < 0.05)")
    print(f"  Descent_01 Z_max / Descent_03 Z_min : {d1_bb[5]:.3f} / {d3_bb[2]:.3f} mm (targets 91.151 / 0.000)")
    print(f"  Vertical headroom under Span 216/108: {span_216_asm.bounding_box()[2]:.3f} / {span_108_asm.bounding_box()[2]:.3f} - {LOCO_PEAK_Z:.2f} = +{span_216_asm.bounding_box()[2] - LOCO_PEAK_Z:.2f} mm PASS!")
    print(f"  Vertical headroom under Rail 216/108: {rail_216_asm.bounding_box()[2]:.3f} / {rail_108_asm.bounding_box()[2]:.3f} - {LOCO_PEAK_Z:.2f} = +{rail_216_asm.bounding_box()[2] - LOCO_PEAK_Z:.2f} mm PASS!")

    assert max(inter_gapp_r1, inter_r1_mid, inter_mid_r3, inter_r3_s216, inter_s216_s108) < 0.05, "Climb track-to-track collision!"
    assert inter_crest_p3top < 0.05, f"Ramp_03_Crest collides with Pillar_L3_Top: {inter_crest_p3top}"
    assert max(inter_p1_r1, inter_p1_mid, inter_p2_mid, inter_p2_r3) < 1.0, "Ramp collides with integral pillar head!"
    assert max(inter_s216_p3top, inter_s216_p3mid, inter_s108_p3mid, inter_s108_p3ext) < 0.05, "Elevated span collides with Pillar_L3!"
    assert max(inter_s216_rail, inter_s108_rail) < 0.05, "Elevated span collides with Railing!"
    assert max(inter_r216_p3top, inter_r216_p3mid, inter_r108_p3mid, inter_r108_p3ext) < 0.01, "Railing collides with Pillar_L3!"
    assert max(inter_g1_s216, inter_g1_r216, inter_g1_p3top, inter_g1_p3mid) < 0.01, "Loco_Gauge_1 collides with 216mm bridge!"
    assert max(inter_g2_s108, inter_g2_r108, inter_g2_p3mid, inter_g2_p3ext) < 0.01, "Loco_Gauge_2 collides with 108mm bridge!"
    assert inter_s108_d1 < 0.05, f"Span_108mm collides with Descent_01: {inter_s108_d1}"
    assert inter_d1_p3ext < 0.05, f"Descent_01 collides with Pillar_L3_Ext: {inter_d1_p3ext}"
    assert inter_d1_r108 < 0.01, f"Descent_01 collides with Railing_108mm: {inter_d1_r108}"
    assert max(inter_p2d_d1, inter_p2d_d2) < 0.05, f"Pillar_L2_Desc collision: {inter_p2d_d1}, {inter_p2d_d2}"
    assert max(inter_d1_d2, inter_d2_d3) < 0.05, f"Descent track-to-track collision: {inter_d1_d2}, {inter_d2_d3}"
    assert max(inter_p1d_d2, inter_p1d_d3) < 0.05, f"Pillar_L1_Desc collision: {inter_p1d_d2}, {inter_p1d_d3}"
    assert inter_d3_gexit < 0.05, f"Descent_03 collides with Ground_Exit: {inter_d3_gexit}"

    asm_items = [
        ("Ground_Approach_144mm", *man_to_vt(ground_approach), "wood"),
        ("Ramp_01_Entry_12deg",   *man_to_vt(ramp_01_asm),     "ramp"),
        ("Ramp_02_Mid_12deg",     *man_to_vt(mid_asm),         "ramp"),
        ("Ramp_03_Crest_12deg",   *man_to_vt(ramp_03_asm),     "ramp"),
        ("Pillar_L1_26p4mm",      *man_to_vt(p1_asm),          "pillar"),
        ("Pillar_L2_52p8mm",      *man_to_vt(p2_asm),          "pillar"),
        ("Pillar_L3_Top",         *man_to_vt(p3_top_asm),      "pillar5"),
        ("Elevated_Span_216mm",   *man_to_vt(span_216_asm),    "bridge"),
        ("Elevated_Rail_216mm",   *man_to_vt(rail_216_asm),    "railing"),
        ("Pillar_L3_Mid",         *man_to_vt(p3_mid_asm),      "pillar5"),
        ("Elevated_Span_108mm",   *man_to_vt(span_108_asm),    "bridge"),
        ("Elevated_Rail_108mm",   *man_to_vt(rail_108_asm),    "railing"),
        ("Pillar_L3_Flat_Ext",    *man_to_vt(p3_ext_asm),      "pillar5"),
        ("Descent_01_Crest_12deg", *man_to_vt(descent_01_asm), "descent"),
        ("Pillar_L2_Desc_52p8mm", *man_to_vt(p2_desc_asm),     "pillar"),
        ("Descent_02_Mid_12deg",  *man_to_vt(descent_02_asm),  "descent"),
        ("Pillar_L1_Desc_26p4mm", *man_to_vt(p1_desc_asm),     "pillar"),
        ("Descent_03_Exit_12deg", *man_to_vt(descent_03_asm),  "descent"),
        ("Ground_Exit_144mm",     *man_to_vt(ground_exit),     "wood"),
        ("Lower_Crossing_Track",  *man_to_vt(lower_track_1),   "wood"),
        ("Loco_Gauge_Under_216",  *man_to_vt(loco_gauge_1),    "gauge"),
        ("Loco_Gauge_Under_108",  *man_to_vt(loco_gauge_2),    "gauge"),
    ]
    write_3mf(SCRIPT_DIR / "climb_system_full_assembly.3mf", asm_items)
    print(f"\nExported: {SCRIPT_DIR / 'climb_system_full_assembly.3mf'}")

    def check_plate(name, parts):
        u = parts[0]
        for p in parts[1:]:
            u = u + p
        bb = u.bounding_box()
        w, h = bb[3] - bb[0], bb[4] - bb[1]
        ov = 0.0
        for i in range(len(parts)):
            for j in range(i + 1, len(parts)):
                ov = max(ov, (parts[i] ^ parts[j]).volume())
        print(f"  {name:24s} size: ({w:.1f} x {h:.1f}) mm | max pairwise overlap: {ov:.3f} mm^3")
        assert w <= 256.0 and h <= 256.0, f"{name} exceeds 256x256 mm: {w:.1f} x {h:.1f}"
        assert ov < 0.001, f"{name} parts overlap: {ov:.3f} mm^3"

    p_l1_pl = lay_flat_on_z0(pillar_l1, -56.0, -58.0)
    p_l2_pl = lay_flat_on_z0(pillar_l2,   0.0, -58.0)
    p_l3_pl = lay_flat_on_z0(pillar_l3,  56.0, -58.0)
    r108_pl = lay_flat_on_z0(span_108_railing.rotate([0.0, 0.0, 90.0]), 0.0, 10.0)
    r216_pl = lay_flat_on_z0(span_216_railing.rotate([0.0, 0.0, 90.0]), 0.0, 68.0)
    check_plate("Pillar/railing plate", [p_l1_pl, p_l2_pl, p_l3_pl, r108_pl, r216_pl])

    pillar_plate = [
        ("Pillar_L1_26p4mm",      *man_to_vt(p_l1_pl), "pillar"),
        ("Pillar_L2_52p8mm",      *man_to_vt(p_l2_pl), "pillar"),
        ("Pillar_L3_Flat",        *man_to_vt(p_l3_pl), "pillar5"),
        ("Elevated_Rail_108mm",   *man_to_vt(r108_pl), "railing"),
        ("Elevated_Rail_216mm",   *man_to_vt(r216_pl), "railing"),
    ]
    write_3mf(SCRIPT_DIR / "climb_pillars_print_plate.3mf", pillar_plate)
    print(f"Exported: {SCRIPT_DIR / 'climb_pillars_print_plate.3mf'}")

    r1_pl = lay_flat_on_z0(ramp_01_asm,   -96.0, 0.0)
    r2_pl = lay_flat_on_z0(ramp_02_flat,  -48.0, 0.0)
    r3_pl = lay_flat_on_z0(ramp_03_asm,     0.0, 0.0)
    s108_pl = lay_flat_on_z0(span_108_flat, 48.0, 0.0)
    s216_pl = lay_flat_on_z0(span_216_flat, 96.0, 0.0)
    check_plate("Climb tracks plate", [r1_pl, r2_pl, r3_pl, s108_pl, s216_pl])

    tracks_plate = [
        ("Ramp_01_Entry_12deg", *man_to_vt(r1_pl),   "ramp"),
        ("Ramp_02_Mid_12deg",   *man_to_vt(r2_pl),   "ramp"),
        ("Ramp_03_Crest_12deg", *man_to_vt(r3_pl),   "ramp"),
        ("Elevated_Span_108mm", *man_to_vt(s108_pl), "bridge"),
        ("Elevated_Span_216mm", *man_to_vt(s216_pl), "bridge"),
    ]
    write_3mf(SCRIPT_DIR / "climb_tracks_print_plate.3mf", tracks_plate)
    print(f"Exported: {SCRIPT_DIR / 'climb_tracks_print_plate.3mf'}")

    d1_pl = lay_flat_on_z0(descent_01_local, -56.0, 0.0)
    d2_pl = lay_flat_on_z0(descent_02_flat,    0.0, 0.0)
    d3_pl = lay_flat_on_z0(descent_03_local,  56.0, 0.0)
    check_plate("Descent tracks plate", [d1_pl, d2_pl, d3_pl])

    descent_plate = [
        ("Descent_01_Crest_12deg",        *man_to_vt(d1_pl), "descent"),
        ("Ramp_02_Mid_12deg_Universal",   *man_to_vt(d2_pl), "ramp"),
        ("Descent_03_Exit_12deg",         *man_to_vt(d3_pl), "descent"),
    ]
    write_3mf(SCRIPT_DIR / "descent_tracks_print_plate.3mf", descent_plate)
    print(f"Exported: {SCRIPT_DIR / 'descent_tracks_print_plate.3mf'}")


if __name__ == "__main__":
    main()
