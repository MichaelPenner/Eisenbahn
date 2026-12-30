# Eisenbahn CAD Library & Elevated Climb System

Organized 3D-printable BRIO-compatible railway library (`40.0 × 12.0 mm` tracks, wheel grooves centered at `X = ±12.85 mm`, groove floor `2.90 mm` deep, flared `4.75 → 6.75 mm`).

---

## 1. Steam Locomotive Clearance Audit

Measured directly against the generated `Trains/Locomotive/locomotive_assembly_on_track.3mf` resting on standard BRIO track (`Z_table = 0.00 mm`, `Z_groove = 9.10 mm`, `Z_wood_top = 12.00 mm`):

| Measurement | Value | Notes |
| --- | ---: | --- |
| **Locomotive (W1) peak height** | **`74.36 mm`** | `W1_Loko_Chimney_Piezo_Cap` with seated Ø28.32 mm TPU traction tires (`74.20 mm` bare rim) |
| **Locomotive (W1) max width** | **`35.80 mm`** | `X ∈ [-17.90, +17.90]` |
| **Coal Tender (W2) peak height** | `61.56 mm` | Coal insert peak; width `35.00 mm` |
| **W2 pogo pin ground clearance** | **`+1.53 mm`** | Tip `Z = 13.53 mm`, `9.5 mm` ahead of front axle (`WB = 61.0 mm`) |
| **W1/W2 chassis belly clearance** | `+4.50 mm` | `Z = 16.50 mm` above table |
| **W1 rigid 3-axle wheelbase** | `51.5 mm` | Axles at `Y = 38.0, 65.5, 89.5` (`27.5 + 24.0 mm`); mid-wheel bore play `0.375 mm` |
| **Buffer centerline height** | `21.50 mm` | Matches `Bumper_Stop_Buffer_Block.stl` |

### Under-Bridge & Portal Clearance Results

| Structure | Critical Height / Opening | Verdict vs. `35.8 × 74.36 mm` Loco |
| --- | --- | --- |
| **`pillar.3mf` (flat side, `-Y`)** | Underside `Z = 79.151 mm` (top `91.151 mm`) | **PASS** (`+4.79 mm` vertical margin) |
| **`pillar.3mf` (sloped ramp side, `+Y`)** | `-6.1155°` (`79.151 → 77.651 mm`, drops `<74.4 mm` ~30 mm past pillar) | **No crossing directly under sloped ramp** — pass trains under flat spans! |
| **`Elevated_Span_Straight_108mm.stl` / `..._216mm.stl`** | Underside `Z = 79.151 mm` | **PASS** (`+4.79 mm` margin, verified `0.000 mm³` collision) |
| **`Pillar_L5_79p2mm_Flat_Extension.stl`** | Flat shelf `Z = 79.151 mm` both sides | **PASS** (`+4.79 mm` margin) |
| **`Rocky_Pass_Bridge_Pillar.stl`** *(existing)* | Top shelf `Z = 65.0 mm` | **FAIL** (`-9.36 mm` too low for steam loco) |
| **`Alpine_Stone_Viaduct_Span_216mm.stl`** | Underside `Z = 79.151 mm` | **PASS** (`+4.79 mm` under span) |
| **`Steel_Truss_Bridge_Deck_216mm.stl`** | Underside `Z = 79.151 mm`; inside `45.0 W × 84.0 H mm` | **PASS** (UNDER `+4.79 mm` & THROUGH `+15.2 mm` interior headroom) |
| **`Timber_Trestle_Deck_144mm.stl`** | Underside `Z = 79.151 mm` | **PASS** (`+4.79 mm` under span) |
| **`Tunnel_Portal_Stone_HighClear.stl`** | Arch `48.0 W × 84.0 H mm` (spring line `Z = 60 mm`) | **PASS** (`+6.1 mm`/side, `+9.6 mm` crown, full rectangular box clears!) |
| **`Station_Platform_144mm.stl`** | Edge `X = +22.0 mm`, canopy `Z ≥ 78.0 mm` | **PASS** (`+2.0 mm` past track edge, `+3.6 mm` above loco chimney) |

---

## 2. `pillar.3mf` Analysis & Compact 12.0° Elevated Climb System

