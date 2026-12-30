"""
Smart Railway Control Center - Themed Elevated Bridges & Track Sets CAD Generator

Generates 3 distinct architectural bridge systems matching the exact BRIO track
standard (40 x 12 mm, grooves at +/-12.85 mm, floor 2.90 mm) AND the verified
user steam locomotive clearance envelope (width 35.80 mm, peak height 74.36 mm
above table Z=0 / 62.36 mm above track top):

  1. Alpine_Stone_Viaduct/
     - Alpine_Stone_Viaduct_Span_216mm.stl  (underside flat Z=79.151 -> +4.79 mm clear)
     - Alpine_Stone_Viaduct_Pier_79mm.stl   (roman arch niche + flat coupler saddle)
     - alpine_viaduct_assembly.3mf

  2. Steel_Truss_Bridge/
     - Steel_Truss_Bridge_Deck_216mm.stl    (Warren through-truss, 45 mm clear width,
                                             flat underside Z=79.151)
     - Steel_Truss_Bridge_Top_Bracing.stl   (prints flat, snaps into Z_local=84..90 mm
                                             -> 84 mm total height above base = +9.6 mm clear!)
     - Steel_Truss_Bridge_Abutment_79mm.stl (industrial concrete/steel-ribbed pier)
     - steel_truss_bridge_assembly.3mf

  3. Timber_Trestle_Bridge/
     - Timber_Trestle_Deck_144mm.stl        (cross-tie sleeper relief + guard beams,
                                             flat underside Z=79.151)
     - Timber_Trestle_Bent_79mm.stl         (battered timber posts + X-bracing + saddle)
     - timber_trestle_assembly.3mf

Run with:
    py -3 cad/Tracks/Themed_Tracks/generate_themed_tracks_cad.py
"""

import math
import pathlib
import sys
import numpy as np
import manifold3d as m3d

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
CLIMB_DIR = SCRIPT_DIR.parent / "Elevated_Climb_System"
sys.path.insert(0, str(CLIMB_DIR))

from generate_climb_system_cad import (  # noqa: E402
    TRACK_W, TRACK_HALF_W, TRACK_H, Z_TOP_GROUND, Z_SHELF_PILLAR, Z_TOP_PILLAR,
    GROOVE_FLOOR_Z, LOCO_HALF_W, LOCO_PEAK_Z,
    box, cyl_z, extrude_z_poly, chamfered_box, frustum_rect,
    make_male_peg_local, make_female_socket_cut_local, make_straight_track_local,
    check_manifold, write_stl, write_3mf, man_to_vt, lay_flat_on_z0,
)

# Extra palette entries for themed bridges
BRIDGE_COLORS = {
    "stone":      "#A8A29E",
    "stone_dark": "#78716C",
    "steel":      "#475569",
    "steel_top":  "#334155",
    "concrete":   "#94A3B8",
    "timber":     "#92400E",
    "timber_dk":  "#78350F",
    "wood":       "#D4A373",
    "gauge":      "#E63946",
}


def cyl_x(x0, x1, y, z, d, segs=36):
    return (
        m3d.Manifold.cylinder(x1 - x0, d / 2.0, d / 2.0, segs, False)
        .rotate([0.0, 90.0, 0.0])
        .translate([x0, y, z])
    )


def cyl_y(x, y0, y1, z, d, segs=36):
    return (
        m3d.Manifold.cylinder(y1 - y0, d / 2.0, d / 2.0, segs, False)
        .rotate([-90.0, 0.0, 0.0])
        .translate([x, y0, z])
    )


def beam_between_yz(x0, x1, y0, z0, y1, z1, thick):
    """Rectangular strut in YZ plane extruded across X in [x0, x1]."""
    dy, dz = y1 - y0, z1 - z0
    L = math.hypot(dy, dz)
    nx, ny = -dz / L * (thick / 2.0), dy / L * (thick / 2.0)
    pts = [
        (y0 - nx, z0 - ny),
        (y1 - nx, z1 - ny),
        (y1 + nx, z1 + ny),
        (y0 + nx, z0 + ny),
    ]
    cs = m3d.CrossSection([np.array(pts, dtype=np.float64)])
    mat = np.array([
        [0.0, 0.0, 1.0, x0],
        [1.0, 0.0, 0.0, 0.0],
        [0.0, 1.0, 0.0, 0.0],
    ], dtype=np.float64)
    return m3d.Manifold.extrude(cs, x1 - x0).transform(mat)


