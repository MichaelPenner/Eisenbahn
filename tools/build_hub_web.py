#!/usr/bin/env python3
"""
Offline Web Asset Bundler for the Smart Railway Charging Track Hub
(Waveshare ESP32-C6-LCD-1.47 LittleFS image).

Copies index.html, styles.css, and js/*.js into hub/data/ as gzip-9 (.gz) files.
Strips external Google Fonts links from the bundled index.html.gz so Starter Kits
load instantaneously 100% offline in Setup-AP mode.

Usage:
    py -3 tools/build_hub_web.py
"""

import gzip
import pathlib
import re
import shutil

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "hub" / "data"
MAX_TOTAL_GZ_BYTES = 310 * 1024  # 310 KB budget inside 320 KB Dual-OTA LittleFS


def strip_external_fonts(html: str) -> str:
    """Remove Google Fonts preconnect & stylesheet links for instant offline loads."""
    # Remove <link ... fonts.googleapis.com ... /> and fonts.gstatic.com
    pattern = re.compile(
        r"\s*<link\b[^>]*href=[\"']https?://fonts\.(?:googleapis|gstatic)\.com[^\"']*[\"'][^>]*>\s*",
        re.IGNORECASE | re.DOTALL,
    )
    cleaned = pattern.sub("\n", html)
    return cleaned


def write_gz(src_bytes: bytes, dst_path: pathlib.Path) -> tuple[int, int]:
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    compressed = gzip.compress(src_bytes, compresslevel=9, mtime=0)
    dst_path.write_bytes(compressed)
    return len(src_bytes), len(compressed)


def main() -> None:
    if OUT_DIR.exists():
        # Only remove web asset targets so optional user files aren't lost
        for item in ("index.html.gz", "styles.css.gz", "manifest.webmanifest.gz", "icon-192.png", "js"):
            p = OUT_DIR / item
            if p.is_dir():
                shutil.rmtree(p)
            elif p.exists():
                p.unlink()
    else:
        OUT_DIR.mkdir(parents=True, exist_ok=True)

    results = []

    # 1. index.html (with Google Fonts stripped for offline AP mode)
    html_raw = (ROOT / "index.html").read_text(encoding="utf-8")
    html_offline = strip_external_fonts(html_raw)
    assert "fonts.googleapis.com" not in html_offline, "Google Fonts link remained in index.html!"
    assert "fonts.gstatic.com" not in html_offline, "fonts.gstatic.com link remained in index.html!"
    raw_sz, gz_sz = write_gz(html_offline.encode("utf-8"), OUT_DIR / "index.html.gz")
    results.append(("index.html", raw_sz, gz_sz))

    # 2. styles.css
    css_bytes = (ROOT / "styles.css").read_bytes()
    raw_sz, gz_sz = write_gz(css_bytes, OUT_DIR / "styles.css.gz")
    results.append(("styles.css", raw_sz, gz_sz))

    # 2b. PWA manifest (gzipped) + icon (raw PNG)
    manifest_path = ROOT / "manifest.webmanifest"
    if manifest_path.exists():
        m_bytes = manifest_path.read_bytes()
        m_raw, m_gz = write_gz(m_bytes, OUT_DIR / "manifest.webmanifest.gz")
        results.append(("manifest.webmanifest", m_raw, m_gz))
    icon_path = ROOT / "icon-192.png"
    if icon_path.exists():
        i_bytes = icon_path.read_bytes()
        (OUT_DIR / "icon-192.png").write_bytes(i_bytes)
        results.append(("icon-192.png", len(i_bytes), len(i_bytes)))

    # 3. js/*.js
    js_dir = ROOT / "js"
    for js_file in sorted(js_dir.glob("*.js")):
        raw_bytes = js_file.read_bytes()
        rel = js_file.relative_to(ROOT)
        dst = OUT_DIR / f"{rel.as_posix()}.gz"
        raw_sz, gz_sz = write_gz(raw_bytes, dst)
        results.append((rel.as_posix(), raw_sz, gz_sz))

    total_raw = sum(r[1] for r in results)
    total_gz = sum(r[2] for r in results)

    print("=== Smart Railway Hub Offline Web Bundle ===")
    print(f"{'File':<28} {'Raw':>10} {'Gzip':>10} {'Ratio':>8}")
    print("-" * 60)
    for name, raw_b, gz_b in results:
        ratio = (gz_b / raw_b * 100.0) if raw_b else 0.0
        print(f"{name:<28} {raw_b:>9,}B {gz_b:>9,}B {ratio:>7.1f}%")
    print("-" * 60)
    print(f"{'TOTAL':<28} {total_raw:>9,}B {total_gz:>9,}B {(total_gz / total_raw * 100.0):>7.1f}%")
    print(f"Output directory: {OUT_DIR}")

    assert total_gz < MAX_TOTAL_GZ_BYTES, (
        f"Bundle exceeds budget: {total_gz:,}B >= {MAX_TOTAL_GZ_BYTES:,}B"
    )
    print(f"Budget check PASS ({total_gz / 1024:.1f} KB / {MAX_TOTAL_GZ_BYTES / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
