# Illustrated 3D Printing & Assembly Guide

Everything in this repository is designed for standard **`256 × 256 mm`** FDM beds (Bambu Studio, PrusaSlicer, OrcaSlicer) with BRIO-compatible **`40.0 × 12.0 mm`** track geometry.

![First-Steps 3D Printing Roadmap](images/printing_roadmap.svg)

---

## Recommended Filament & Slicer Baseline

| Part Type | Recommended Material | Layer Height | Walls / Infill | Supports |
| :--- | :--- | :---: | :---: | :---: |
| **Standard & NFC Tracks** | Wood PLA or matte PLA | `0.20 mm` | `3 walls / 15% gyroid` | None |
| **Curved Ramps (`Ramp_01/03`, `Descent_01/03`)** | Wood PLA or matte PLA | **`0.12 mm`** (or variable) | `3 walls / 15%` | None |
| **Pillars & Bridge Spans** | Stone Grey / Wood PLA | `0.20 mm` | `3 walls / 15%` | None |
| **Locomotive Boiler Water Tank** | PLA or PETG | `0.16 mm` | **`4 walls / 25%` (watertight!)** | None |
| **Locomotive Chassis, Cab & Tender** | Red / Black PLA or PETG | `0.16–0.20 mm` | `3 walls / 20%` | Minimal / see plate |
| **Brass Chimney & Dome** | Silk Gold / Brass PLA | `0.12–0.16 mm` | `3 walls / 15%` | None |
| **Traction Tires & Tank O-Ring** | **TPU 95A** | `0.16 mm` | `3 walls / 100%` | None |
| **Charging Track v4 & Cover** | PLA / PETG | `0.20 mm` | `3 walls / 20%` | None |
| **Switches (`Weiche`), Gate (`Schranke`), `Burgtor`** | PLA / PETG (+ transparent/white diffusers) | `0.20 mm` | `3 walls / 20%` | Only if noted |

---

## Phase 1: Base Tracks & Mid-Print NFC Tag Embedding

Start by printing a quick test oval to verify BRIO socket fit on your printer before committing to larger plates.

- **Files:**
  - [`cad/Tracks/Basic/straights_nfc_25mm.stl`](../cad/Tracks/Basic/straights_nfc_25mm.stl) (`108 mm` + `216 mm` pair; individual files: [`straight_short_108mm_nfc_25mm.stl`](../cad/Tracks/Basic/straight_short_108mm_nfc_25mm.stl), [`straight_long_216mm_nfc_25mm.stl`](../cad/Tracks/Basic/straight_long_216mm_nfc_25mm.stl))
  - [`cad/Tracks/Basic/curves.stl`](../cad/Tracks/Basic/curves.stl)
  - [`cad/Tracks/Basic/Thin_Tracks.3mf`](../cad/Tracks/Basic/Thin_Tracks.3mf) *(fast filament-saving option)*
  - [`cad/Tracks/Basic/criss_cross.stl`](../cad/Tracks/Basic/criss_cross.stl) & [`wobbly_straight.stl`](../cad/Tracks/Basic/wobbly_straight.stl) *(optional)*

### How to Embed Ø25 mm NTAG213 Stickers Mid-Print (Bambu Studio / PrusaSlicer)
1. Load `straights_nfc_25mm.stl` flat on the build plate (`Z = 0.00 mm`).
2. Slice at **`0.20 mm` layer height** (first layer `0.20 mm`).
3. Drag the layer preview slider to **`Z = 8.40 mm` (Layer 42)**. You will see the circular `Ø26.0 × 0.80 mm` pockets open at the top right before the `0.70 mm` ceiling closes underneath the `9.10 mm` wheel groove floors.
4. Right-click the `+` icon on Layer 42 → **Add Pause**.
5. When the printer pauses, peel a **`Ø25 mm` NTAG213/215 sticker** and press it **adhesive side DOWN** cleanly onto the pocket floor (if loose, the part-cooling fan can flip it during the bridging layer).
6. Resume printing — the track seals smoothly around the tag!
7. **Where to put tags:** Always tag the **Charging Track**, stations, tracks right before switches/gates/bridges, and roughly every 2nd straight track. Skip vertically-printed reversible curves.

---

## Phase 2: 2-Wagon Steam Locomotive (`lok-1`) & Optional Cargo Wagon (`W3`)

