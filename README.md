# Smart BRIO Railway Control Center (`Eisenbahn`)

An open-source, 3D-printable, **BRIO-compatible smart wooden railway** combining a **2-wagon ESP32-C6 steam locomotive** (with ultrasonic steam, I2S sound, LED headlights/firebox, RFID reader, and pogo-pin charging), a **Smart Charging Track Hub** (`Waveshare ESP32-C6-LCD-1.47`) hosting an offline **3D/2D Web Stellwerk PWA**, motorized **switches (`Weiche`), gates (`Schranke`), stealth castle gate (`Burgtor`)**, and optional **Home Assistant / ESPHome** integration.

![Smart Railway Ecosystem Architecture](docs/images/system_architecture.svg)

---

## Highlights

- **100% BRIO-Compatible (`40.0 × 12.0 mm`):** Parametric CAD generators built with Python + `manifold3d`, producing watertight single-shell STLs and pre-arranged `256 × 256 mm` `.3mf` print plates.
- **2-Wagon Steam Locomotive (`lok-1`):**
  - **Wagon 1 (Locomotive):** N20 dual-shaft gearmotor (`DRV8833` slow decay), TPU traction tires, `22.88 mL` watertight boiler tank with Seeed Grove ultrasonic atomizer, and 3× WS2812B LEDs (2 front headlights + flickering cab firebox).
  - **Wagon 2 (Coal Tender):** Seeed Studio XIAO ESP32-C6, 18650 Li-Ion + TP4056 USB-C charger, 3× flanged pogo pins (bidirectional `GND / +5V / GND`), XFW-ETLIVE RC522 Mini RFID reader, and MAX98357A I2S amp + 8Ω cavity speaker.
- **Standalone Smart Charging Track Hub (`v4`):**
  - Embedded `Waveshare ESP32-C6-LCD-1.47` (`172×320` IPS LVGL dashboard with Setup QR code, live `mA/V` telemetry, fleet view, and fault overlays).
  - Protected `5V` copper rail (`1.5 A` PTC polyfuse + High-Side MOSFET switch + `INA219` short-circuit trip) and embedded `Ø25 mm` NTAG213 tag under a flush insulating cap.
  - Serves the entire **offline Web Stellwerk PWA** gzipped from LittleFS at `http://eisenbahn.local` — **no Home Assistant required**, while remaining **100% parallel-compatible** with Home Assistant!
- **Symmetric Universal `12.0°` Elevated Climb & Descent System (v2):** 3-segment `R = 650 mm` transition ramps with `+4.79 mm` locomotive chimney clearance. Symmetric `25 mm` leads & pockets on both ends let the **exact same printed track plate work both UP and DOWN** (just pitch `-12°` for descent — only `2` print plates printed `2×`!), plus clip-on castle railings.
- **Motorized Track Expansion:** SG90 + WLED left/right switches (`Weiche`), track-closing railway gate (`Gleisschranke`), hidden right-tower motorized castle gate (`Burgtor`), and `Klappbrücke` reed safety sensor.
- **Zero-Touch Pairing & Wireless OTA:** Place a fresh train on the charging track, tap **Zug koppeln**, and 3× `5V` rail pulses trigger ESP-NOW Wi-Fi onboarding. Update everything wirelessly via OTA thereafter.

---

## Documentation & Illustrated Tutorials

| Guide | What's Inside |
| :--- | :--- |
| **[First Steps & Setup Tutorial](docs/GETTING_STARTED.md)** | Illustrated 5-step quick start, Hub vs. Home Assistant paths, flashing commands, and zero-touch pairing |
| **[3D Printing & Assembly Guide](docs/PRINTING_GUIDE.md)** | Illustrated 5-phase print roadmap, filament settings, mid-print NFC pause guide, climb polarity diagram & every `.3mf` plate |
| **[Electrical Setup & Pinouts](docs/ELECTRICAL_SETUP.md)** | Complete SVG wiring diagrams, master pinout tables, BOMs & pre-power-on safety checklist |
| **[Pairing Protocol & Consumer PWA](docs/PAIRING_PROTOCOL.md)** | 5V-rail pulse handshake, ESP-NOW packet structs & mobile PWA install flow |
| **[CAD Library & Clearance Audit](cad/README.md)** | Full locomotive clearance measurements, Elevated Climb BOM, Burgtor & Charging Track v4 specs |
| **[Charging Track Hub Firmware](hub/README.md)** | PlatformIO architecture, LVGL screens & LittleFS web bundling |
| **[Wireless OTA Updates](ota.md)** | Dual-OTA Hub partition layout, `espota` CLI, Web-UI OTA & ESPHome wireless updates |

