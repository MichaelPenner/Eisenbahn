# Smart Railway – Complete Electrical Setup & Pinout Guide (v3)

This document describes the verified hardware architecture, wiring diagrams, 2-wagon component split, pin assignments, and troubleshooting steps for the **Smart Railway Control Center** 2-wagon coal train, motorized switches (`Weiche`), track-closing railway gates (`Gleisschranke`), and bascule bridge (`Klappbrücke`).

All ESPHome firmware files in [`esphome/`](../esphome/) and 3D-printable CAD models in [`cad/Trains/Locomotive/generate_locomotive_chassis.py`](../cad/Trains/Locomotive/generate_locomotive_chassis.py), [`cad/Tracks/Smart_Motorized/Weiche/generate_weiche_cad.py`](../cad/Tracks/Smart_Motorized/Weiche/generate_weiche_cad.py), and [`cad/Tracks/Smart_Motorized/Schranke/generate_schranke_cad.py`](../cad/Tracks/Smart_Motorized/Schranke/generate_schranke_cad.py) are matched 1:1 to this specification:
- **Locomotive Base Firmware:** [`esphome/common/train_base.yaml`](../esphome/common/train_base.yaml)
- **Locomotive #1 Config:** [`esphome/lok_1.yaml`](../esphome/lok_1.yaml)
- **Bascule Bridge Firmware:** [`esphome/klappbruecke.yaml`](../esphome/klappbruecke.yaml)
- **SG90 Motorized Switch + WLED Firmware (ESP8266):** [`esphome/common/switch_base.yaml`](../esphome/common/switch_base.yaml) & [`esphome/weiche_1.yaml`](../esphome/weiche_1.yaml)
- **Track-Closing Railway Gate (`Gleisschranke`) + WLED Firmware (ESP8266):** [`esphome/common/schranke_base.yaml`](../esphome/common/schranke_base.yaml) & [`esphome/schranke_1.yaml`](../esphome/schranke_1.yaml)
- **Home Assistant Helpers:** [`esphome/homeassistant_helpers.yaml`](../esphome/homeassistant_helpers.yaml)

---

## 1. Microcontroller Selection: XIAO ESP32-C6 vs. XIAO ESP32-C3

Because you already own **one XIAO ESP32-C6** and **one XIAO ESP32-C3**, use them as follows:

| Role | Board to Use | Why? |
| :--- | :--- | :--- |
| **2-Wagon Coal Train (`lok-1`)** | **Seeed Studio XIAO ESP32-C6** | The train requires **13 GPIOs** (4× SPI RC522 + 3× I2S MAX98357A + 2× PWM Motor + 1× WS2812B + 1× Seeed Grove Steam `EN` + 1× Battery ADC + 1× Charge Sense). XIAO ESP32-C3 only has 11 GPIOs total (including strapping pins). XIAO ESP32-C6 provides **11 edge pins (`D0`–`D10`) + 2 non-strapping back pads (`MTCK`/`GPIO6`, `MTDO`/`GPIO7`) = 13 strapping-free GPIOs** plus Wi-Fi 6. |
| **Klappbrücke (`klappbruecke`)** | **Seeed Studio XIAO ESP32-C3** | Only needs **1 GPIO** (`D2` / `GPIO4`, non-strapping on ESP32-C3) for the safety reed switch. |
| **Motorized Switch (`weiche-1`)** | **ESP8266 (Wemos D1 Mini / NodeMCU)** | Same ESP8266 platform as `schranke-1`: drives 1× SG90 turnout servo (`D5`/`GPIO14`) + 2× WS2812B WLED signal lights (`RX`/`GPIO3` DMA). |
| **Track-Closing Gate (`schranke-1`)** | **ESP8266 (Wemos D1 Mini / NodeMCU)** | Track-closing railway barrier (`Gleisschranke`): lowers 1× SG90 boom directly across the rails (`D5`/`GPIO14`) + 2× WS2812B WLED signal lights (`RX`/`GPIO3` DMA) + optional bell buzzer (`D7`/`GPIO13`). |

> **Future Locomotives (`lok-2`, etc.):** Order **Seeed Studio XIAO ESP32-C6** modules for any additional trains.

---