### Exact `pillar.3mf` Geometry
- Overall bounds: `40.00 × 40.00 × 91.151 mm` (3 watertight solids: `38×38` base `Z = 0..20`, `23×23` shaft `Z = 10..60`, flared `40×40` capital `Z = 60..79.151`, built-in `12.00 mm` BRIO track saddle `Z = 79.151..91.151`).
- **Flat bridge side (`-Y`)**: horizontal shelf at `Z = 79.151 mm`, female socket (`Ø12.53 mm` bore, `7.50 mm` neck).
- **Sloped ramp side (`+Y`)**: male peg (`Ø11.30 mm` head, `6.00 mm` neck) above a sloped support shelf at exact **`-6.1155°`** (`tan θ = -1.500 / 14.000`, grade **`-10.714%`**, `Z = 79.151 → 77.651 mm`).

### Compact 12.0° Climb (39% Shorter — 344.6 mm Saved!)
Shortened from `881.6 mm` (5 tracks, 4 pillars) to **`537.0 mm`** (**3 tracks, 2 intermediate pillars**), matching standard wooden BRIO ramps and your existing `ramps.stl` (`11.64°`):
- Smooth **`R = 650.0 mm`** vertical transition curves on Entry & Crest:
  - W1 3-axle mid-wheel sagitta: **`0.51 mm`** (absorbed by `0.375 mm` stub-axle bore play + `0.41 mm` proud TPU tires).
  - W2 front pogo-pin clearance: **`+1.01 mm`** remaining above rail top.
- **Built-in anti-slip traction grooves**: `0.40 mm` deep × `1.20 mm` wide transverse serrations spaced every `5.0 mm` across both wheel groove floors so TPU tires grip the `12.0°` slope cleanly.
- **Cohesive notch/cradle grappling across ALL pillars (`L1`, `L2`, `L3`)**: `Pillar_L1`, `Pillar_L2`, and `Pillar_L3` now ALL use the exact same symmetric twin outer locating tabs (`X = ±13.4 mm`, width `7.2 mm`) on both `-Y` and `+Y` sides — no integrated track piece, and **100% universal/reversible** for both Climb (`+12.0°`) and Descent (`-12.0°`, simply rotate 180° around Z)! Because the descent reverses male/female connectors (female socket on the upper end of sloped pillars), the older asymmetric center rib on `L1`/`L2` was replaced with twin outer tabs matching `L3`. (Original `pillar.3mf` is kept untouched on disk as reference.)
- **Universal straight mid-ramp (`Ramp_02`):** Both ends use twin outer underside locating pockets, so a single `Ramp_02_Mid_Straight_12deg.stl` works identically for both Climb and Descent (simply rotate 180° around Z). The duplicate `Descent_02_Mid_Straight_12deg.stl` export has been removed; print `2×` `Ramp_02_Mid_Straight_12deg.stl` (one is included directly on `descent_tracks_print_plate.3mf` as `Ramp_02_Mid_12deg_Universal`).
- **Complete Matching Descent Set (`Descent_01`, `03`, `04`, `05`):** Polarity-specific BRIO tongue-and-groove (Male peg / Female socket) counterparts for going back down from `Z_top = 91.151 mm` to ground (`Z_top = 12.000 mm`).

> **Why `Ramp_01/03` ≠ `Descent_03/01`:** Although their curved side silhouettes match when turned 180° horizontally, their **Male peg and Female socket are swapped** (`Ramp_01`: Ground Male / Sloped Female ↔ `Descent_03`: Sloped Male / Ground Female; `Ramp_03`: Sloped Male / Top Female ↔ `Descent_01`: Top Male / Sloped Female). Because standard BRIO loops chain `Male → Female`, turning `Ramp_03` around creates a `Female ↔ Female` clash against the elevated span. By contrast, `Pillar_L1`, `Pillar_L2`, `Pillar_L3`, and `Ramp_02_Mid_Straight_12deg.stl` are 100% universal and rotate 180° cleanly.
- **Detachable single-piece parapet railings (half `108 mm` & full `216 mm`):** `Elevated_Span_Straight_108mm.stl` and `Elevated_Span_Straight_216mm.stl` match standard BRIO half/full straight lengths (`straights.stl`) as bare flat tracks with underside locating pockets and flush cross-tie channels. Their matching Burg/castle parapet railings (`Elevated_Span_108mm_Railing.stl`, `Elevated_Span_216mm_Railing.stl`) each print as **one single watertight piece** with flush bottom cross-ties and gentle snap-retention nibs so you can print them in any accent color/material and snap them on only where needed.