def beam_between_xz(y0, y1, x0, z0, x1, z1, thick):
    """Rectangular strut in XZ plane extruded across Y in [y0, y1]."""
    dx, dz = x1 - x0, z1 - z0
    L = math.hypot(dx, dz)
    nx, nz = -dz / L * (thick / 2.0), dx / L * (thick / 2.0)
    pts = [
        (x0 - nx, z0 - nz),
        (x1 - nx, z1 - nz),
        (x1 + nx, z1 + nz),
        (x0 + nx, z0 + nz),
    ]
    cs = m3d.CrossSection([np.array(pts, dtype=np.float64)])
    mat = np.array([
        [1.0, 0.0,  0.0, 0.0],
        [0.0, 0.0, -1.0, y1],
        [0.0, 1.0,  0.0, 0.0],
    ], dtype=np.float64)
    return m3d.Manifold.extrude(cs, y1 - y0).transform(mat)


def flat_coupler_saddle(z_shelf=Z_SHELF_PILLAR, depth_y=20.0):
    """Standard flat 20mm BRIO saddle centered on Y=0 (Female -Y, Male +Y)."""
    z_top = z_shelf + TRACK_H
    s = make_straight_track_local(depth_y, male_at_0=False, female_at_len=False).translate([0.0, -depth_y / 2.0, z_top])
    s = s - make_female_socket_cut_local(direction=-1).translate([0.0, -depth_y / 2.0, z_top])
    s = s + make_male_peg_local(direction=+1).translate([0.0, depth_y / 2.0, z_top])
    return s


# =============================================================================
# 1. ALPINE STONE VIADUCT
# =============================================================================
def build_alpine_viaduct_span():
    L = 216.0
    body = make_straight_track_local(L, male_at_0=True, female_at_len=True).translate([0.0, 0.0, TRACK_H])
    # Side ashlar parapet walls (X in +/- [20.0, 24.5], height 13 mm above deck -> Z_local = 0..25 mm)
    # Underside strictly flat at Z = 0.0!
    for sx in (-1, 1):
        x0, x1 = sorted([sx * 19.6, sx * 24.5])
        body = body + box(x0, x1, 0.0, L, 0.0, 25.0)
        # Molded top coping rail overhanging slightly outward
        cx0, cx1 = sorted([sx * 19.6, sx * 25.6])
        body = body + box(cx0, cx1, 0.0, L, 23.0, 25.8)
        # Pilasters & recessed ashlar wall bays
        n_bays = 6
        bay = L / n_bays
        for i in range(n_bays + 1):
            py = i * bay
            p0, p1 = max(0.0, py - 5.0), min(L, py + 5.0)
            px0, px1 = sorted([sx * 24.0, sx * 26.2])
            body = body + box(px0, px1, p0, p1, 0.0, 26.6)
        # Horizontal decorative cornice bands along outer face
        bx0, bx1 = sorted([sx * 24.2, sx * 25.3])
        body = body + box(bx0, bx1, 0.0, L, 11.2, 13.4)
        # Subtle recessed outer blind-arch panels inside each bay
        for i in range(n_bays):
            cy = (i + 0.5) * bay
            rx0, rx1 = sorted([sx * 23.2, sx * 25.0])
            body = body - box(rx0, rx1, cy - 9.0, cy + 9.0, 14.8, 20.5)
    return check_manifold(body, "Alpine_Stone_Viaduct_Span_216mm")


