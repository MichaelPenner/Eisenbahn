"""
Smart Railway Control Center - Straight Tracks with 25 mm Mid-Print NFC Cutouts

Reads cad/Tracks/Basic/straights.stl READ-ONLY (keeps the original straights.stl untouched!)
and adds an internal Ø26.0 mm x 0.80 mm circular pocket (Z = 7.60..8.40 mm) centered in
each straight track's body (excluding the 18 mm male peg).

Why Z = 7.60..8.40 mm?
  - Standard NTAG213/215 circular stickers are Ø25 mm (wider than the 19 mm strip between
    the wheel grooves centered at X = +/-12.85 mm).
  - Placing the pocket at Z = 7.60..8.40 mm leaves 0.70 mm of solid plastic below the
    wheel groove floor (Z = 9.10 mm) and puts the tag ~9.5 mm from the Wagon 2 RC522 antenna.

Bambu Studio Pause Setting (0.20 mm layer height):
  - Pause at Z = 8.40 mm (Layer 42) — stick Ø25 mm NTAG213 ADHESIVE SIDE DOWN in pocket,
    then resume print!

Exports (all in cad/Tracks/Basic/):
  - straights_nfc_25mm.stl             (both short + long straights in original layout)
  - straight_short_108mm_nfc_25mm.stl  (individually centered at X=0, Y=0, Z=0)
  - straight_long_216mm_nfc_25mm.stl   (individually centered at X=0, Y=0, Z=0)

Run with:
    py -3 cad/Tracks/Basic/generate_nfc_straights_cad.py
"""

import math
import pathlib
import struct
import numpy as np
import manifold3d as m3d

BASIC_DIR = pathlib.Path(__file__).resolve().parent
IN_STL = BASIC_DIR / "straights.stl"
OUT_COMBINED = BASIC_DIR / "straights_nfc_25mm.stl"
OUT_SHORT = BASIC_DIR / "straight_short_108mm_nfc_25mm.stl"
OUT_LONG = BASIC_DIR / "straight_long_216mm_nfc_25mm.stl"

POCKET_D = 26.0
POCKET_Z0 = 7.60
POCKET_Z1 = 8.40
POCKET_H = POCKET_Z1 - POCKET_Z0
EXPECTED_VOL = math.pi * (POCKET_D / 2.0) ** 2 * POCKET_H


def load_stl_manifold(path: pathlib.Path) -> m3d.Manifold:
    with open(path, "rb") as f:
        f.read(80)
        n = struct.unpack("<I", f.read(4))[0]
        rec = np.fromfile(f, dtype=np.dtype([("n", "<f4", (3,)), ("v", "<f4", (3, 3)), ("a", "<u2")]), count=n)
    pts = rec["v"].reshape(-1, 3)
    uniq, inv = np.unique(np.round(pts, 4), axis=0, return_inverse=True)
    tris = inv.reshape(-1, 3).astype(np.uint32)
    return m3d.Manifold(m3d.Mesh(vert_properties=uniq.astype(np.float32), tri_verts=tris))


def write_stl(path: pathlib.Path, manifold: m3d.Manifold, header_text: str):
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


def detect_body_center_y(shell: m3d.Manifold) -> tuple[float, float, str]:
    """Detect which end is the 18 mm male peg and return (cx, body_center_y, peg_end)."""
    bb = shell.bounding_box()
    cx = 0.5 * (bb[0] + bb[3])
    y0, y1 = bb[1], bb[4]

    # Probe cross-section width 4 mm inside each Y extremity
    def probe_width(yp):
        b = m3d.Manifold.cube([42.0, 1.0, 12.0], False).translate([cx - 21.0, yp - 0.5, 0.0])
        ov = shell ^ b
        if ov.volume() <= 0.1:
            return 0.0
        obb = ov.bounding_box()
        return obb[3] - obb[0]

    w_min = probe_width(y0 + 4.0)
    w_max = probe_width(y1 - 4.0)

    if w_min < 20.0 and w_max > 30.0:
        # Male peg at y_min (length ~18 mm)
        body_cy = 0.5 * ((y0 + 18.0) + y1)
        peg_end = "-Y"
    elif w_max < 20.0 and w_min > 30.0:
        # Male peg at y_max (length ~18 mm)
        body_cy = 0.5 * (y0 + (y1 - 18.0))
        peg_end = "+Y"
    else:
        body_cy = 0.5 * (y0 + y1)
        peg_end = "unknown"

    return cx, body_cy, peg_end


