# Smart Railway Charging Track Hub (`Waveshare ESP32-C6-LCD-1.47`)

This PlatformIO project turns the **Waveshare ESP32-C6-LCD-1.47** embedded inside the reworked Charging Track (`v3`) into the standalone coordinator for **Starter Kits** — **no Home Assistant required**, while keeping **parallel Home Assistant support** completely intact.

## Features
- **Offline Web App Hosting:** Serves the entire unified `index.html` + `styles.css` + `js/*.js` gzipped from LittleFS (`~176 KB`).
- **Auto-Detect Dual Mode:** Opening `http://eisenbahn.local` (or `http://192.168.4.1` during setup) automatically activates **`hub`** mode in the Web App without touching any Home Assistant settings.
- **LVGL `320×172` Display Dashboard:**
  1. **Setup-AP Screen:** Displays a scannable Wi-Fi QR code (`SmartTrain-Setup`), password (`eisenbahn123`), and URL (`http://192.168.4.1`).
  2. **Live Dashboard:** Shows active charging train, battery bars, INA219 live current/voltage (`mA · V`), online train fleet, and full-screen fault/NOT-AUS overlays.
  3. **QR Info Screen:** Scannable link QR code + connected WebSocket client count (`BOOT` button cycles screens; hold **5 s** to reset saved Wi-Fi).
- **Smart Charging Rail Protection (`INA219` + High-Side Switch):** Cuts `5V` automatically on overcurrent (`> 1350 mA` for `150 ms`) or short-circuit voltage sag (`< 4.10 V`).
- **Same ESPHome Firmware on Trains & Track Hardware:** Polls and commands existing `lok_1`, `weiche_1`, `schranke_1`, and `burgtor_1` nodes via their built-in ESPHome HTTP REST API — so the exact same firmware works simultaneously with both the Hub and Home Assistant!

## Build & Flash Workflow

1. **Bundle the latest Web App into `hub/data/`:**
   ```powershell
   py -3 tools/build_hub_web.py
   ```
2. **Upload LittleFS web filesystem (first time or after UI changes):**
   ```powershell
   cd hub
   pio run -t uploadfs
   ```
3. **Compile & flash Hub firmware:**
   ```powershell
   pio run -t upload
   ```

## Pinout Summary
See [`docs/ELECTRICAL_SETUP.md`](../docs/ELECTRICAL_SETUP.md) and [`docs/images/charging_track_hub_wiring.svg`](../docs/images/charging_track_hub_wiring.svg) for the full schematic.

| Pin | Function |
| :--- | :--- |
| `GPIO6/7/14/15/21/22` | Onboard ST7789 1.47" IPS LCD (`MOSI/SCLK/CS/DC/RST/BL`) |
| `GPIO8` | Onboard RGB Status LED |
| `GPIO9` | Onboard `BOOT` Button (short = cycle screen, 5s = reset Wi-Fi) |
| `GPIO1` | External `INA219` `SDA` |
| `GPIO2` | External `INA219` `SCL` |
| `GPIO3` | External 5V High-Side Switch `RAIL_EN` (`10kΩ` pull-down!) |
