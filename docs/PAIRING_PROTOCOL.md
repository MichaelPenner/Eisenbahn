# Zero-Touch Train Pairing & Consumer PWA Guide

## 1. Zero-Touch Train Pairing (5V-Rail Pulse Handshake + ESP-NOW)

This protocol lets end users add a **brand-new factory train** (with **zero prior Wi-Fi credentials** and **zero ESPHome knowledge**) simply by setting it on the Charging Track.

### Physical Handshake Sequence

1. User clicks **`🔗 Zug koppeln`** in the **Flotte** tab (calls `POST /api/hub/pair/start`).
2. For up to **60 seconds**, the Hub:
   - Opens an **ESP-NOW pairing window** (listener for `SRPR` request packets).
   - Drives a repeating **4-second 5V pulse pattern** on the copper rails via `PIN_RAIL_EN` (`GPIO3`):
     ```text
     0..300 ms   HIGH (5V)   ┐
     300..500 ms LOW  (0V)   │ 3× 300 ms proof-of-contact pulses
     500..800 ms HIGH (5V)   │ (detected by train on D1 / GPIO1)
     800..1000ms LOW  (0V)   │
     1000..1300ms HIGH (5V)  ┘
     1300..4000ms LOW  (0V)  <- quiet window for ESP-NOW request/offer exchange
     ```
   - INA219 overcurrent (`> 1.35 A`) & short-circuit (`< 4.10 V`) safety checks remain active during every HIGH pulse.
3. The train polls raw `D1` (`GPIO1`) every `25 ms` ([`esphome/common/espnow_pair.h`](../esphome/common/espnow_pair.h)).
   - After detecting **3 consecutive `120..650 ms` pulses**, it sweeps Wi-Fi channels `1..13` broadcasting a packed `PairRequestPacket` (`magic = "SRPR"`).
4. The Hub verifies `version == 1 && pulseCount >= 3`, assigns the next available ID/name (`lok_2` / `"Lok #2"`), broadcasts `train_paired` over WebSocket to the Web UI, and replies twice over ESP-NOW with a packed `PairOfferPacket` (`magic = "SRPO"`) containing:
   - Home Wi-Fi **SSID & password** (or Setup-AP credentials if Hub is in AP mode)
   - **Hub URL** (`http://<ip>` / `http://eisenbahn.local`)
   - **Assigned prefix & display name** (`lok_2`, `"Lok #2"`)
   - **Charging Track NFC UID** (automatically read from the Hub's active track layout!)
5. The train persists everything to NVS (`sr_pair`), writes the STA Wi-Fi credentials directly to flash (`esp_wifi_set_config`), and restarts cleanly. Within ~3 seconds it connects to the home Wi-Fi and appears online in the Fleet tab.

### Wire Packet Structs (Little-Endian, Packed)

- **`PairRequestPacket` (`38 bytes`, magic `"SRPR"`)**: `magic[4]`, `version`, `pulseCount`, `modelType`, `featuresMask`, `mac[6]`, `deviceName[24]`.
- **`PairOfferPacket` (`207 bytes`, magic `"SRPO"`)**: `magic[4]`, `version`, `wifiChannel`, `reserved`, `wifiSsid[33]`, `wifiPass[65]`, `hubHost[40]`, `assignedPrefix[16]`, `assignedName[24]`, `chargerUid[20]`.

### Security Model
- Pairing is **strictly opt-in** (only active during the explicit 60-second window triggered from the UI).
- Requires **physical placement** on the Charging Track (`pulseCount >= 3` verified by the 5V rail MOSFET pattern).
- Automatically closes immediately after pairing succeeds (one train per press) or after 60 seconds.

---

## 2. Consumer PWA ("App without an App Store")

The Hub serves [`manifest.webmanifest`](../manifest.webmanifest) and [`icon-192.png`](../icon-192.png) (`1.8 KB`) directly from LittleFS:

- **No App Store, no developer account, no updates to submit** — updates are delivered automatically whenever the Hub's LittleFS bundle updates.
- **Full-screen standalone experience** with the red/gold locomotive icon on iOS, Android, and desktop.
- **Printed Quick-Start Card flow for customers:**
  1. Plug in the Charging Track (`5V USB-C`).
  2. Scan **QR Code #1** on the Hub display → connects phone to `SmartTrain-Setup` and opens `http://192.168.4.1`.
  3. Enter home Wi-Fi once → Hub switches to `http://eisenbahn.local`.
  4. Tap **`📲 Als App`** in the top bar → follow the 2-tap Home Screen guide (`iOS: Teilen → Zum Home-Bildschirm`, `Android: ⋮ → App installieren`).
  5. *(Optional future boost)*: Register a tiny HTTPS landing redirect like `https://app.yourbrand.com` that redirects to `http://eisenbahn.local` for QR codes printed on the box.