### Locomotive Print Plates (`cad/Trains/Locomotive/`)
1. **Plate 1 (Red):** [`print_plate_1_red_chassis_wheels.3mf`](../cad/Trains/Locomotive/print_plate_1_red_chassis_wheels.3mf) — lower chassis, drive/mid/front/tender wheels, LED slot plugs.
2. **Plate 2 (Black):** [`print_plate_2_black_body_coal_couplers.3mf`](../cad/Trains/Locomotive/print_plate_2_black_body_coal_couplers.3mf) — watertight boiler tank (`4 walls!`), cab body/roof, tender shell/coal insert, wired drawbar & wire cover, BRIO magnet adapter.
3. **Plate 3 (Brass/Gold):** [`print_plate_3_brass_chimney_dome.3mf`](../cad/Trains/Locomotive/print_plate_3_brass_chimney_dome.3mf) — chimney piezo cap & refill dome cap.
4. **Plate 4 (TPU 95A):** [`print_plate_4_tpu_traction_tires.3mf`](../cad/Trains/Locomotive/print_plate_4_tpu_traction_tires.3mf) — rear drive traction tires & boiler tank O-ring.
- **3D Reference Assembly:** [`locomotive_assembly_on_track.3mf`](../cad/Trains/Locomotive/locomotive_assembly_on_track.3mf)

### Locomotive Mechanical Assembly Order
1. **Dry-fit electronics** before gluing anything (follow [ELECTRICAL_SETUP.md](ELECTRICAL_SETUP.md) for the exact wiring diagram).
2. **Drive Axle (W1 Rear):** Press `W1_Traction_Tire_TPU_L/R` into the drive wheel grooves, then press both rear spoked drive wheels onto the N20 dual D-shaft.
3. **Running Gear (W1 Mid & Front):** Fit the middle coupled wheels on `W1_Mid_Stub_Axle_L/R` and front pony wheels on `W1_Front_Axle_Pin`. Confirm all 6 wheels spin freely with slight mid-axle play (`0.375 mm`) for vertical ramp transitions.
4. **Steam Tank & Piezo:** Seat `W1_WaterTank_ORing_TPU`, insert the `Ø8 mm` cotton wick up into the brass chimney cap, and mount the `Ø20 mm` piezo disc. **Leak-test the boiler tank with water** before installing the Seeed Grove driver board!
5. **LEDs & Cab:** Slide `LED 0` and `LED 1` into the bottom headlight slots and lock with `W1_LED_Slot_Plug_L/R`. Drop `LED 2` (cab firebox) into the interior bulkhead holder.
6. **Tender (W2):** Press the 3× `6.5 mm` flanged pogo pins into the belly tray (`X = -6.5, 0.0, +6.5 mm`, `Y = -14.0 mm`), seat the `RC522 Mini` lengthwise in the belly pocket, drop in the `18650` + `TP4056`, vertical `8Ω` cavity speaker, `MAX98357A`, and `XIAO ESP32-C6`.
7. **Coupler:** Route the 6–7 thin silicone wires through `Coupler_Wired_Drawbar` and snap on `Coupler_Wire_Cover`.

### Optional 2-in-1 Cargo / Flatbed Trailer (`W3`, No Electronics)
- **All-in-one plate:** [`cad/Trains/Cargo_Trailer_Wagon/cargo_wagon_print_plate_all.3mf`](../cad/Trains/Cargo_Trailer_Wagon/cargo_wagon_print_plate_all.3mf) (100% support-free!)
- Or split by color: [`cargo_wagon_plate_1_red_chassis_wheels.3mf`](../cad/Trains/Cargo_Trailer_Wagon/cargo_wagon_plate_1_red_chassis_wheels.3mf) & [`cargo_wagon_plate_2_body_axles_couplers.3mf`](../cad/Trains/Cargo_Trailer_Wagon/cargo_wagon_plate_2_body_axles_couplers.3mf).
- Pivot the BRIO magnet couplers or rigid drawbar using short pieces of **`Ø1.75 mm` filament** as hinge pins.

---

## Phase 3: Smart Charging Track Hub (`v4`)

- **Print Plate:** [`cad/Tracks/Smart_Motorized/Charging_Track/Charging_Track_Print_Plate.3mf`](../cad/Tracks/Smart_Motorized/Charging_Track/Charging_Track_Print_Plate.3mf) (includes Track, Bottom Cover, and flush `NFC_Cap`)
- **Assembly Reference:** [`Charging_Track_Assembly.3mf`](../cad/Tracks/Smart_Motorized/Charging_Track/Charging_Track_Assembly.3mf)

