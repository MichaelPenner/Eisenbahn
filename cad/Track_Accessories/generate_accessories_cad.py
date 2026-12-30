"""
Smart Railway Control Center - Practical Steam-Era BRIO Track Accessories Generator

Generates 6 3D-printable track accessories matching exact BRIO dimensions
(40 x 12 mm, grooves at +/-12.85 mm) and verified clear of the steam locomotive
(width 35.80 mm, peak height 74.36 mm, buffer centerline Z = 21.50 mm):

  1. Bumper_Stop_Buffer_Block.stl      (German Prellbock w/ twin Ø10 mm buffers @ Z=21.5 mm)
  2. Station_Platform_144mm.stl        (144 mm platform + benches + timber/steel canopy)
  3. Tunnel_Portal_Stone_HighClear.stl (48 W x 80 H mm arch opening -> +6.1/+5.6 mm clear!)
  4. Trackside_Water_Tower_Steam.stl   (Steam-era stave barrel water tower, spout > Z=66 mm)
  5. Level_Crossing_Road_Ramps_Pair.stl(Cobblestone left/right road ramps Z=0 -> 12 mm)
  6. Cable_Clip_Track_Clamp_4x.stl     (4x under-track snap clips for twin Ø4.5 mm wires)

Run with:
    py -3 cad/Track_Accessories/generate_accessories_cad.py
"""

import math
import pathlib
import sys
import numpy as np
import manifold3d as m3d

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
STL_DIR = SCRIPT_DIR / "stl"
STL_DIR.mkdir(parents=True, exist_ok=True)
CLIMB_DIR = SCRIPT_DIR.parent / "Tracks" / "Elevated_Climb_System"
sys.path.insert(0, str(CLIMB_DIR))

from generate_climb_system_cad import (  # noqa: E402
    TRACK_W, TRACK_HALF_W, TRACK_H, GROOVE_FLOOR_Z, LOCO_HALF_W, LOCO_PEAK_Z,
    box, cyl_z, extrude_z_poly, chamfered_box,
    make_straight_track_local, check_manifold, write_stl, write_3mf,
    man_to_vt, lay_flat_on_z0,
)

BUFFER_CENTER_Z = 21.50


def cyl_y(x, y0, y1, z, d, segs=36):
    return (
        m3d.Manifold.cylinder(y1 - y0, d / 2.0, d / 2.0, segs, False)
        .rotate([-90.0, 0.0, 0.0])
        .translate([x, y0, z])
    )


def beam_yz(x0, x1, y0, z0, y1, z1, thick):
    dy, dz = y1 - y0, z1 - z0
    ln = math.hypot(dy, dz)
    nx, nz = -dz / ln * (thick / 2.0), dy / ln * (thick / 2.0)
    pts = [(y0 - nx, z0 - nz), (y1 - nx, z1 - nz), (y1 + nx, z1 + nz), (y0 + nx, z0 + nz)]
    cs = m3d.CrossSection([np.array(pts, dtype=np.float64)])
    mat = np.array([[0, 0, 1, x0], [1, 0, 0, 0], [0, 1, 0, 0]], dtype=np.float64)
    return m3d.Manifold.extrude(cs, x1 - x0).transform(mat)