## 2. Complete 2-Wagon Coal Train Wiring Overview

![2-Wagon Coal Train Complete Wiring Diagram](images/locomotive_wiring.svg)

### 2-Wagon Physical Layout & Wired Drawbar Coupler (`v4` CAD)

To keep the steam locomotive sleek (`33.8 mm` cab, `Ø31.6 mm` boiler, `51.5 mm` 3-axle wheelbase) with a `~22.88 mL` support-free watertight boiler tank while housing all electronics cleanly, the hardware splits across two articulated wagons linked by `Coupler_Wired_Drawbar`:

| Location | Installed Components |
| :--- | :--- |
| **Wagon 2 – Coal Tender** *(Power, Brain, RFID & Audio)* | • **Seeed Studio XIAO ESP32-C6** (spacious `20.8 mm` front wiring bay over `15.1 mm` deep wire plenum, USB-C facing right)<br>• **18650 Li-Ion Battery Holder** + **TP4056 USB-C Charger** (`B+`/`B-` to cell, `OUT+`/`OUT-` to main rail)<br>• **3× 6.5mm Flanged Pogo Pins** (`X = -6.5, 0.0, +6.5 mm`, `Y = -14.0 mm` → outer `GND`, center `+5V` for bidirectional charging!)<br>• **Voltage Dividers** (`D0` `100kΩ/100kΩ` Battery ADC + `D1` `10kΩ/10kΩ` 5V Charge Sense in reclaimed `46.8 × 6.5 mm` right-side cable bay)<br>• **XFW-ETLIVE RC522 Mini** (mounted **lengthwise** `25.6 × 38.0 mm` in narrow `27.6 mm` belly pocket at `Z = 17.50 mm`, flanked by `Ø18 mm` tender wheels)<br>• **MAX98357A I2S Amp** + **1× Waveshare 2030 `8Ω` Cavity Speaker** (`30×20×5.5 mm`, vertical at **back-right wall** `Y = -101.8..-71.2 mm`) |
| **Wired Drawbar Coupler** *(6–7 thin silicone wires)* | 1. **`OUT+`** (`3.2–4.2V` main battery rail)<br>2. **`GND`** (`OUT-` common ground)<br>3. **`D2` (`GPIO2`)** → HW-627 `IN1`<br>4. **`D3` (`GPIO21`)** → HW-627 `IN2`<br>5. **`MTCK` (`GPIO6`)** (via `330Ω`) → 3× WS2812B `DIN`<br>6. **`MTDO` (`GPIO7`)** → **Seeed Grove Water Atomization `EN`**<br>*(Optional 7th wire: `3V3` → HW-627 `EEP`, omitted if you bridge solder jumper `J2` on HW-627!)* |
| **Wagon 1 – Steam Locomotive** *(3-Axle Drive, Lighting & Steam)* | • **N20 Dual-Shaft Gearmotor** (`Ø28mm` spoked drive wheels with rubber O-ring tire grooves; full through-bore `Ø3.48×2.94mm` D-shaft with dogbone corner reliefs) + **Ø22mm middle coupled wheels** on independent stub axles + **Ø20mm front pony wheels**<br>• **HW-627 (DRV8833)** flat in lower front bay ahead of N20 motor<br>• **5V Step-Up Boost Converter** (MT3608 / XL6009 up to `42.6 × 17.5 × 7.5 mm` in lower shelf under Cab)<br>• **Seeed Grove – Water Atomization v1.0** (`40 × 20 × 10 mm`, flat on dry Cab floor) → `Ø20 mm` Piezo Disc in Chimney Cap + `22.88 mL` Support-Free Water Tank & Cotton Wick<br>• **3× Cuttable WS2812B LEDs** (`LED 0 & 1` bottom-slotted front headlights wired via twin front-cab floor LED cable chutes + `LED 2` top-load Cab Firebox glow) |

### XIAO ESP32-C6 Front & Back Pinout Reference

![XIAO ESP32-C6 Pinout Map](images/xiao_esp32c6_pinout.svg)

### Master Pinout Table (`lok-1` – Seeed Studio XIAO ESP32-C6)