### Bill of Materials (Ground → Elevated Span Climb & Matching Descent)

All files live in `Tracks/Elevated_Climb_System/stl/` (16 watertight single-shell STLs).

| Qty | File | Role & Slope | Print Orientation |
| :---: | --- | --- | --- |
| 1 | `Ramp_01_Entry_Bottom_0_to_12deg.stl` | Climb bottom: Ground (`Z_top = 12.0`) → `R = 650 mm` → `12.0°` (`38.38 mm`, run `206.4 mm`, Male bottom / Female top) | Upright on `Z = 0` (`0.12 mm` layers or variable layer height) |
| 2 | `Ramp_02_Mid_Straight_12deg.stl` | **Universal** straight `12.0°` mid-ramp (`1×` climb + `1×` descent — rotate 180°; `126.9 mm` slope len, `ΔZ = 26.38 mm`, symmetric twin outer pockets) | **Flat on `Z = 0` (100% support-free!)** |
| 0–1 | `Ramp_04_Mid_Curve_R182_45deg_R.stl` / `Ramp_05_..._L.stl` | Optional helical 45° ascending curve (`10.46°`, `ΔZ = +26.38 mm`, swaps for `Ramp_02`!) | Upright with tree support |
| 1 | `Ramp_03_Crest_Top_12_to_0deg.stl` | Climb top: `12.0°` (`64.77 mm`) → `R = 650 mm` → flat landing (`91.151 mm`, Male bottom / Female top) | Upright on `Z = 0` (`0.12 mm` layers) |
| 1 | `Descent_01_Crest_Top_0_to_12deg.stl` | Descent top: flat (`91.151 mm`) → `R = 650 mm` → `-12.0°` (`64.77 mm`, Male top / Female bottom) | Upright on `Z = 0` (`0.12 mm` layers) |
| 0–1 | `Descent_04_Mid_Curve_R182_45deg_R.stl` / `Descent_05_..._L.stl` | Optional helical 45° descending curve (`-10.46°`, `ΔZ = -26.38 mm`, swaps for universal `Ramp_02`!) | Upright with tree support |
| 1 | `Descent_03_Exit_Bottom_12_to_0deg.stl` | Descent bottom: `-12.0°` (`38.38 mm`) → `R = 650 mm` → Ground (`12.0 mm`, Male top / Female bottom) | Upright on `Z = 0` (`0.12 mm` layers) |
| 1–2 each | `Pillar_L1_26p4mm_Slope12deg.stl`, `Pillar_L2_52p8mm_Slope12deg.stl` | **Universal** sloped `12.0°` cradle pillars with smooth `R = 2.0 mm` rounded shafts & symmetric twin outer tabs (rotate 180° for descent!) | Upright on `Z = 0` (support-free) |
| 2+ | `Pillar_L3_79p2mm_Flat_Extension.stl` | Cohesive flat top & extension pillar (`Z_shelf = 79.151 mm`, symmetric twin-tab cradle both sides — replaces `pillar.3mf`!) | Upright on `Z = 0` (support-free) |
| 1+ | `Elevated_Span_Straight_108mm.stl` | Bare flat half-length `108 mm` elevated track (`Z_bot = 79.151 mm`) w/ end pockets & 2 flush tie channels | Flat on `Z = 0` (support-free) |
| 0–1+ | `Elevated_Span_108mm_Railing.stl` | Optional **single-piece** clip-on castle parapet railing for `108 mm` span (`3` merlons, `Z_bot = 79.151 mm`) | Flat on `Z = 0` (support-free) |
| 1+ | `Elevated_Span_Straight_216mm.stl` | Bare flat full-length `216 mm` elevated track (`Z_bot = 79.151 mm`) w/ end pockets & 4 flush tie channels | Flat on `Z = 0` (support-free) |
| 0–1+ | `Elevated_Span_216mm_Railing.stl` | Optional **single-piece** clip-on castle parapet railing for `216 mm` span (`8` merlons, `Z_bot = 79.151 mm`) | Flat on `Z = 0` (support-free) |