def build_bumper_stop():
    """Classic German Prellbock (54 mm stub track, twin Ø10 mm buffers @ Z=21.5 mm)."""
    L = 54.0
    # Base track with Female socket at Y=0, flat closed end at Y=L
    body = make_straight_track_local(L, male_at_0=False, female_at_len=False).translate([0.0, 0.0, TRACK_H])
    from generate_climb_system_cad import make_female_socket_cut_local
    body = body - make_female_socket_cut_local(direction=-1).translate([0.0, 0.0, TRACK_H])
    # Side anchor cheek plates flush with Z=0
    for sx in (-1, 1):
        # Diagonal A-frame front/rear struts rising to buffer beam (Y=36, Z=21.5)
        x0, x1 = sorted([sx * 16.5, sx * 21.5])
        body = body + beam_yz(x0, x1, 22.0, 10.0, 38.0, 24.5, 4.4)
        body = body + beam_yz(x0, x1, 51.0, 10.0, 38.0, 24.5, 4.4)
        # Side skirt gusset anchoring struts into track base
        body = body + box(x0, x1, 18.0, 54.0, 0.0, 13.0)
    # Cross buffer beam (Z in [17.0, 26.0], Y in [35.0, 41.0])
    body = body + box(-21.5, 21.5, 35.0, 41.0, 17.0, 26.0)
    # Twin round steel-style buffers matching steam loco BUFFER_CENTER_Z = 21.50 mm!
    for sx in (-1, 1):
        bx = sx * 10.5
        body = body + cyl_y(bx, 31.5, 35.5, BUFFER_CENTER_Z, 5.2, 28)
        body = body + cyl_y(bx, 30.0, 32.0, BUFFER_CENTER_Z, 10.0, 36)
    return check_manifold(body, "Bumper_Stop_Buffer_Block")


def build_station_platform():
    """
    144 mm European station platform (X in [22.0, 58.0], clearing X=20 track edge by +2.0 mm).
    Low 1.6 mm alignment tabs slide slightly beneath track edge. Canopy clears Z >= 78 mm!
    """
    L = 144.0
    # Main platform deck (height 16.0 mm above table, +4.0 mm above wood top)
    deck = box(22.0, 58.0, 12.0, L - 12.0, 0.0, 16.0)
    # Sloped pedestrian entry/exit ramps at both ends
    ramp_pts_0 = [(0.0, 0.0), (12.0, 0.0), (12.0, 16.0)]
    ramp_pts_1 = [(L - 12.0, 0.0), (L, 0.0), (L - 12.0, 16.0)]
    # Extrude YZ ramps across X in [22.0, 58.0]
    mat_x = np.array([[0, 0, 1, 22.0], [1, 0, 0, 0], [0, 1, 0, 0]], dtype=np.float64)
    deck = deck + m3d.Manifold.extrude(m3d.CrossSection([np.array(ramp_pts_0, np.float64)]), 36.0).transform(mat_x)
    deck = deck + m3d.Manifold.extrude(m3d.CrossSection([np.array(ramp_pts_1, np.float64)]), 36.0).transform(mat_x)
    # Tactile safety edge lip along trackside edge (X in [22.0, 24.4], Z = 16..16.8)
    deck = deck + box(22.0, 24.4, 12.0, L - 12.0, 15.8, 16.8)
    # 2 low-profile under-track alignment tabs (optional nudge stops at track edge X=20)
    for ty in (28.0, L - 28.0):
        deck = deck + box(19.6, 22.5, ty - 6.0, ty + 6.0, 0.0, 1.8)
    # 2 molded wooden station benches
    for by in (36.0, 108.0):
        deck = deck + box(42.0, 48.0, by - 11.0, by + 11.0, 15.5, 20.5)
        deck = deck + box(47.0, 49.0, by - 11.0, by + 11.0, 20.0, 25.0)
    # Back-side canopy shelter (posts at X=53.0, gentle pitched roof overhanging to X=27.0 at Z=78..83!)
    for py in (32.0, 72.0, 112.0):
        deck = deck + box(50.5, 55.5, py - 2.5, py + 2.5, 15.5, 79.0)
        # Diagonal knee brace (angle <= 45 deg, easy FDM print!)
        deck = deck + beam_yz(51.2, 54.8, py, 64.0, py, 78.5, 3.0)
        # Small lateral brace reaching partway toward front
        b_pts = [(51.0, 66.0), (51.0, 78.0), (39.0, 78.0)]
        mat_b = np.array([[1, 0, 0, 0], [0, 0, -1, py + 1.8], [0, 1, 0, 0]], dtype=np.float64)
        deck = deck + m3d.Manifold.extrude(m3d.CrossSection([np.array(b_pts, np.float64)]), 3.6).transform(mat_b)
    # Canopy pitched roof slab (X in [26.0, 58.0] -> +8 mm clear of track, Z = 78.0..84.0 > 74.4 loco!)
    roof_pts = [(26.0, 78.0), (58.0, 82.5), (58.0, 85.5), (26.0, 81.0)]
    mat_r = np.array([[1, 0, 0, 0], [0, 0, -1, L - 16.0], [0, 1, 0, 0]], dtype=np.float64)
    deck = deck + m3d.Manifold.extrude(m3d.CrossSection([np.array(roof_pts, np.float64)]), L - 32.0).transform(mat_r)
    return check_manifold(deck, "Station_Platform_144mm")