def cut_and_verify(shell: m3d.Manifold, label: str) -> m3d.Manifold:
    cx, cy, peg_end = detect_body_center_y(shell)
    pocket = m3d.Manifold.cylinder(POCKET_H, POCKET_D / 2.0, POCKET_D / 2.0, 64, False).translate(
        [cx, cy, POCKET_Z0]
    )
    vol_before = shell.volume()
    result = shell - pocket
    vol_after = result.volume()
    removed = vol_before - vol_after

    assert result.status() == m3d.Error.NoError, f"{label}: manifold error {result.status().name}"
    assert abs(removed - EXPECTED_VOL) < 1.5, (
        f"{label}: unexpected removed volume {removed:.2f} vs {EXPECTED_VOL:.2f} mm^3"
    )

    # Verify solid plastic remains above pocket (below Z=9.10 groove floor) & below pocket (above Z=0)
    roof_probe = m3d.Manifold.cube([26.0, 26.0, 0.50], False).translate([cx - 13.0, cy - 13.0, 8.50])
    floor_probe = m3d.Manifold.cube([26.0, 26.0, 1.00], False).translate([cx - 13.0, cy - 13.0, 0.05])
    assert abs((result ^ roof_probe).volume() - roof_probe.volume()) < 0.05, f"{label}: roof breached!"
    assert abs((result ^ floor_probe).volume() - floor_probe.volume()) < 0.05, f"{label}: floor breached!"

    bb = result.bounding_box()
    print(
        f"  {label:14s}: peg={peg_end} center=({cx:.2f}, {cy:.2f}) "
        f"size=({bb[3]-bb[0]:.1f}x{bb[4]-bb[1]:.1f}x{bb[5]-bb[2]:.1f}) "
        f"removed={removed:.2f} mm^3 (expected {EXPECTED_VOL:.2f}) [PASS]"
    )
    return result


def center_at_origin(man: m3d.Manifold) -> m3d.Manifold:
    bb = man.bounding_box()
    return man.translate([-(bb[0] + bb[3]) / 2.0, -(bb[1] + bb[4]) / 2.0, -bb[2]])


def main():
    assert IN_STL.exists(), f"Missing original {IN_STL}"
    combined_orig = load_stl_manifold(IN_STL)
    shells = sorted(combined_orig.decompose(), key=lambda s: s.volume())
    assert len(shells) == 2, f"Expected 2 shells in straights.stl, got {len(shells)}"

    print(f"Cutting Ø{POCKET_D:.1f} x {POCKET_H:.2f} mm NFC pockets at Z={POCKET_Z0:.2f}..{POCKET_Z1:.2f} mm:")
    short_nfc = cut_and_verify(shells[0], "short_108mm")
    long_nfc = cut_and_verify(shells[1], "long_216mm")

    combined_nfc = short_nfc + long_nfc
    assert combined_nfc.status() == m3d.Error.NoError

    write_stl(OUT_COMBINED, combined_nfc, "BRIO Straights with 25mm NFC Pause Cutouts (Z=7.6-8.4mm)")
    write_stl(OUT_SHORT, center_at_origin(short_nfc), "BRIO Straight 108mm with 25mm NFC Cutout")
    write_stl(OUT_LONG, center_at_origin(long_nfc), "BRIO Straight 216mm with 25mm NFC Cutout")

    print(f"Original untouched: {IN_STL.name}")
    print(f"Exported: {OUT_COMBINED.name}, {OUT_SHORT.name}, {OUT_LONG.name}")
    print("Bambu Studio pause: Z = 8.40 mm (Layer 42 at 0.20 mm layer height)")


if __name__ == "__main__":
    main()