> **Upgrade Note:** If you already printed older asymmetric `Pillar_L1`/`Pillar_L2` pieces (with a wide center rib on the upper side), print the updated `climb_pillars_print_plate.3mf` for the descent — the old center rib would block the descent's upper female socket.

**Pre-arranged 256 × 256 mm plates:**
- `climb_pillars_print_plate.3mf` (universal `Pillar_L1`, `Pillar_L2`, `Pillar_L3`, + `Elevated_Span_108mm_Railing`, `Elevated_Span_216mm_Railing`)
- `climb_tracks_print_plate.3mf` (`Ramp_01`, `Ramp_02`, `Ramp_03`, bare `Elevated_Span_108mm`, bare `Elevated_Span_216mm`)
- `descent_tracks_print_plate.3mf` (`Descent_01`, universal `Ramp_02_Mid_12deg_Universal`, `Descent_03`, `152.0 × 225.9 mm`, `0.000 mm³` pairwise overlap)
- `climb_system_full_assembly.3mf` (full Climb → `Pillar_L3_Top` → `Elevated_Span_216mm` + `Railing` → `Pillar_L3_Mid` → `Elevated_Span_108mm` + `Railing` → `Pillar_L3_Flat_Ext` → full Descent + `Ground_Exit_144` + lower crossing track + 2 clearance gauges)

**Verified full-loop assembly collisions (`generate_climb_system_cad.py`):**
- `Ground_Approach ^ Ramp_01`, `Ramp_01 ^ Mid`, `Mid ^ Ramp_03`, `Ramp_03 ^ Span_216mm`, `Span_216mm ^ Span_108mm`: `0.000 mm³`
- `Ramp_03_Crest ^ Pillar_L3_Top`: `0.000 mm³`
- `Pillar_L1 ^ Ramp_01 / Ramp_02`, `Pillar_L2 ^ Ramp_02 / Ramp_03`: `0.000 mm³`
- `Span_216mm ^ Pillar_L3_Top / Mid`, `Span_216mm ^ Railing_216mm`, `Railing_216mm ^ Pillar_L3_Top / Mid`: `0.000 mm³`
- `Span_108mm ^ Pillar_L3_Mid / Ext`, `Span_108mm ^ Railing_108mm`, `Railing_108mm ^ Pillar_L3_Mid / Ext`: `0.000 mm³`
- `Span_108mm ^ Descent_01`, `Descent_01 ^ Pillar_L3_Ext`, `Descent_01 ^ Railing_108mm`: `0.000 mm³`
- `Pillar_L2_Desc ^ Descent_01 / Descent_02`, `Descent_01 ^ Descent_02`, `Descent_02 ^ Descent_03`: `0.000 mm³`
- `Pillar_L1_Desc ^ Descent_02 / Descent_03`, `Descent_03 ^ Ground_Exit`: `0.000 mm³`
- `Loco_Gauge_1 ^ Span_216mm / Railing_216mm / Pillar_L3_Top / Mid`, `Loco_Gauge_2 ^ Span_108mm / Railing_108mm / Pillar_L3_Mid / Ext`: `0.000 mm³` (`+4.79 mm` vertical headroom!)
- `Descent_01 Z_max = 91.151 mm`, `Descent_03 Z_min = 0.000 mm`

---

## 3. Stealth One-Sided Motorized `Burgtor` (ESP8266 + SG90 + WLED)

Folder: `Tracks/Themed_Tracks/Burg/Motorized_Burgtor/` — **100% invisible mechanism tucked completely inside the Right Tower of your original `Burgtor_Druckdatei.3mf` (zero bulky house on top, zero visible gears/wires!).**

- **Mechanics**: One-sided spiked iron lattice portcullis coupled via a slim right-edge tab to a vertical L-offset rack bar (`m = 1.44 mm`) and `24T` pinion (`Ø36.9 mm`, `54.3 mm` stroke in `~180°`) inside the Right Tower's existing `40 × 40 mm` hollow chamber.
  - **CLOSED**: bottom spikes at `Z = 24.5 mm` (blocks locomotive — `2095.6 mm³` intercept!).
  - **OPEN**: bottom spikes at `Z = 78.85 mm` (`+4.49 mm` above `74.36 mm` chimney!); top edge `Z = 124.85 mm` (strictly flush below the `125.0 mm` castle battlements!).
