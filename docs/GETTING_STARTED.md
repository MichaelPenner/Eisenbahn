# First Steps & Getting Started Tutorial

This guide walks you from freshly printed parts and electronics to your first autonomous train run. Pick **Path A** for the standalone Starter-Kit Hub (no Home Assistant needed) or **Path B** for Home Assistant + ESPHome — both use the **exact same locomotive and accessory firmware** and can run simultaneously!

![First-Run Setup and Zero-Touch Pairing Workflow](images/first_run_workflow.svg)

---

## Choose Your Mode

| Feature | Path A: Standalone Hub (`Waveshare ESP32-C6-LCD-1.47`) | Path B: Home Assistant + ESPHome |
| :--- | :--- | :--- |
| **External server required?** | **No** — embedded right inside the Charging Track | Yes (Home Assistant instance) |
| **Web Stellwerk PWA** | Hosted offline at `http://eisenbahn.local` | Hosted from any web server / local folder |
| **Zero-touch train pairing** | **Yes** (`5V` rail pulse + ESP-NOW) | Manual Wi-Fi via `esphome/secrets.yaml` |
| **Autonomous dispatcher** | Runs on the Hub 24/7 | Runs in browser / HA automations |
| **Can run both together?** | **Yes!** Hub polls ESPHome REST while HA uses Native API | **Yes!** |

---

## Step 1: Wire & Safety-Check the Hardware

Follow the full schematic diagrams in [ELECTRICAL_SETUP.md](ELECTRICAL_SETUP.md):
- **2-Wagon Locomotive (`lok-1`):** [images/locomotive_wiring.svg](images/locomotive_wiring.svg)
- **Smart Charging Track Hub (`v4`):** [images/charging_track_hub_wiring.svg](images/charging_track_hub_wiring.svg)
- **Switches, Gates & Bridge:** [images/weiche_sg90_wiring.svg](images/weiche_sg90_wiring.svg) · [images/schranke_esp8266_wiring.svg](images/schranke_esp8266_wiring.svg) · [images/klappbruecke_wiring.svg](images/klappbruecke_wiring.svg)

### Critical Pre-Power-On Checks
1. **RC522 Mini:** Powered strictly from **`3.3 V`** (`XIAO 3V3`), never `5 V` or raw battery!
2. **HW-627 (DRV8833):** Bridge solder jumper **`J2`** (or tie `EEP` to `3V3`), otherwise the motor driver stays asleep.
3. **Seeed Grove Atomizer:** Wire `5V` from the boost converter, common `GND`, **`EN` directly to `MTDO` (`GPIO7`)**, and leave `NC` unconnected.
4. **First TP4056 wake-up:** Plug in a **USB-A to USB-C cable** briefly to release the DW01A protection latch (many C-to-C PD chargers output `0 V` on budget TP4056 boards). Confirm `3.30 V` on XIAO `3V3`.
5. **ESP8266 nodes (`Weiche`, `Schranke`, `Burgtor`):** Fit a **`470 µF` (≥ 10 V)** capacitor across `5 V` and `GND` near the SG90 servo.

---

## Step 2: Flash Firmware (One-Time USB Flash)