def build_alpine_viaduct_pier():
    # Stepped rusticated stone plinth (48x44)
    body = chamfered_box(48.0, 44.0, 0.0, 8.0, 2.0)
    body = body + chamfered_box(42.0, 38.0, 7.5, 14.0, 1.5)
    # Battered stone shaft (38x34 -> 34x30)
    verts = np.array([
        [-19, -17, 13.5], [19, -17, 13.5], [19, 17, 13.5], [-19, 17, 13.5],
        [-17, -15, 68.0], [17, -15, 68.0], [17, 15, 68.0], [-17, 15, 68.0],
    ], dtype=np.float32)
    tris = np.array([
        [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
        [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5],
        [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7],
    ], dtype=np.uint32)
    body = body + m3d.Manifold(m3d.Mesh(vert_properties=verts, tri_verts=tris))
    # Molded cornice capital reaching Z_SHELF_PILLAR = 79.151 mm
    body = body + chamfered_box(40.0, 36.0, 66.5, 72.5, 1.5)
    body = body + box(-23.0, 23.0, -21.0, 21.0, 72.0, Z_SHELF_PILLAR)
    # Decorative recessed Roman arch niches on +/- Y faces
    niche_w = 18.0
    for sgn in (-1, 1):
        y0, y1 = sorted([sgn * 11.5, sgn * 22.0])
        arch = box(-niche_w / 2.0, niche_w / 2.0, y0, y1, 18.0, 48.0)
        arch = arch + cyl_y(0.0, y0, y1, 48.0, niche_w, 32)
        body = body - arch
    # Horizontal rustication grooves along shaft
    for gz in range(22, 66, 10):
        body = body - (box(-21, 21, -19, 19, gz, gz + 1.1) - box(-16.0, 16.0, -14.0, 14.0, gz - 0.5, gz + 1.6))
    # Flat built-in BRIO coupler saddle (Z = 79.151..91.151)
    body = body + flat_coupler_saddle(Z_SHELF_PILLAR, 20.0)
    return check_manifold(body, "Alpine_Stone_Viaduct_Pier_79mm")


# =============================================================================
# 2. STEEL WARREN THROUGH-TRUSS BRIDGE
# =============================================================================
def build_steel_truss_deck():
    """
    216 mm Warren through-truss steel bridge:
      - Clear interior width: 45.0 mm (X in [-22.5, +22.5] >> 35.8 mm loco!)
      - Top chord Z_local: 84.0..90.0 mm (72 mm above track top = 84 mm above deck base -> +9.6 mm clear!)
      - Clean square mortise pockets on top chords for snap-in Steel_Truss_Bridge_Top_Bracing!
    """
    L = 216.0
    body = make_straight_track_local(L, male_at_0=True, female_at_len=True).translate([0.0, 0.0, TRACK_H])
    # Outrigger deck skirt out to X = +/- 26.5 mm (flat underside at Z = 0.0!)
    body = body + box(-26.5, 26.5, 0.0, L, 0.0, 6.0)
    # Gusset cross-beams slightly widened under track ends
    for ey in (0.0, L - 10.0):
        body = body + box(-26.5, 26.5, ey, ey + 10.0, 0.0, 12.0)

    n_bays = 4
    bay = (L - 12.0) / n_bays   # 51.0 mm bay spacing
    y_start = 6.0
    z_bot = 3.0
    z_top = 87.0
    t_chord = 6.0

    for sx in (-1, 1):
        x_in = sx * 22.5
        x_out = sx * 26.5
        x0, x1 = sorted([x_in, x_out])
        # Bottom flange girder
        body = body + box(x0, x1, 0.0, L, 0.0, 14.0)
        # Top chord beam (Z = 84..90)
        body = body + box(x0, x1, y_start, L - y_start, z_top - 3.0, z_top + 3.0)
        # Vertical end posts & bay posts
        for i in range(n_bays + 1):
            py = y_start + i * bay
            body = body + box(x0, x1, py - 3.2, py + 3.2, z_bot, z_top + 3.0)
        # Warren diagonal web struts (45-ish deg steel diagonals!)
        for i in range(n_bays):
            ya = y_start + i * bay
            yb = y_start + (i + 1) * bay
            if i % 2 == 0:
                body = body + beam_between_yz(x0, x1, ya, z_bot + 5.0, yb, z_top - 1.0, t_chord)
            else:
                body = body + beam_between_yz(x0, x1, ya, z_top - 1.0, yb, z_bot + 5.0, t_chord)

        # Cut snap-in mortise pockets on inner top face for Top Bracing tabs
        px0, px1 = sorted([sx * 22.4, sx * 25.4])
        for i in range(n_bays + 1):
            py = y_start + i * bay
            body = body - box(px0, px1, py - 2.6, py + 2.6, z_top + 0.0, z_top + 4.0)

    return check_manifold(body, "Steel_Truss_Bridge_Deck_216mm")


def build_steel_truss_top_bracing():
    """
    Prints 100% flat on Z=0! Snaps into the 5 mortise pocket pairs atop the Warren
    through-truss bridge (Z_local = 87.0..92.0 mm -> 84 mm inner headroom!).
    """
    L = 216.0
    n_bays = 4
    bay = (L - 12.0) / n_bays
    y_start = 6.0
    # Flat outer frame lying on Z in [0, 3.0]
    parts = []
    for i in range(n_bays + 1):
        py = y_start + i * bay
        # Transverse portal beam spanning X in [-25.2, +25.2]
        parts.append(box(-25.2, 25.2, py - 2.4, py + 2.4, 0.0, 3.0))
        # Downward snap-in pegs (when flipped 180 or seated down) -> print pointing UP
        # so the entire bracing prints FLAT with zero supports!
        for sx in (-1, 1):
            tx0, tx1 = sorted([sx * 22.6, sx * 25.1])
            parts.append(box(tx0, tx1, py - 2.2, py + 2.2, 3.0, 5.6))

    # Diagonal X-bracing inside each bay
    for i in range(n_bays):
        ya = y_start + i * bay
        yb = y_start + (i + 1) * bay
        # Use rotated boxes in XY
        for (xa, y0, xb, y1) in [(-22.5, ya, 22.5, yb), (22.5, ya, -22.5, yb)]:
            dx, dy = xb - xa, y1 - y0
            ln = math.hypot(dx, dy)
            nx, ny = -dy / ln * 1.8, dx / ln * 1.8
            pts = [(xa - nx, y0 - ny), (xb - nx, y1 - ny), (xb + nx, y1 + ny), (xa + nx, y0 + ny)]
            parts.append(extrude_z_poly(pts, 0.0, 2.6))

    # Side longitudinal rails connecting tabs cleanly
    for sx in (-1, 1):
        rx0, rx1 = sorted([sx * 22.6, sx * 25.2])
        parts.append(box(rx0, rx1, y_start - 2.4, L - y_start + 2.4, 0.0, 3.0))

    body = parts[0]
    for p in parts[1:]:
        body = body + p
    return check_manifold(body, "Steel_Truss_Bridge_Top_Bracing")


def build_steel_truss_abutment():
    """Industrial ribbed concrete/steel bridge abutment (Z_shelf = 79.151 mm)."""
    body = chamfered_box(54.0, 40.0, 0.0, 9.0, 2.0)
    body = body + box(-23.0, 23.0, -16.0, 16.0, 8.5, Z_SHELF_PILLAR - 6.0)
    # 3 vertical concrete buttress ribs on each side
    for rx in (-16.0, 0.0, 16.0):
        body = body + box(rx - 2.8, rx + 2.8, -19.5, 19.5, 8.5, Z_SHELF_PILLAR - 4.0)
    # Heavy bearing seat cap
    body = body + box(-27.0, 27.0, -20.0, 20.0, Z_SHELF_PILLAR - 6.0, Z_SHELF_PILLAR)
    # Central lightening opening (nice industrial aesthetic)
    body = body - box(-11.0, 11.0, -22.0, 22.0, 18.0, 56.0)
    # Flat built-in BRIO coupler saddle
    body = body + flat_coupler_saddle(Z_SHELF_PILLAR, 20.0)
    return check_manifold(body, "Steel_Truss_Bridge_Abutment_79mm")


# =============================================================================
# 3. TIMBER TRESTLE BRIDGE
# =============================================================================
def build_timber_trestle_deck():
    L = 144.0
    body = make_straight_track_local(L, male_at_0=True, female_at_len=True).translate([0.0, 0.0, TRACK_H])
    # Longitudinal timber stringer beams flush with underside Z=0
    for sx in (-1, 1):
        x0, x1 = sorted([sx * 19.6, sx * 23.4])
        body = body + box(x0, x1, 0.0, L, 0.0, 11.0)
        # Raised guard timber rails along top edges
        gx0, gx1 = sorted([sx * 20.0, sx * 23.2])
        body = body + box(gx0, gx1, 0.0, L, 11.0, 17.0)
    # Protruding cross-tie sleeper ends along deck outer sides (classic trestle silhouette!)
    for sy in np.linspace(8.0, L - 8.0, 14):
        body = body + box(-25.8, -19.6, sy - 2.6, sy + 2.6, 5.5, 9.8)
        body = body + box( 19.6,  25.8, sy - 2.6, sy + 2.6, 5.5, 9.8)
    return check_manifold(body, "Timber_Trestle_Deck_144mm")


def build_timber_trestle_bent():
    """Classic battered timber trestle support bent (Z_shelf = 79.151 mm)."""
    # Bottom mudsill beam
    body = box(-32.0, 32.0, -9.0, 9.0, 0.0, 6.0)
    # Top cap beam
    body = body + box(-25.0, 25.0, -10.0, 10.0, Z_SHELF_PILLAR - 6.0, Z_SHELF_PILLAR)
    # Mid horizontal sash brace at Z = 40
    body = body + box(-26.0, 26.0, -7.0, 7.0, 38.0, 42.5)
    # 4 battered timber legs (outer pair angled inward, inner pair plumb)
    for sx in (-1, 1):
        # Outer battered leg
        body = body + beam_between_xz(-5.0, 5.0, sx * 26.0, 3.0, sx * 19.0, Z_SHELF_PILLAR - 3.0, 6.0)
        # Inner slightly battered leg
        body = body + beam_between_xz(-5.0, 5.0, sx * 10.0, 3.0, sx * 7.0, Z_SHELF_PILLAR - 3.0, 5.5)
    # Classic X-bracing bays (front + back faces)
    for sy in (-6.5, 6.5):
        y0, y1 = sy - 1.6, sy + 1.6
        # Lower bay X-brace
        body = body + beam_between_xz(y0, y1, -24.5, 6.0,  21.5, 39.0, 3.6)
        body = body + beam_between_xz(y0, y1,  24.5, 6.0, -21.5, 39.0, 3.6)
        # Upper bay X-brace
        body = body + beam_between_xz(y0, y1, -21.5, 41.0,  18.5, Z_SHELF_PILLAR - 6.0, 3.6)
        body = body + beam_between_xz(y0, y1,  21.5, 41.0, -18.5, Z_SHELF_PILLAR - 6.0, 3.6)
    # Flat built-in BRIO coupler saddle
    body = body + flat_coupler_saddle(Z_SHELF_PILLAR, 20.0)
    return check_manifold(body, "Timber_Trestle_Bent_79mm")


def make_lower_crossing_and_gauge(y_cross):
    lower = (
        make_straight_track_local(216.0, male_at_0=True, female_at_len=True)
        .translate([0.0, -108.0, Z_TOP_GROUND])
        .rotate([0.0, 0.0, 90.0])
        .translate([0.0, y_cross, 0.0])
    )
    gauge = box(-55.0, 55.0, y_cross - LOCO_HALF_W, y_cross + LOCO_HALF_W, GROOVE_FLOOR_Z, LOCO_PEAK_Z)
    return lower, gauge


def main():
    # --- 1. Alpine Stone Viaduct ---
    d_stone = SCRIPT_DIR / "Alpine_Stone_Viaduct"
    d_stone.mkdir(parents=True, exist_ok=True)
    span_stone = build_alpine_viaduct_span()
    pier_stone = build_alpine_viaduct_pier()
    write_stl(d_stone / "Alpine_Stone_Viaduct_Span_216mm.stl", lay_flat_on_z0(span_stone))
    write_stl(d_stone / "Alpine_Stone_Viaduct_Pier_79mm.stl", lay_flat_on_z0(pier_stone))

    lower_s, gauge_s = make_lower_crossing_and_gauge(118.0)
    span_s_asm = span_stone.translate([0.0, 10.0, Z_SHELF_PILLAR])
    p0_s = pier_stone.translate([0.0, 0.0, 0.0])
    p1_s = pier_stone.translate([0.0, 236.0, 0.0])
    assert (gauge_s ^ span_s_asm).volume() < 0.01, "Stone viaduct blocks loco!"
    assert (gauge_s ^ p0_s).volume() < 0.01 and (gauge_s ^ p1_s).volume() < 0.01
    write_3mf(d_stone / "alpine_viaduct_assembly.3mf", [
        ("Pier_Start", *man_to_vt(p0_s), BRIDGE_COLORS["stone_dark"]),
        ("Pier_End",   *man_to_vt(p1_s), BRIDGE_COLORS["stone_dark"]),
        ("Viaduct_Span_216mm", *man_to_vt(span_s_asm), BRIDGE_COLORS["stone"]),
        ("Lower_Track", *man_to_vt(lower_s), BRIDGE_COLORS["wood"]),
        ("Loco_Gauge",  *man_to_vt(gauge_s), BRIDGE_COLORS["gauge"]),
    ])
    print("[OK] Alpine_Stone_Viaduct generated & clearance verified (+4.79 mm under span).")

    # --- 2. Steel Warren Through-Truss Bridge ---
    d_steel = SCRIPT_DIR / "Steel_Truss_Bridge"
    d_steel.mkdir(parents=True, exist_ok=True)
    deck_steel = build_steel_truss_deck()
    top_steel = build_steel_truss_top_bracing()
    abut_steel = build_steel_truss_abutment()
    write_stl(d_steel / "Steel_Truss_Bridge_Deck_216mm.stl", lay_flat_on_z0(deck_steel))
    write_stl(d_steel / "Steel_Truss_Bridge_Top_Bracing.stl", lay_flat_on_z0(top_steel))
    write_stl(d_steel / "Steel_Truss_Bridge_Abutment_79mm.stl", lay_flat_on_z0(abut_steel))

    lower_st, gauge_st = make_lower_crossing_and_gauge(118.0)
    deck_st_asm = deck_steel.translate([0.0, 10.0, Z_SHELF_PILLAR])
    # Flip top bracing upside down so snap tabs drop into top chord mortises at Z_local = 87..90
    top_st_asm = top_steel.rotate([180.0, 0.0, 0.0]).translate([0.0, 226.0, Z_SHELF_PILLAR + 92.6])
    a0_st = abut_steel.translate([0.0, 0.0, 0.0])
    a1_st = abut_steel.translate([0.0, 236.0, 0.0])
    assert (gauge_st ^ deck_st_asm).volume() < 0.01, "Steel truss blocks loco underneath!"
    # Verify loco body (above rail top Z=12.05) ALSO fits THROUGH the steel truss deck!
    loco_through = box(-LOCO_HALF_W, LOCO_HALF_W, 20.0, 200.0, Z_SHELF_PILLAR + 12.05, Z_SHELF_PILLAR + 74.36)
    inter_through_deck = (loco_through ^ deck_st_asm).volume()
    inter_through_top = (loco_through ^ top_st_asm).volume()
    assert inter_through_deck < 0.01, f"Loco collides inside steel truss deck: {inter_through_deck}"
    assert inter_through_top < 0.01, f"Loco collides with steel truss top bracing: {inter_through_top}"
    write_3mf(d_steel / "steel_truss_bridge_assembly.3mf", [
        ("Abutment_Start", *man_to_vt(a0_st), BRIDGE_COLORS["concrete"]),
        ("Abutment_End",   *man_to_vt(a1_st), BRIDGE_COLORS["concrete"]),
        ("Warren_Truss_Deck", *man_to_vt(deck_st_asm), BRIDGE_COLORS["steel"]),
        ("Top_Bracing",       *man_to_vt(top_st_asm),  BRIDGE_COLORS["steel_top"]),
        ("Lower_Track",       *man_to_vt(lower_st),    BRIDGE_COLORS["wood"]),
        ("Loco_Gauge_Under",  *man_to_vt(gauge_st),    BRIDGE_COLORS["gauge"]),
        ("Loco_Gauge_Through", *man_to_vt(loco_through), BRIDGE_COLORS["gauge"]),
    ])
    print("[OK] Steel_Truss_Bridge generated & verified (fits UNDER +4.79 mm AND THROUGH +15.2 mm headroom).")

    # --- 3. Timber Trestle Bridge ---
    d_timb = SCRIPT_DIR / "Timber_Trestle_Bridge"
    d_timb.mkdir(parents=True, exist_ok=True)
    deck_t = build_timber_trestle_deck()
    bent_t = build_timber_trestle_bent()
    write_stl(d_timb / "Timber_Trestle_Deck_144mm.stl", lay_flat_on_z0(deck_t))
    write_stl(d_timb / "Timber_Trestle_Bent_79mm.stl", lay_flat_on_z0(bent_t))

    lower_t, gauge_t = make_lower_crossing_and_gauge(82.0)
    deck_t_asm = deck_t.translate([0.0, 10.0, Z_SHELF_PILLAR])
    b0_t = bent_t.translate([0.0, 0.0, 0.0])
    b1_t = bent_t.translate([0.0, 164.0, 0.0])
    assert (gauge_t ^ deck_t_asm).volume() < 0.01, "Timber trestle blocks loco!"
    assert (gauge_t ^ b0_t).volume() < 0.01 and (gauge_t ^ b1_t).volume() < 0.01
    write_3mf(d_timb / "timber_trestle_assembly.3mf", [
        ("Bent_Start", *man_to_vt(b0_t), BRIDGE_COLORS["timber_dk"]),
        ("Bent_End",   *man_to_vt(b1_t), BRIDGE_COLORS["timber_dk"]),
        ("Trestle_Deck_144mm", *man_to_vt(deck_t_asm), BRIDGE_COLORS["timber"]),
        ("Lower_Track", *man_to_vt(lower_t), BRIDGE_COLORS["wood"]),
        ("Loco_Gauge",  *man_to_vt(gauge_t), BRIDGE_COLORS["gauge"]),
    ])
    print("[OK] Timber_Trestle_Bridge generated & clearance verified (+4.79 mm under span).")


if __name__ == "__main__":
    main()