Every single GPIO below avoids all ESP32-C6 strapping pins (`GPIO4`, `GPIO5`, `GPIO8`, `GPIO9`, `GPIO15`).

| XIAO Pin | ESP32-C6 GPIO | Connected Module & Pin | Signal Type | Key Electrical Notes |
| :--- | :--- | :--- | :--- | :--- |
| **D0** | `GPIO0` | Battery Voltage Divider | Analog (`ADC1_CH0`) | `100kΩ / 100kΩ` from TP4056 `OUT+` to `GND` (factor `2.0`, cutoff `< 3.20V`) |
| **D1** | `GPIO1` | 5V Charging Sense Divider | Digital Input (`pulldown`) | `10kΩ / 10kΩ` from center Pogo `+5V` (`TP4056 IN+`) to `GND` (`0µA` on battery!) |
| **D2** | `GPIO2` | **HW-627** `IN1` | PWM Output (`250/1000 Hz`, Slow Decay) | Motor Forward (`IN1=HIGH, IN2=1-duty`; `50 ms` `80%` kickstart; Coast `0/0` on stop; bridge `J2` or tie `EEP` to `3V3`!) |
| **D3** | `GPIO21` | **HW-627** `IN2` | PWM Output (`250/1000 Hz`, Slow Decay) | Motor Reverse (`IN2=HIGH, IN1=1-duty`; shares LEDC Timer 0 with `D2`) |
| **D4** | `GPIO22` | **MAX98357A** `BCLK` | I2S Bit Clock | Audio clock to Class-D amplifier |
| **D5** | `GPIO23` | **MAX98357A** `LRC` | I2S Word Select | Left/Right clock to Class-D amplifier |
| **D6** | `GPIO16` | **MAX98357A** `DIN` | I2S Data Out | 16kHz PCM audio → **1× Waveshare 2030 `8Ω` speaker** |
| **D7** | `GPIO17` | **XFW-ETLIVE RC522** `SDA/CS` | SPI Chip Select | Active-low CS for compact RC522 Mini |
| **D8** | `GPIO19` | **XFW-ETLIVE RC522** `SCK` | HW SPI Clock | Hardware SPI SCK |
| **D9** | `GPIO20` | **XFW-ETLIVE RC522** `MISO` | HW SPI MISO | Hardware SPI MISO |
| **D10** | `GPIO18` | **XFW-ETLIVE RC522** `MOSI` | HW SPI MOSI | Hardware SPI MOSI |
| **Back `MTCK`** | `GPIO6` | **3× WS2812B LEDs** `DIN` | RMT Data (`GRB`) | Back solder pad (non-strapping!), add `330Ω` series resistor |
| **Back `MTDO`** | `GPIO7` | **Seeed Grove Atomizer** `EN` | Digital Output (`HIGH` = ON) | **Direct connection to `EN`** (no MOSFET needed! Leave `NC` unconnected) |
| **Back `BAT+`** | — | **TP4056 `OUT+`** | Battery Power (`3.2–4.2V`) | Powers XIAO + main train power rail |
| **Back `BAT-`** | — | **TP4056 `OUT-`** | Ground (`0V`) | Common GND reference across both wagons |
| **`3V3`** | — | RC522 `VCC` & `RST` (+ opt. HW-627 `EEP`) | Regulated `3.3V` Out | Up to ~500mA total from onboard buck regulator |
| **`5V`** | — | *(Unconnected on battery)* | USB-C VBUS Only | Outputs `0V` on battery power—do not wire LEDs or track 5V here |

---

## 3. Component-by-Component Verification & Wiring

![Critical Sub-Circuits: Power, Seeed Grove Atomizer, Speaker & LEDs](images/speaker_and_power_details.svg)