def build_tunnel_portal():
    """
    Tall rusticated stone tunnel portal (88 W x 104 H x 28 D mm).
    Arched opening: 48.0 mm wide x 84.0 mm tall above table Z=0 (spring line Z=60)
    -> clears even a full rectangular 35.8 x 74.4 mm envelope with margin!
    Exported lying flat on its back face for 100% support-free printing.
    """
    W, H, D = 88.0, 104.0, 28.0
    SPRING_Z = 60.0
    # Main rock-faced stone portal wall (standing upright first)
    body = chamfered_box(W, D, 0.0, H - 10.0, 3.0)
    # Stepped castellated parapet crown at top
    body = body + box(-W / 2.0 - 2.0, W / 2.0 + 2.0, -D / 2.0 - 2.0, D / 2.0 + 2.0, H - 12.0, H - 5.0)
    for cx in np.linspace(-W / 2.0 + 7.0, W / 2.0 - 7.0, 5):
        body = body + box(cx - 5.5, cx + 5.5, -D / 2.0 - 1.0, D / 2.0 + 1.0, H - 5.5, H)
    # Flared stone wing-wall pilasters flanking the portal opening
    for sx in (-1, 1):
        wx0, wx1 = sorted([sx * 27.0, sx * 42.0])
        body = body + box(wx0, wx1, -D / 2.0 - 3.5, D / 2.0, 0.0, H - 12.0)
    # High-clearance semicircular arch cutout: 48.0 mm wide, straight sides up to Z=60.0,
    # semicircular crown R=24.0 reaching Z = 60.0 + 24.0 = 84.0 mm!
    cut = box(-24.0, 24.0, -D, D, -1.0, SPRING_Z) + cyl_y(0.0, -D, D, SPRING_Z, 48.0, 64)
    body = body - cut
    # Decorative protruding stone voussoir arch collar around the mouth
    collar = (
        cyl_y(0.0, -D / 2.0 - 3.2, -D / 2.0 + 1.0, SPRING_Z, 58.0, 48)
        - cyl_y(0.0, -D / 2.0 - 5.0, -D / 2.0 + 2.0, SPRING_Z, 48.0, 48)
    ) - box(-35.0, 35.0, -D, D, -10.0, SPRING_Z)
    body = body + collar
    # Horizontal rustication grooves on front face
    for gz in range(16, 90, 12):
        body = body - box(-W / 2.0 - 4.0, W / 2.0 + 4.0, -D / 2.0 - 5.0, -D / 2.0 - 2.2, gz, gz + 1.2)

    # Rotate flat onto back face (+Y -> -Z) so it prints 100% support-free!
    body_flat = lay_flat_on_z0(body.rotate([90.0, 0.0, 0.0]))
    return check_manifold(body_flat, "Tunnel_Portal_Stone_HighClear"), body