- **6 Watertight STLs (`stl/` + `burgtor_parts_print_plate.3mf`, zero repair warnings in Bambu Studio!)**:
  - `Burgtor_Castle_Body_Motorized.stl` — full genuine `511k`-tri castle with 3 tiny surgical Right Tower cuts (pass-through slot, lower rack floor pocket, rear USB cable notch).
  - `Burgtor_OneSide_Portcullis.stl` — spiked lattice gate with right-edge drive tab (prints flat, support-free).
  - `Burgtor_Side_Rack_Bar.stl` — vertical L-offset `m = 1.44 mm` rack bar (prints flat, support-free).
  - `Burgtor_Side_Pinion_Gear.stl` — `24T` pinion with recessed SG90 horn pocket & M2 screw hole.
  - `Burgtor_Tower_Drive_Frame.stl` — drop-in internal Right Tower cartridge (rack guide, SG90 mount, upper enclosed Wemos D1 Mini bay, 470 µF cap/buzzer room, 2× window-aligned WS2812B mounts).
  - `Burgtor_Tower_Roof_Cap.stl` — removable `39.4 × 39.4 mm` flagstone roof hatch hiding the ESP8266 cleanly.
- **Full Watertight Assemblies**: `burgtor_assembly_open.3mf` & `burgtor_assembly_closed.3mf` (genuine intact castle body — zero decimation).
- **ESPHome Firmware**:
  - `esphome/burgtor_1.yaml` + `esphome/common/burgtor_base.yaml`
  - Pinout (Wemos D1 Mini): `D5` (GPIO14) → SG90/MG90S Servo, `RX` (GPIO3) → 2× WS2812B tower window LEDs (DMA), `D7` (GPIO13) → optional buzzer (horn).
  - HA Entities: `cover.burgtor_1_gate`, `switch.burgtor_1_crossing` (`ON = ZU`, `OFF = AUF`, natively wired into `js/hardware.js`!), `light.burgtor_1_wled_torches`, `number.burgtor_1_open_position` / `closed_position`, `switch.burgtor_1_horn_sound`.
  - In the Stellwerk Editor, add it as a `crossing` tile with ESPHome URL `http://burgtor-1.local` (or HA Entity `cover.burgtor_1_gate`).

---

## 4. Organized CAD Folder Map

```text
cad/
├── README.md
├── Tracks/
│   ├── Basic/                         # straights, straights_nfc_25mm (+ 108mm/216mm NFC), curves, criss_cross, wobbly_straight, ramps, Thin_Tracks.3mf
│   ├── Realistic Tracks/              # Railroad_Basic_Set.3mf
│   ├── Elevated_Climb_System/         # 12° climb & descent generator, 16 unique STLs (incl. 108/216mm spans + railings), 4x 3MF plates/full-loop assembly
│   ├── Smart_Motorized/
│   │   ├── Charging_Track/            # v3: Charging_Track.stl (shifted pad + embedded 1.47" LCD), Bottom_Cover.stl, Assembly/Print_Plate 3MFs + v2_legacy.stl
│   │   ├── Schranke/                  # v2: Drive Cabinet (Schrankenantrieb) + thick opaque Weiche-style Ampel, 3MFs, generator, stl/ (9 STLs)
│   │   └── Weiche/                    # Links & Rechts 3MFs, generator, stl/ (26 STLs)
│   └── Themed_Tracks/
│       ├── generate_themed_tracks_cad.py
│       ├── Alpine_Stone_Viaduct/      # Span_216mm, Pier_79mm, assembly.3mf [NEW]
│       ├── Steel_Truss_Bridge/        # Deck_216mm, Top_Bracing, Abutment_79mm, assembly.3mf [NEW]
│       ├── Timber_Trestle_Bridge/     # Deck_144mm, Bent_79mm, assembly.3mf [NEW]
│       ├── Burg/                      # Burgtor, Burgturm, Stadtmauer, 2 Sided, Turm Prinzessin Dach + Motorized_Burgtor/ [NEW]
│       ├── Stone_Bridge/              # Brick_Arch_Causeway & Extension 3MFs
│       ├── Rocky_Pass/                # Track, Forest_Curve, Bridge_Pillar (note: 65 mm too low for steam loco)
│       ├── Viaduct/                   # 1.stl, 2.stl, 3.stl
│       └── Mountain/                  # TrainMountain.stl
├── Track_Accessories/                 # 6 practical accessories + accessories_print_plate.3mf [NEW]
│   ├── generate_accessories_cad.py
│   ├── accessories_print_plate.3mf
│   └── stl/                           # Bumper_Stop, Station_Platform, Tunnel_Portal, Water_Tower, Level_Crossing, Cable_Clips_4x
└── Trains/
    ├── Cargo_Trailer_Wagon/           # W3: Non-technical 2-in-1 flatbed/cargo trailer wagon, 3 plates + assembly, stl/ (11 STLs) [NEW]
    ├── Locomotive/                    # generate_locomotive_chassis.py, assembly + 4 color plates, stl/ (31 STLs)
    └── Spare_Parts/                   # Rad.stl, Stoßfänger.stl
```