### A. Charging Track Hub (`Waveshare ESP32-C6-LCD-1.47`)
Requires Python 3 and [PlatformIO](https://platformio.org/).

```powershell
# 1. Minify & gzip the latest Web Stellwerk UI into hub/data/
py -3 tools/build_hub_web.py

# 2. Upload LittleFS web filesystem (first time or after UI changes)
pio run -d hub -t uploadfs

# 3. Compile & flash the Hub firmware (Dual-OTA partition table)
pio run -d hub -t upload
```

> **Note:** After this single USB flash, all future Hub firmware & Web-UI updates work **100% wirelessly** via browser upload or `pio ... -e waveshare_esp32c6_lcd_147_ota` — see [../ota.md](../ota.md).

### B. Locomotive & Track Accessories (ESPHome)
1. Copy the template secrets file and fill in your credentials:
   ```powershell
   Copy-Item esphome/secrets.yaml.example esphome/secrets.yaml
   ```
   Edit `esphome/secrets.yaml` with your `wifi_ssid`, `wifi_password`, `api_encryption_key`, `ota_password`, and `fallback_ap_password` *(this file is git-ignored automatically)*.
2. Flash each device via ESPHome CLI (or copy into Home Assistant `/config/esphome/`):
   ```powershell
   esphome run esphome/lok_1.yaml
   esphome run esphome/weiche_1.yaml      # optional
   esphome run esphome/schranke_1.yaml    # optional
   esphome run esphome/burgtor_1.yaml     # optional
   esphome run esphome/klappbruecke.yaml  # optional
   ```
3. To add a second locomotive, copy `esphome/lok_1.yaml` → `esphome/lok_2.yaml` and change `device_name` (`"lok-2"`) and `friendly_name`.

---

## Step 3: First Boot & Mobile PWA Setup (Path A – Hub Mode)

1. Plug a **`5 V ≥ 2 A` USB-C power supply** into the Charging Track Hub.
2. The `1.47"` LCD shows **QR Code #1** for the setup hotspot:
   - **Wi-Fi:** `SmartTrain-Setup`
   - **Password:** `eisenbahn123`
3. Scan QR Code #1 with your phone and open **`http://192.168.4.1`**.
4. Select your home Wi-Fi network, enter its password, and save. The Hub reboots onto your home network and displays its new IP + **QR Code #2** for **`http://eisenbahn.local`**.
5. Open `http://eisenbahn.local` on your phone/tablet/desktop and tap **`📲 Als App`** in the top bar:
   - **iOS (Safari):** Share → **Add to Home Screen**
   - **Android (Chrome):** `⋮` Menu → **Install App**
6. **Display controls:** Short-press the onboard `BOOT` button (through the cover pinhole) to cycle **Dashboard → QR Info → Setup** screens. Hold **5 seconds** to clear saved Wi-Fi credentials.

---

## Step 4: Pair Your Locomotive (Zero-Touch Pairing)

1. Open the **Flotte** tab in `http://eisenbahn.local`.
2. Tap **`🔗 Zug koppeln`** — the Hub opens a 60-second ESP-NOW pairing window.
3. Place the locomotive squarely on the **Charging Track's 100 mm copper pad** (either direction works!).
4. The Hub sends **3× 300 ms `5 V` rail pulses** while keeping `INA219` short-circuit protection active.
5. The train detects the pulses on `D1` (`GPIO1`), receives your Wi-Fi credentials, Hub URL, assigned ID, and Charging Track NFC UID over ESP-NOW, saves them to NVS, and appears online in **~3 seconds**.

*(Deep-dive protocol spec: [PAIRING_PROTOCOL.md](PAIRING_PROTOCOL.md).)*

---

## Step 5: Map Your Track, Test NFC Tags & Drive!

1. **Test drive manually:** Open the throttle slider, toggle **Headlights** (`LED 0 & 1`), **Cab Firebox** (`LED 2`), **Steam**, and **Whistle / Chug** sound.
2. **Build your track layout:** Switch to the **Editor** tab, place straights, curves, switches, gates, bridges, and the **Charging Track**.
3. **Learn NFC Track UIDs:** Roll the locomotive over each NFC-embedded track tile and assign the scanned UID to that tile in the Editor (make sure `charger_rfid_uid` in `lok_1.yaml` matches your physical Charging Track sticker!).
4. **Launch Autonomous Mode:** Start the dispatcher — trains respect signals/switches/gates, wait for an open `Klappbrücke`, and return automatically to the Charging Track when battery drops low.

---

## Next Steps

- Print the rest of your loop and elevated climb system: [PRINTING_GUIDE.md](PRINTING_GUIDE.md)
- Update firmware wirelessly without opening any housings: [../ota.md](../ota.md)
- Check mechanical clearances for themed bridges & tunnels: [../cad/README.md](../cad/README.md)