---

## Repository Structure

```text
Eisenbahn/
├── index.html, styles.css, js/     # Offline Web Stellwerk PWA (3D/2D editor, FPV, dispatcher, hardware sync)
├── manifest.webmanifest, icon-192.png
├── tools/build_hub_web.py          # Minifies & gzips Web App into hub/data/ for LittleFS
├── hub/                            # Charging Track Hub firmware (PlatformIO, ESP32-C6-LCD-1.47, LVGL, INA219)
├── esphome/                        # ESPHome configs (lok_1, weiche_1, schranke_1, burgtor_1, klappbruecke)
│   └── secrets.yaml.example        # Copy to esphome/secrets.yaml before flashing
├── docs/                           # Illustrated guides, tutorials & SVG wiring/architecture diagrams
│   └── images/
├── cad/                            # Parametric Python generators, watertight STLs & 256×256 mm .3mf plates
│   ├── Tracks/
│   │   ├── Basic/                  # Straights (+ mid-print NFC 25 mm), curves, criss-cross, Thin_Tracks.3mf
│   │   ├── Elevated_Climb_System/  # Symmetric universal v2 (14 unique STLs, 2 plates ×2 + full-loop assembly)
│   │   ├── Smart_Motorized/        # Charging_Track (v4), Weiche (L/R), Schranke
│   │   ├── Themed_Tracks/          # Alpine Viaduct, Steel Truss, Timber Trestle, Burg (+ Motorized_Burgtor)
│   │   └── Realistic Tracks/       # Railroad_Basic_Set.3mf
│   ├── Track_Accessories/          # Bumper stop, station platform, tunnel portal, water tower, cable clips
│   └── Trains/                     # Locomotive (W1+W2), Cargo_Trailer_Wagon (W3), Spare_Parts
├── ota.md                          # Wireless OTA update guide
└── README.md
```

---

## Quick Start Commands

### 1. Build & Flash Charging Track Hub (`Waveshare ESP32-C6-LCD-1.47`)
```powershell
py -3 tools/build_hub_web.py
pio run -d hub -t uploadfs
pio run -d hub -t upload
```

### 2. Flash ESPHome Nodes (Locomotive & Accessories)
```powershell
Copy-Item esphome/secrets.yaml.example esphome/secrets.yaml
# Edit esphome/secrets.yaml with your Wi-Fi & keys, then:
esphome run esphome/lok_1.yaml
esphome run esphome/weiche_1.yaml
esphome run esphome/schranke_1.yaml
esphome run esphome/burgtor_1.yaml
esphome run esphome/klappbruecke.yaml
```

### 3. Regenerate Any Parametric CAD Set
```powershell
py -3 cad/Trains/Locomotive/generate_locomotive_chassis.py
py -3 cad/Trains/Cargo_Trailer_Wagon/generate_cargo_wagon_cad.py
py -3 cad/Tracks/Basic/generate_nfc_straights_cad.py
py -3 cad/Tracks/Elevated_Climb_System/generate_climb_system_cad.py
py -3 cad/Tracks/Smart_Motorized/Charging_Track/generate_charging_track_cad.py
py -3 cad/Tracks/Smart_Motorized/Weiche/generate_weiche_cad.py
py -3 cad/Tracks/Smart_Motorized/Schranke/generate_schranke_cad.py
py -3 cad/Tracks/Themed_Tracks/generate_themed_tracks_cad.py
py -3 cad/Tracks/Themed_Tracks/Burg/Motorized_Burgtor/generate_burgtor_motorized_cad.py
py -3 cad/Track_Accessories/generate_accessories_cad.py
```

---

## Safety Note

Always verify polarity and voltages before first power-up (see [docs/ELECTRICAL_SETUP.md](docs/ELECTRICAL_SETUP.md#8-pre-power-on-safety-checklist)):
- **RC522 Mini** is strictly **`3.3 V` only** (never `5 V` or raw Li-Ion!).
- **TP4056 USB-C** wake-up requires a **USB-A to USB-C cable** on first cell insert.
- Add a **`470 µF` (≥ 10 V)** capacitor across `5 V`/`GND` on all ESP8266 + SG90 nodes.
- Never commit `esphome/secrets.yaml` (already excluded by `.gitignore`).