### 3.1. HW-627 Motor Driver (TI DRV8833) + N20 Dual-Shaft Gearmotor
- **Verified IC:** The HW-627 breakout uses the **Texas Instruments DRV8833** dual H-bridge (`2.7V–10.8V`, `1.5A` continuous / `2A` peak per channel, `3.3V` logic compatible).
- **Wiring:**
  - `VCC` → TP4056 `OUT+` (`3.2V–4.2V` battery rail via drawbar coupler)
  - `GND` → Common `GND`
  - `IN1` → XIAO `D2` (`GPIO2`)
  - `IN2` → XIAO `D3` (`GPIO21`)
  - `OUT1` / `OUT2` → N20 dual-shaft gearmotor leads (swap if forward/reverse is inverted)
  - **`EEP` (SLEEP):** **Bridge solder jumper `J2`** on the back of the HW-627 PCB *(recommended—saves running a `3V3` wire through the coupler!)*, or connect `EEP` to `3V3`. Without this, the chip stays in sleep mode and the motor will not move.
  - `ULT` (`nFAULT`), `IN3`, `IN4`, `OUT3`, `OUT4` → Leave unconnected.
- **Firmware Drive Mode (`esphome/common/train_base.yaml`):**
  - Uses **DRV8833 Slow Decay** (`IN1=HIGH, IN2=1-duty` forward; `IN2=HIGH, IN1=1-duty` reverse) for stronger low-speed N20 torque, smoother throttle response, and downhill braking, while returning to **Coast (`LOW/LOW`)** on stop so the train rolls freely by hand.
  - Includes a **`50 ms` `80%` kickstart** on start/direction-change and **adaptive LEDC frequency** (`250 Hz` at `≤ 50%`, `1000 Hz` at `> 50%`, Timer 0 channels `0` & `1`). Tunable via `motor_slow_decay`, `motor_kickstart_pct`, `motor_kickstart_ms`, `motor_pwm_freq_low_hz`, and `motor_pwm_freq_high_hz`.

### 3.2. XFW-ETLIVE RFID Module (RC522 Mini)
- **Compatibility:** Compact **XFW-ETLIVE (RC522 Mini, `37.5 × 25.1 mm`)** uses the 13.56 MHz **MFRC522** IC over **SPI** and reliably reads `NTAG213` / `NTAG215` / `MIFARE` track stickers from the Wagon 2 belly pocket (`Z = 17.50 mm`, `+5.5 mm` above wood).
- **Wiring:**
  - `VCC` → **XIAO `3V3` ONLY** (⚠️ **Strictly 3.3V**—connecting 5V or raw 4.2V battery destroys the MFRC522!)
  - `GND` → Common `GND`
  - `RST` → **Tie directly to `3V3`** (uses internal power-on reset and saves 1 GPIO; `reset_pin` is omitted in ESPHome)
  - `SDA` (CS/SS) → XIAO `D7` (`GPIO17`)
  - `SCK` → XIAO `D8` (`GPIO19`)
  - `MISO` → XIAO `D9` (`GPIO20`)
  - `MOSI` → XIAO `D10` (`GPIO18`)
  - `IRQ` → Unconnected

### 3.3. MAX98357A I2S Amplifier + Waveshare 2030 `8Ω` Cavity Speaker
- **Verified Hardware:** Mono `3W` Class-D I2S amplifier (`2.5V–5.5V`, runs directly from `TP4056 OUT+`) driving **1× Waveshare 2030 `8Ω` Cavity Speaker** (`30.0 × 20.0 × 5.5 mm`, mounted vertically along the back-right wall of Wagon 2).
- **Wiring:**
  - `VIN` → TP4056 `OUT+` (`3.2V–4.2V`)
  - `GND` → Common `GND`
  - `BCLK` → XIAO `D4` (`GPIO22`)
  - `LRC` → XIAO `D5` (`GPIO23`)
  - `DIN` → XIAO `D6` (`GPIO16`)
  - `SD` → Leave **unconnected** (defaults to `(L+R)/2` mono mix)
  - `GAIN` → Leave **unconnected** (`9 dB` default), tie to `GND` for louder (`12 dB`), or tie to `VIN` for quieter (`6 dB`). Live software volume is tunable via `number.lok_1_sound_volume` (`speaker_gain` in [`lok_1.yaml`](../esphome/lok_1.yaml)).
- **Speaker Impedance Safety:** Minimum load is **`4Ω`**. One single `8Ω` speaker (or two `8Ω` speakers in parallel = `4Ω`) is 100% safe. ❌ Never wire two `4Ω` speakers in parallel (`2Ω`).