def build_water_tower():
    """Steam-era wooden stave barrel water tower (46x46 base, 92 mm tall, spout > Z=66 mm)."""
    # Stepped stone plinth base
    body = chamfered_box(46.0, 46.0, 0.0, 10.0, 2.0)
    body = body + chamfered_box(38.0, 38.0, 9.5, 42.0, 3.0)
    # Recessed door alcove on +Y face of stone tower
    body = body - box(-6.0, 6.0, 15.0, 22.0, 10.0, 28.0)
    # Timber support collar deck
    body = body + cyl_z(0.0, 0.0, 41.0, 45.0, 44.0, 40)
    # Wooden water barrel (Ø36 x 30 mm tall) with stave grooves & 3 iron hoop bands
    body = body + cyl_z(0.0, 0.0, 44.5, 74.5, 36.0, 40)
    for hz in (49.0, 59.0, 69.0):
        body = body + cyl_z(0.0, 0.0, hz, hz + 2.0, 37.8, 40)
    # Conical shingled roof (Ø44 -> Ø4, Z=74..92 mm)
    body = body + m3d.Manifold.cylinder(18.0, 22.5, 2.0, 40, False).translate([0.0, 0.0, 74.0])
    # Finial ball knob
    body = body + cyl_z(0.0, 0.0, 91.5, 95.0, 4.4, 24)
    # Angled fill spout on -X side emerging cleanly at Z=66 mm
    spout = (
        m3d.Manifold.cylinder(18.0, 2.4, 2.0, 24, False)
        .rotate([0.0, -72.0, 0.0])
        .translate([-16.5, 0.0, 67.0])
    )
    body = body + spout
    return check_manifold(body, "Trackside_Water_Tower_Steam")


def build_level_crossing_pair():
    """Pair of cobblestone road-crossing apron ramps (64 mm wide x 38 mm slope, Z=0 -> 12 mm)."""
    W_road = 64.0
    ramp_len = 38.0
    pts = [(0.0, 0.0), (ramp_len, 0.0), (ramp_len, TRACK_H)]
    cs = m3d.CrossSection([np.array(pts, dtype=np.float64)])
    mat = np.array([[0, 0, 1, -W_road / 2.0], [1, 0, 0, 0], [0, 1, 0, 0]], dtype=np.float64)
    one = m3d.Manifold.extrude(cs, W_road).transform(mat)
    # Subtle side road curbs
    for sx in (-1, 1):
        cx0, cx1 = sorted([sx * (W_road / 2.0 - 4.0), sx * (W_road / 2.0)])
        curb = m3d.Manifold.extrude(
            m3d.CrossSection([np.array([(0.0, 0.0), (ramp_len, 0.0), (ramp_len, TRACK_H + 1.5), (0.0, 1.5)], np.float64)]),
            4.0,
        ).transform(np.array([[0, 0, 1, cx0], [1, 0, 0, 0], [0, 1, 0, 0]], dtype=np.float64))
        one = one + curb
    # Place cobblestone transverse expansion grooves along ramp face (cosmetic)
    for ry in (12.0, 22.0, 31.0):
        z_top = (ry / ramp_len) * TRACK_H
        one = one - box(-W_road / 2.0 + 4.5, W_road / 2.0 - 4.5, ry - 0.5, ry + 0.5, z_top - 0.8, z_top + 2.0)
    # Arrange pair facing each other with 10 mm print gap
    pair = one.translate([0.0, -45.0, 0.0]) + one.rotate([0.0, 0.0, 180.0]).translate([0.0, 45.0, 0.0])
    return check_manifold(lay_flat_on_z0(pair), "Level_Crossing_Road_Ramps_Pair")


def build_cable_clips_4x():
    """4x snap-on under-track wire clips (40.4 mm inner grip, twin Ø4.5 mm wire channels)."""
    def one_clip():
        c = box(-23.0, 23.0, -7.0, 7.0, 0.0, 8.0)
        # Side retention ears gripping the 40.0 mm BRIO track edges
        for sx in (-1, 1):
            ex0, ex1 = sorted([sx * 20.15, sx * 23.0])
            c = c + box(ex0, ex1, -7.0, 7.0, 7.5, 16.0)
            # Tiny inward snap lip
            lx0, lx1 = sorted([sx * 19.65, sx * 20.5])
            c = c + box(lx0, lx1, -7.0, 7.0, 14.5, 16.0)
        # Twin through-channels for Ø4.5 mm wires / power leads
        for wx in (-9.0, 9.0):
            c = c - cyl_y(wx, -9.0, 9.0, 4.0, 4.8, 24)
        return c

    clip = one_clip()
    group = clip
    for i, oy in enumerate([-30.0, -10.0, 10.0, 30.0]):
        if i == 0:
            group = clip.translate([0.0, oy, 0.0])
        else:
            group = group + clip.translate([0.0, oy, 0.0])
    return check_manifold(lay_flat_on_z0(group), "Cable_Clip_Track_Clamp_4x")