### Charging Track Assembly Steps
1. Place a **`Ø25 mm` NTAG213 tag** into the circular underside pocket (`Y = -22.0 mm`, `Z = 7.60–8.40 mm`).
2. Press **`Charging_Track_NFC_Cap.stl`** flush into place (`Z = 6.60 mm`). Its 3 guide grooves align the copper strips straight across the tag!
3. Run 3 continuous adhesive **copper tape strips** straight from the `-Y` feed chutes, across the NFC cap, and into the `+Y` feed chutes:
   - **Center (`X = 0 mm`):** `+5V` (fed via `1.5 A` PTC → High-Side Switch → `INA219`)
   - **Both Outer Strips (`X = ±6.5 mm`):** `GND` (makes charging 100% bidirectional!)
4. Mount the **Waveshare `ESP32-C6-LCD-1.47`** flush with the track top (`Z = 12.00 mm`) using **4× `M2 × 5 mm` flat-head screws** up through the integrated standoffs in `Charging_Track_Bottom_Cover.stl`.
5. Wire the `INA219`, High-Side 5V switch, `1.5 A` PTC, and `100 µF` cap per [ELECTRICAL_SETUP.md §7](ELECTRICAL_SETUP.md#7-smart-charging-track-hub-waveshare-esp32-c6-lcd-147--ina219--high-side-switch).
6. Secure the bottom cover with 4× perimeter `M2` screws and confirm `BOOT` button alignment through the pinhole.

---

## Phase 4: Symmetric Universal `12.0°` Elevated Climb & Descent System (v2)

![Symmetric Universal 12.0° Climb System v2](images/elevated_climb_polarity.svg)

This symmetric universal climb reaches `Z_shelf = 79.151 mm` (`Z_top = 91.151 mm`), clearing the `74.36 mm` steam locomotive chimney with **`+4.79 mm` vertical margin** underneath flat spans and clip-on castle railings.

### Pre-Arranged `256 × 256 mm` Print Plates (`cad/Tracks/Elevated_Climb_System/`)
**Print each plate `2×` for a complete Climb + Bridge + Descent loop** — zero separate descent plate needed!
1. **Pillars & Railings (`×2`):** [`climb_pillars_print_plate.3mf`](../cad/Tracks/Elevated_Climb_System/climb_pillars_print_plate.3mf) — universal `Pillar_L1` (`19.1 mm`), `Pillar_L2` (`59.5 mm`), `Pillar_L3` (`79.2 mm` flat) + detachable `Elevated_Span_108mm_Railing` & `216mm_Railing`.
2. **Universal Tracks & Bridge Spans (`×2`):** [`climb_tracks_print_plate.3mf`](../cad/Tracks/Elevated_Climb_System/climb_tracks_print_plate.3mf) — symmetric `Ramp_01_Concave_12deg` (`±19.40 mm`), universal `Ramp_02_Mid_12deg` (`±40.35 mm`), symmetric `Ramp_03_Convex_12deg` (`±19.40 mm`), bare `Elevated_Span_108mm`, bare `Elevated_Span_216mm`. Use **`0.12 mm` layers** (or variable layer height) on the curved ramps!
3. **Full-Loop Reference Assembly:** [`climb_system_full_assembly.3mf`](../cad/Tracks/Elevated_Climb_System/climb_system_full_assembly.3mf) — shows the exact same 3 ramp parts climbing up and pitched `-12.0°` going back down.

### How the Same Parts Work UP and DOWN (Pitch `-12.0°`)
- `Ramp_01` (concave) and `Ramp_03` (convex) both have **symmetric `25.0 mm` straight leads** and **twin outer underside pockets on BOTH ends**:
  - **Climb:** `Ramp_01` (`0° → +12°`) → `Ramp_02` (`+12°`) → `Ramp_03` (`+12° → 0°`).
  - **Descent:** pitch those exact same parts **`-12.0°` forward** while keeping `Male → Female` pointing the same way: `Ramp_03` (`0° → -12°`) → `Ramp_02` (`-12°`) → `Ramp_01` (`-12° → 0°`).
- **Rotate `Pillar_L1` / `Pillar_L2` 180° around Z** for the descent (all 3 pillars have symmetric twin outer tabs on both ends).
- **Do NOT spin ramps 180° around Z** (that swaps Male/Female connectors).
- **Only exception:** Optional 45° helical curves (`Ramp_04/05` vs `Descent_04/05`, `R = 241.7 mm`, exact `12.00°`) stay separate because a 3D helix cannot be pitched without banking sideways.

> **Tip:** Built-in `0.40 mm` transverse traction serrations are molded into both wheel grooves of every ramp so the TPU traction tires grip the `12.0°` slope cleanly. Do not sand the groove floors smooth!

---

## Phase 5: Motorized Track Hardware & Scenery Expansion

| Module | Print Plate / Files | Notes |
| :--- | :--- | :--- |
| **Motorized Switch (Left)** | [`weiche_links_print_plate.3mf`](../cad/Tracks/Smart_Motorized/Weiche/weiche_links_print_plate.3mf) | Includes SG90 horn clip, blades, tie bar, cottage roof, signal mast & FF/MM adapters |
| **Motorized Switch (Right)** | [`weiche_rechts_print_plate.3mf`](../cad/Tracks/Smart_Motorized/Weiche/weiche_rechts_print_plate.3mf) | Mirror counterpart (ESP8266 + SG90 + 2× WS2812B DMA) |
| **Track-Closing Gate (`Schranke`)** | [`schranke_print_plate.3mf`](../cad/Tracks/Smart_Motorized/Schranke/schranke_print_plate.3mf) | Booms across rails; white trim + LED diffusers included |
| **Stealth Motorized `Burgtor`** | [`burgtor_parts_print_plate.3mf`](../cad/Tracks/Themed_Tracks/Burg/Motorized_Burgtor/burgtor_parts_print_plate.3mf) + [`Burgtor_Castle_Body_Motorized.stl`](../cad/Tracks/Themed_Tracks/Burg/Motorized_Burgtor/stl/Burgtor_Castle_Body_Motorized.stl) | Full drive mechanism hides inside Right Tower; print portcullis & rack flat (support-free) |
| **Track Accessories (6-in-1)** | [`accessories_print_plate.3mf`](../cad/Track_Accessories/accessories_print_plate.3mf) | Bumper stop, `144 mm` station platform, high-clear stone tunnel portal, water tower, road crossing ramps, 4× cable clips |
| **Themed Bridges (`79.15 mm` clear)** | [`alpine_viaduct_assembly.3mf`](../cad/Tracks/Themed_Tracks/Alpine_Stone_Viaduct/alpine_viaduct_assembly.3mf), [`steel_truss_bridge_assembly.3mf`](../cad/Tracks/Themed_Tracks/Steel_Truss_Bridge/steel_truss_bridge_assembly.3mf), [`timber_trestle_assembly.3mf`](../cad/Tracks/Themed_Tracks/Timber_Trestle_Bridge/timber_trestle_assembly.3mf) | All verified **`PASS`** (`+4.79 mm` margin under span!) for the steam locomotive |

---

## Troubleshooting Common Print Issues

- **BRIO pegs too tight or loose:** Calibrate flow ratio / XY contour compensation (`±0.05 mm` in Bambu Studio). Connectors are sized for both `pillar.3mf` (`Ø12.53 / Ø11.30 mm`) and wooden BRIO tracks (`Ø13.0 / Ø12.0 mm`).
- **Boiler tank leaks slowly:** Increase walls to `4–5`, raise print temperature by `+5 °C` for stronger layer bonding, and ensure `100%` top/bottom infill on the floor. Optionally brush a thin coat of food-safe/clear epoxy inside.
- **Train wheel slips on `12.0°` ramp:** Confirm `W1_Traction_Tire_TPU_L/R` are printed in **TPU 95A** (not PLA!) and seated cleanly in the drive wheel grooves. Check that traction serrations on `Ramp_01/02/03` printed crisply at `0.12 mm`.
- **NFC sticker dislodged mid-print:** Make sure the sticker is pressed **adhesive side down** and consider lowering part-cooling fan speed to `50%` for Layer 43 (the bridging layer directly over the pocket).
- **Old `Pillar_L1/L2` blocks descent connector:** Older asymmetric pillars had a wide center rib; reprint [`climb_pillars_print_plate.3mf`](../cad/Tracks/Elevated_Climb_System/climb_pillars_print_plate.3mf) which uses symmetric twin outer tabs on both ends.