### Regenerating Any Parametric Set
All generator scripts were updated for the new folder paths and verified cleanly with `py -3`:
```powershell
py -3 cad/Tracks/Smart_Motorized/Charging_Track/generate_charging_track_cad.py
py -3 cad/Tracks/Basic/generate_nfc_straights_cad.py
py -3 cad/Tracks/Elevated_Climb_System/generate_climb_system_cad.py
py -3 cad/Tracks/Themed_Tracks/generate_themed_tracks_cad.py
py -3 cad/Tracks/Themed_Tracks/Burg/Motorized_Burgtor/generate_burgtor_motorized_cad.py
py -3 cad/Track_Accessories/generate_accessories_cad.py
py -3 cad/Trains/Cargo_Trailer_Wagon/generate_cargo_wagon_cad.py
```

---

## 5. Non-Technical 2-in-1 Cargo / Flatbed Trailer Wagon (`W3`)

Folder: `Trains/Cargo_Trailer_Wagon/` — **purely mechanical third wagon matching W1/W2 BRIO gauge, clearances, and universal couplers (zero electronics, 100% support-free flat printing):**

- **Flatbed Trailer Mode:** Lift off the cargo box to carry oversized loads, wooden logs, or blocks directly on the plank-scored deck (`33.6 × 100.0 mm`, `Z = 31.60 mm`, `+19.60 mm` above wood top) with 4 chamfered corner locating bollards.
- **Open Cargo Box Mode:** Drop `W3_Trailer_Cargo_Box.stl` onto the 4 corner bollards for a hollow open-top bay (`29.6 × 96.0 × 14.8 mm` ≈ **`41.77 cm³`**, peak height `Z = 49.60 mm` / `37.60 mm` above wood top, solid `2.0 mm` walls & `0.90 mm` closed floor above sockets).
- **Coupling & Running Gear:** 4× spoked `Ø18.0 mm` free-rolling wheels on `Ø2.80 mm` tapered through-axle pins (`58.0 mm` wheelbase, `0.65 mm` R650 sagitta, `+4.50 mm` belly clearance above wood / `+2.30 mm` above charging bump), symmetric 4-corner 45° bevels (`|X| + |Y| > 62.5`) clearing tight R110 curves, dual European buffers, **2× BRIO `Ø10 × 3 mm` magnet coupler adapters**, and **1× magnet-free `22.0 mm` rigid drawbar** (all using `Ø1.75 mm` filament pivot pins at `Y = ±46.5 mm`).
- **Pre-arranged plates & assembly (`0.0000 mm³` overlap across all 15 checks):**
  - `cargo_wagon_plate_1_red_chassis_wheels.3mf` (Lower chassis + 4 spoked wheels)
  - `cargo_wagon_plate_2_body_axles_couplers.3mf` (Cargo box + 2 axle pins + 2 magnet couplers + 1 rigid drawbar)
  - `cargo_wagon_print_plate_all.3mf` (all 11 parts on one `256 × 256 mm` plate)
  - `cargo_wagon_assembly_on_track.3mf` (complete wagon seated on `144 mm` BRIO reference track w/ magnet & pin mockups)

---

## 6. Starter-Kit Charging Track v4 & Mid-Print NFC Straights