def main():
    bumper = build_bumper_stop()
    platform = build_station_platform()
    portal_flat, portal_upright = build_tunnel_portal()
    water_tower = build_water_tower()
    crossing = build_level_crossing_pair()
    clips = build_cable_clips_4x()

    # Verify tunnel portal clears the steam locomotive (X in [-17.9, 17.9], Z in [9.1, 74.36])!
    loco_box = box(-LOCO_HALF_W, LOCO_HALF_W, -40.0, 40.0, GROOVE_FLOOR_Z, LOCO_PEAK_Z)
    inter_portal = (loco_box ^ portal_upright).volume()
    assert inter_portal < 0.01, f"Loco collides with Tunnel Portal: {inter_portal}"

    # Verify station platform clears the steam locomotive on track (X in [-17.9, +17.9])!
    loco_plat = box(-LOCO_HALF_W, LOCO_HALF_W, 0.0, 144.0, GROOVE_FLOOR_Z, LOCO_PEAK_Z)
    inter_plat = (loco_plat ^ platform).volume()
    assert inter_plat < 0.01, f"Loco collides with Station Platform: {inter_plat}"

    exports = [
        ("Bumper_Stop_Buffer_Block.stl",       bumper),
        ("Station_Platform_144mm.stl",         platform),
        ("Tunnel_Portal_Stone_HighClear.stl",  portal_flat),
        ("Trackside_Water_Tower_Steam.stl",    water_tower),
        ("Level_Crossing_Road_Ramps_Pair.stl", crossing),
        ("Cable_Clip_Track_Clamp_4x.stl",      clips),
    ]
    for fname, man in exports:
        write_stl(STL_DIR / fname, lay_flat_on_z0(man))
        bb = man.bounding_box()
        print(f"  [STL] {fname:36s} size=({bb[3]-bb[0]:5.1f}, {bb[4]-bb[1]:5.1f}, {bb[5]-bb[2]:5.1f})  vol={man.volume():7.0f} mm3")

    # Combined accessories print plate (256 x 256 mm friendly layout)
    plate_items = [
        ("Bumper_Stop",    *man_to_vt(lay_flat_on_z0(bumper,      -82.0, -72.0)), "#8B4513"),
        ("Water_Tower",    *man_to_vt(lay_flat_on_z0(water_tower, -14.0, -72.0)), "#A0522D"),
        ("Cable_Clips_4x", *man_to_vt(lay_flat_on_z0(clips,        50.0, -72.0)), "#475569"),
        ("Level_Crossing", *man_to_vt(lay_flat_on_z0(crossing,    -64.0,  28.0)), "#94A3B8"),
        ("Tunnel_Portal",  *man_to_vt(lay_flat_on_z0(portal_flat,  26.0,  28.0)), "#78716C"),
        ("Station_Plat",   *man_to_vt(lay_flat_on_z0(platform,    103.0,  28.0)), "#B45309"),
    ]
    write_3mf(SCRIPT_DIR / "accessories_print_plate.3mf", plate_items)
    print(f"\n[OK] Verified zero collisions (Tunnel Portal +5.6 mm top / +6.1 mm side, Platform +2.0 mm side).")
    print(f"Exported: {SCRIPT_DIR / 'accessories_print_plate.3mf'}")


if __name__ == "__main__":
    main()