### 3.4. Seeed Grove – Water Atomization v1.0 (`5V`, `GND`, `EN`, `NC`)
- **Verified Hardware:** `40 × 20 × 10 mm` ultrasonic `105 kHz` atomizer driver mounted flat on Wagon 1's dry Cab floor, connected to the `Ø20 mm` ceramic piezo disc inside the brass Chimney Cap over the `~22.88 mL` support-free watertight Boiler Tank + `Ø8 mm` cotton wick.
- **Can you connect ONLY `EN` (besides `5V` and `GND`) and leave `NC` unconnected?**
  - **✅ YES!** The Seeed Grove board has a **built-in MOSFET / driver enable stage** on its `EN` pin. You do **not** need an external N-MOSFET!
- **Exact 4-Pin Grove Wiring:**
  1. **`5V` (`VCC` / Red)** → **5V Step-Up Boost `OUT+`** (`5.0V` regulated; boost module sits flat in Wagon 1's extended `43.4 mm` lower-deck bay, powered from `TP4056 OUT+` / `GND`).
  2. **`GND` (Black)** → **Common `GND`** *(must be shared with both the 5V Boost `OUT-` and the XIAO `GND` so `EN` has a common ground reference!)*.
  3. **`EN` (Yellow)** → **XIAO Back-Pad `MTDO` (`GPIO7`) directly** (`3.3V` logic active-HIGH: `HIGH` = mist ON, `LOW` = mist OFF; `esphome/common/train_base.yaml` drives `steam_output` active-HIGH out of the box!). *(Optional: add a `10kΩ` pull-down resistor from `EN` to `GND` for extra noise immunity during power-up.)*
  4. **`NC` (White)** → **Leave completely unconnected** (`NC` = *Not Connected*).
- *(Legacy fallback note: Only older generic **AK-204** boards without an `EN` pin require an external logic-level N-MOSFET such as `AO3400` / `SI2302` / `IRLZ44N` on their `GND` lead.)*

### 3.5. 3× Cuttable WS2812B RGB LEDs (2 Independent Light Partitions on 1 Pin)
- **Physical Placement (Wagon 1):**
  - **LED 0 (Index 0):** Front Left Lantern (slides in from bottom slot, locked by `W1_LED_Slot_Plug_L`)
  - **LED 1 (Index 1):** Front Right Lantern (slides in from bottom slot, locked by `W1_LED_Slot_Plug_R`)
  - **LED 2 (Index 2):** Cab Firebox Holder (slides top-down on interior front cab bulkhead, shining flickering firebox glow out all 4 arched cab windows!)
- **Wiring:**
  - `DIN` (LED 0) → XIAO Back-Pad **`MTCK` (`GPIO6`)** through a `330Ω` series resistor
  - Daisy-chain `DOUT → DIN`: `LED 0 (L)` → `LED 1 (R)` → `LED 2 (Cab)`
  - `VCC` (all 3 LEDs) → **`TP4056 OUT+` (`3.2V–4.2V`)** (recommended—XIAO `5V` pin is `0V` on battery!)
  - `GND` → Common `GND`
- **ESPHome Light Entities:** `light.lok_1_ws2812` controls Front Headlights (`LED 0 & 1`), and `light.lok_1_kabinenlicht` independently controls the Cab Firebox (`LED 2`, including flickering *Kesselfeuer* with synchronized fire crackle audio & chimney steam!).

### 3.6. 18650 Battery + TP4056 USB-C Charger + 3× 6.5mm Flanged Pogo Pins
- **Bidirectional Track Charging (Wagon 2 Belly Tray, `Y = -14.0 mm`):**
  - The 3 copper strips on the charging track (`X = -6.5, 0.0, +6.5 mm`) are wired symmetrically: **Center (`X = 0`) = `+5V`**, **Both Outer Strips (`X = ±6.5 mm`) = `GND`**.
  - This allows the coal train to charge reliably regardless of whether it enters the charging track forward or backward!
  - Wire the Center Pogo Pin → **`TP4056 IN+`** (and to the `D1` `10kΩ/10kΩ` charge-sense divider).
  - Wire both Outer Pogo Pins → **`TP4056 IN-`** (Common `GND`).
- **Troubleshooting Why a New TP4056 Doesn't Power Up Immediately:**
  1. **⚠️ Use a USB-A to USB-C Cable (Most Common!):** Budget TP4056 USB-C boards omit `5.1kΩ` `CC1`/`CC2` resistors, so USB-C PD chargers with a C-to-C cable output `0V`. Plug in a **USB-A to USB-C cable** to wake the charger.
  2. **DW01A Protection Latch Starts OFF:** After first inserting/soldering an 18650 cell to `B+`/`B-`, `OUT+`/`OUT-` stay at `0V` until `5V` briefly hits TP4056 `USB-C` or `IN+`/`IN-` to release the protection latch.
  3. **XIAO Has No Always-On Power LED on Battery:** Measure between XIAO `3V3` and `GND` with a multimeter—`3.30V` confirms it is powered on.
  4. **Polarity Check:** Connect the 18650 holder ONLY to **`B+` / `B-`**, and all train loads + XIAO `BAT+`/`BAT-` ONLY to **`OUT+` / `OUT-`**.

---

## 4. Bascule Bridge (`Klappbrücke`) Wiring – XIAO ESP32-C3

![Klappbrücke Reed Switch Wiring](images/klappbruecke_wiring.svg)

| XIAO ESP32-C3 Pin | GPIO | Connected Component | Notes |
| :--- | :--- | :--- | :--- |
| **D2** | `GPIO4` | Reed Switch (Lead 1) | Internal `pullup` + `inverted: true` (`100ms` ON / `50ms` OFF debounce) |
| **GND** | `GND` | Reed Switch (Lead 2) | Pulls `GPIO4` to `GND` when bridge is closed & magnet is near |
| **USB-C / 5V** | — | 5V USB Power Supply | Stationary power under the track table |

- **Entity in Home Assistant:** `binary_sensor.klappbruecke_closed` (`ON` = closed, `OFF` = open → stops trains before bridge & sounds horn).

---

## 5. Motorized Track Switch (`Weiche`) Wiring – ESP8266 + SG90 + WLED

![Motorized Track Switch ESP8266 SG90 WLED Wiring](images/weiche_sg90_wiring.svg)

Both `Weiche` and `Schranke` share the exact same **ESP8266 (Wemos D1 Mini / NodeMCU)** pinout (`D5` for SG90 PWM + `RX`/`GPIO3` hardware DMA for WS2812B WLED) and avoid all ESP8266 boot-strapping pins (`D0`/`GPIO16`, `D3`/`GPIO0`, `D4`/`GPIO2`, `D8`/`GPIO15`).

| ESP8266 Label | GPIO | Connected Component | Notes |
| :--- | :--- | :--- | :--- |
| **`5V` (`VIN`)** | — | **SG90 Servo** Red (`VCC`) + **2× WS2812B** `5V` + `470µF` Cap `+` | Powered via `5V ≥ 1A` USB supply |
| **`D5`** | `GPIO14` | **SG90 Servo** Signal (Orange/Yellow) | `50 Hz` PWM (`esp8266_pwm`), auto-detaches after `650ms` (zero buzz/heat) |
| **`RX`** | `GPIO3` | **2× WS2812B WLED Signal** `DIN` (via `330Ω` resistor) | Hardware `ESP8266_DMA` (`neopixelbus`) — zero interference with servo PWM! LED 0 = Straight Green, LED 1 = Diverge Amber + WLED Realtime |
| **`GND`** | `GND` | **SG90** Brown, **WS2812B** `GND`, `470µF` Cap `−` | Common ground |

- **Entities (`esphome/weiche_1.yaml`):** `select.weiche_1_branch` (`straight` | `diverge`, confirmed after `400ms` settle so trains wait until physically thrown!), `light.weiche_1_wled_signal` (`Signal Automatik` / `WLED Realtime` UDP 21324 / `Regenbogen`), plus live tunable `Straight Position` / `Diverge Position`.

---

## 6. Track-Closing Railway Gate (`Gleisschranke`) Wiring – ESP8266 + SG90 + WLED

![ESP8266 Track-Closing Schranke Wiring Diagram](images/schranke_esp8266_wiring.svg)

Unlike a road crossing barrier, this **Gleisschranke** lowers its barrier boom **directly across the BRIO railway tracks** to physically block trains (and raises `+90°` clear when open). Every pin below avoids all ESP8266 boot-strapping pins (`D0`/`GPIO16`, `D3`/`GPIO0`, `D4`/`GPIO2`, `D8`/`GPIO15`), so the board always boots cleanly even with servo, LEDs, and buzzer attached.

| ESP8266 Label | GPIO | Connected Component | Notes |
| :--- | :--- | :--- | :--- |
| **`5V` (`VIN`)** | — | **SG90 Servo** Red (`VCC`) + **2× WS2812B** `5V` + `470µF` Cap `+` | Powered by a `5V ≥ 1A` USB power supply |
| **`D5`** | `GPIO14` | **SG90 Track Barrier Servo** Signal (Orange/Yellow) | `50 Hz` PWM (`esp8266_pwm`), lowers across tracks (`closed`) / raises `+90°` (`open`), auto-detaches after `1.3s` |
| **`RX`** | `GPIO3` | **2× WS2812B WLED Signal** `DIN` (via `330Ω` resistor) | Hardware `ESP8266_DMA` (`neopixelbus`): steady Green when track is open, alternating Red when closing/closed + WLED Realtime |
| **`D7`** | `GPIO13` | **Passive Piezo Buzzer** *(optional)* | `1180 Hz` warning chime ("ding-ding-ding") before lowering across tracks |
| **`GND`** | `GND` | Servo Brown, WS2812B `GND`, Buzzer `−`, `470µF` Cap `−` | Common ground |

> **⚠️ Important ESP8266 Stability Tip:** Always place a **`470µF` (≥ 10V) electrolytic capacitor** across `5V` and `GND` near the SG90 servo power rails to prevent brown-out resets on servo startup. Using `RX` (`GPIO3`) with `ESP8266_DMA` keeps WS2812B timing rock-solid while the SG90 moves.

---

## 7. Smart Charging Track Hub (`Waveshare ESP32-C6-LCD-1.47` + `INA219` + High-Side Switch)

![Smart Charging Track Hub Wiring Diagram](images/charging_track_hub_wiring.svg)

For sellable **Starter Kits** (no Home Assistant required), the reworked **Charging Track v3** (`cad/Tracks/Smart_Motorized/Charging_Track/Charging_Track.stl`) embeds a **Waveshare ESP32-C6-LCD-1.47** (`172×320` IPS ST7789, `44.0 × 25.5 mm`, 4 MB Flash) directly into the `+Y` half of the track while shifting the 3-strip charging pad to the `-Y` half.

### 7.1. Why Keep 5V on the Track & Dedicated TP4056+DW01A on the Train?
- **Never put raw `BAT+` / CC-CV charging directly on the track rails:** exposed battery terminals under a toy train dead-short on coins/magnets, and sliding pogo-pin resistance (`0.2–1.0 Ω`) fools track-side `4.20 V` CV termination.
- **Avoid relying on the XIAO ESP32-C6's built-in `SGM40567` charger for commercial kits:** it is hardwired to only **`120 mA`** (20–25 h to charge a 3000 mAh 18650!), lacks DW01A over-discharge/short-circuit protection, and lacks `VBUS` backfeed blocking.
- **Best architecture:** Keep **`5V`** on the symmetrical copper strips, keep **TP4056 + DW01A protection** inside Wagon 2, and make the track's `5V` rail **smart and short-circuit protected** with a `1.5 A` PTC polyfuse + high-side switch + `INA219` current/voltage sensor!

### 7.2. Waveshare ESP32-C6-LCD-1.47 Pinout (`hub/include/pin_config.h`)

| Waveshare Pin | Role | Connected To | Notes |
| :--- | :--- | :--- | :--- |
| **`GPIO6 / 7 / 14 / 15 / 21 / 22`** | Onboard LCD | ST7789 1.47" IPS (`MOSI/SCLK/CS/DC/RST/BL`) | Internal board wiring — do not reuse |
| **`GPIO8`** | Onboard RGB LED | Status Diffuser | Blue pulse = Setup AP, Green = Ready, Cyan = Charging, Red = Fault |
| **`GPIO9`** | Onboard `BOOT` | Screen Cycle / Reset | Short press cycles LVGL screens; hold `5 s` clears saved Wi-Fi |
| **`GPIO1`** | `I2C SDA` | **`INA219` `SDA`** | `0x40`, reads live `mA` & `V` on charging rail |
| **`GPIO2`** | `I2C SCL` | **`INA219` `SCL`** | Shared I2C clock |
| **`GPIO3`** | `RAIL_EN` | **High-Side 5V Switch** | `HIGH` = 5V rail ON, `LOW` = OFF (**add `10kΩ` pull-down to GND!**) |
| **`3V3` / `GND`** | Logic Power | `INA219` `VCC` / `GND` | Powers sensor cleanly at `3.3V` |
| **`5V` / `GND`** | Hub Power | `5V ≥ 2A` USB-C Input | Parallel branch feeds smart rail (`PTC → High-Side Switch → INA219`) |

### 7.3. Charging Track Hub Bill of Materials (BOM)
- **1× Waveshare ESP32-C6-LCD-1.47** (non-touch, `44.0 × 25.5 × 6.2 mm`, 4 MB flash)
- **1× `INA219`** I2C current/voltage breakout (`0.1Ω` shunt, addr `0x40`)
- **1× High-Side 5V Load Switch** — either discrete **`AO3401` P-MOSFET + `2N7002` N-MOSFET** (+ `10kΩ` P-gate pull-up to `5V` + `10kΩ` `RAIL_EN` pull-down to `GND`) or a compact ready-made 5V high-side load switch module
- **1× `1.5 A` resettable PTC polyfuse** (inline before the high-side switch)
- **1× `100 µF` (≥ 10 V) decoupling capacitor** across main `5V` / `GND` input
- **1× `Ø25 mm` `NTAG213` sticker** (placed into the underside circular pocket at `Y = -25.0 mm`, `Z = 7.60–8.40 mm` before closing the cover)
- **4× `M2 × 6 mm` flat-head screws** (for `Charging_Track_Bottom_Cover.stl`)
- **Copper tape strips** (outer `±6.5 mm` = `GND`, center `0 mm` = `+5V`)

### 7.4. Mid-Print Embedded NFC Tags on Straight Tracks (`straights_nfc_25mm.stl`)
- Standard `Ø25 mm` NTAG213/215 tags are wider than the `19 mm` center strip between the BRIO wheel grooves, so the pocket (`Ø26.0 × 0.80 mm`) sits beneath the groove floor at **`Z = 7.60–8.40 mm`** (`0.70 mm` solid plastic below `Z = 9.10 mm` grooves).
- **Bambu Studio (`0.20 mm` layer height):** add a **Pause at Layer 42 (`Z = 8.40 mm`)**. Stick the `Ø25 mm` tag **adhesive side down** onto the pocket floor so the part-cooling fan cannot dislodge it, then resume printing.
- Recommended starter-kit spacing: tag the **Charging Track**, stations, and tracks before switches/gates/bridges, plus **every 2nd straight track** (skip vertically-printed reversible curves).

---

## 8. Pre-Power-On Safety Checklist

- [ ] **Continuity test:** No short circuit between `OUT+` and `OUT-`, or between `3V3` and `GND`.
- [ ] **RC522 voltage check:** Confirm XFW-ETLIVE `VCC` and `RST` are on `3V3` (never `5V` or `OUT+`).
- [ ] **Voltage dividers installed:** `D0` (Battery) uses `100kΩ / 100kΩ` on `OUT+`, and `D1` (5V Charging) uses `10kΩ / 10kΩ` on `IN+` (center pogo).
- [ ] **HW-627 `EEP` pin:** Solder jumper `J2` bridged (or `EEP` tied to `3V3`).
- [ ] **Seeed Grove Atomizer:** `5V` from Boost `OUT+`, `GND` tied to Common `GND`, `EN` directly to `MTDO` (`GPIO7`), and `NC` left unconnected!
- [ ] **Speaker impedance verified:** Single `8Ω` Waveshare 2030 cavity speaker (`≥ 4Ω` min load).
- [ ] **TP4056 wake-up:** Plugged in briefly with a **USB-A to USB-C** cable; multimeter reads `3.30V` at XIAO `3V3`.