### Charging Track v4 (`Tracks/Smart_Motorized/Charging_Track/`)
- **Extended 100 mm Bidirectional Charging Pad (`Y ∈ [-82, +38] mm`, flat crest `Y ∈ [-72, +28]`, center `Y = -22 mm`):** `Z = 14.20 mm` flat crest with `10.0 mm` cosine entry/exit ramps, `0.50 mm` insulating divider grooves, and dead-flat underside ceiling (`Z = 6.60 mm`).
- **Bidirectional NFC Placement (`ΔY = ±40.0 mm` vs. Wagon 2) + Flush Insulating Cap (`Charging_Track_NFC_Cap.stl`):**
  - Underside `Ø26.0 mm` pocket (`Z = 7.60..8.40 mm`, centered at `Y = -22.0 mm`) for a `Ø25 mm` NTAG213 tag. Whether the train approaches forward or backward, when RC522 reads the tag the pogo pins land squarely on the `100 mm` flat copper crest!
  - Press in **`Charging_Track_NFC_Cap.stl`** (`25.8 × 28.0 × 1.00 mm`, flush at `Z = 6.60 mm`) with 3 straight `0.25 mm` copper-tape guide grooves so all 3 copper strips run straight & uninterrupted from the `-Y` feed chutes → across the cap → into the `+Y` feed chutes.
- **Exact Waveshare `ESP32-C6-LCD-1.47` Bay (`+Y` half, center `Y = +73.50 mm`) & 4-Sided Pyramid RGB Light-Well:**
  - Verified against official `ESP32-C6-LCD-1.47.pdf`: PCB `20.32 × 36.37 mm`, LCM `19.39 × 36.28 × 1.45 mm`, total stack incl. PMMA diffuser `5.10 mm` + `4× M2.00-2.5H` brass standoffs (`2.50 mm`) = **`7.60 mm`**.
  - **Screen sits 100% FLUSH at `Z = 12.00 mm`** → brass standoff bottoms rest at **`Z = 4.40 mm`**.
  - **4-sided outward-flaring pyramid opening** reveals the inbuilt side RGB LEDs through the clear PMMA acrylic: `±Y` flares 45° (`±18.60 → ±21.80 mm`), `±X` preserves a crisp `1.65 mm` wheel-groove guide edge before chamfering to `±10.90 mm` (strictly clear of `X = ±10.95 mm` wheel tread).
- **Screwed Bottom-Plate Mount (`Charging_Track_Bottom_Cover.stl`):**
  - 4× integrated cylindrical M2 mounting bosses rising from `Z = 1.60` to exact **`Z = 4.40 mm`** at the official factory M2 coordinates (`USB-C end`: `X = ±8.16, Y = +57.715 mm`; `Antenna end`: `X = ±6.64, Y = +89.715 mm`, exact `32.00 mm` longitudinal pitch).
  - Secure with **4× `M2 × 5 mm` flat-head screws** from below (plus 4× perimeter `M2` cover screws); `BOOT` button pinhole aligned to `(-7.8, +62.355 mm)`.
- **Pre-arranged plate:** `Charging_Track_Print_Plate.3mf` (Track + Bottom Cover + NFC Cap) · **Full fit mockup:** `Charging_Track_Assembly.3mf` · **Legacy backup:** `Charging_Track_v2_legacy.stl`.

### Straight Tracks with 25 mm NFC Cutouts (`Tracks/Basic/`)
Original `straights.stl` is preserved untouched. New files generated by `generate_nfc_straights_cad.py`:
- `straights_nfc_25mm.stl` (both `108 mm` + `216 mm` straights in original layout)
- `straight_short_108mm_nfc_25mm.stl` (centered at origin)
- `straight_long_216mm_nfc_25mm.stl` (centered at origin)
- **Pocket geometry:** `Ø26.0 × 0.80 mm` at `Z = 7.60..8.40 mm` (`0.70 mm` solid plastic beneath `Z = 9.10 mm` wheel groove floors).
- **Bambu Studio pause:** Pause at **`Z = 8.40 mm` (Layer 42 @ `0.20 mm` layer height)**, stick `Ø25 mm` NTAG213 adhesive side down, resume.
- Vertically-printed reversible curves are intentionally skipped (tag straights, stations, switches, gates, and the charging track).
