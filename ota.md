# Over-The-Air (OTA) Updates – Smart Railway

This guide documents wireless firmware and web-UI updates for the **Charging Track Hub**, **Locomotives**, and **Track Accessories**.

---

## 1. Charging Track Hub (`Waveshare ESP32-C6-LCD-1.47`)

- **Hostname:** `eisenbahn.local` *(or hub IP shown on display / router)*
- **ArduinoOTA Port:** `3232`
- **Default OTA Password:** `eisenbahn-ota` *(defined as `HUB_OTA_PASSWORD` in [`hub/include/pin_config.h`](hub/include/pin_config.h))*
- **Firmware Version:** `1.2.0` (`HUB_FW_VERSION`)

### 4 MB Dual-OTA Partition Layout (`hub/partitions_4mb_hub.csv`)

| Partition | Type / SubType | Offset | Size | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `nvs` | `data/nvs` | `0x9000` | `20 KB` | Saved Wi-Fi, schedule & sleep settings |
| `otadata` | `data/ota` | `0xE000` | `8 KB` | Active OTA boot slot pointer |
| `app0` | `app/ota_0` | `0x10000` | `1.81 MB` (`0x1D0000` = `1,900,544 B`) | Hub firmware slot A |
| `app1` | `app/ota_1` | `0x1E0000` | `1.81 MB` (`0x1D0000` = `1,900,544 B`) | Hub firmware slot B |
| `littlefs` | `data/spiffs` | `0x3B0000` | `320 KB` (`0x50000` = `327,680 B`) | Offline gzipped Web App (`hub/data/`) |

> **One-Time USB Migration Required:**  
> Boards originally flashed with the old single-slot partition table (`app0 = 2.5 MB`) must be flashed **once via USB** to install the Dual-OTA partition table:
> ```powershell
> py -3 tools/build_hub_web.py
> & "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run -d hub -t uploadfs
> & "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run -d hub -t upload
> ```
> Every update after that works **100% wirelessly** (even while the Hub is enclosed inside the Charging Track).

### Method A: PlatformIO CLI OTA (`espota`)

```powershell
# 1. Wireless firmware update (app0 <-> app1)
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run -d hub -e waveshare_esp32c6_lcd_147_ota -t upload

# 2. Rebuild & wirelessly update offline Web UI (LittleFS)
py -3 tools/build_hub_web.py
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run -d hub -e waveshare_esp32c6_lcd_147_ota -t uploadfs

# Optional: target explicit IP if mDNS (.local) is blocked on your network
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run -d hub -e waveshare_esp32c6_lcd_147_ota -t upload --upload-port 192.168.178.XX
```

### Method B: Browser Web-UI OTA (Zero Tools Needed)

1. Open `http://eisenbahn.local` → click **`⚙️` Einstellungen** → **Hub OTA-Update**.
2. Choose target:
   - **`Firmware (firmware.bin)`** → `hub\.pio\build\waveshare_esp32c6_lcd_147\firmware.bin`
   - **`Web-Oberfläche (littlefs.bin)`** → `hub\.pio\build\waveshare_esp32c6_lcd_147\littlefs.bin` *(generate via `pio run -d hub -t buildfs`)*
3. Enter OTA password (`eisenbahn-ota`) and click **`⬆️ Hochladen & Flashen`**.
4. The Hub automatically cuts the 5V charging rail, wakes the display, disables Wi-Fi modem-sleep, writes the image, responds `{"ok":true,"rebooting":true}`, and restarts cleanly.

### Method C: REST API (`curl` / PowerShell)

```powershell
# Firmware upload
curl.exe -X POST -H "X-OTA-Password: eisenbahn-ota" `
  -F "update=@hub\.pio\build\waveshare_esp32c6_lcd_147\firmware.bin" `
  http://eisenbahn.local/api/hub/ota

# LittleFS Web-UI upload
curl.exe -X POST -H "X-OTA-Password: eisenbahn-ota" `
  -F "update=@hub\.pio\build\waveshare_esp32c6_lcd_147\littlefs.bin" `
  http://eisenbahn.local/api/hub/ota-fs
```

> **Security Tip:** Before deploying outside your private home LAN, change `HUB_OTA_PASSWORD` in [`hub/include/pin_config.h`](hub/include/pin_config.h) and update `--auth=` in [`hub/platformio.ini`](hub/platformio.ini) to match.

---

## 2. Locomotives (`Seeed Studio XIAO ESP32-C6` — ESPHome)

- **Config files:** [`esphome/lok_1.yaml`](esphome/lok_1.yaml) + [`esphome/common/train_base.yaml`](esphome/common/train_base.yaml)
- **Last observed address:** `lok-1.local` (`192.168.178.145`)
- **Built-in OTA methods:** Both **ESPHome native OTA** and **Browser Web-Server OTA** (`http://lok-1.local/`) are enabled.

> **Deep Sleep Tip:**  
> Before starting an OTA update on a train with Deep Sleep enabled, wake it first:
> - Click **`☀️ Alle Züge wecken`** in the Stellwerk Web UI (or place it on the powered Charging Track), and optionally switch **`Deep Sleep Enabled`** off in the train's web page (`http://lok-1.local/`).
> - As soon as OTA starts, `ota.on_begin` automatically disables Deep Sleep and stops the motor, steam, and audio loops.

### Method A: Home Assistant ESPHome Dashboard (Recommended)
1. Copy/sync `esphome/lok_1.yaml` and `esphome/common/train_base.yaml` into your Home Assistant `/config/esphome/` folder (using your existing `secrets.yaml`).
2. Click **Install → Wirelessly** on `lok-1`.

### Method B: Local ESPHome CLI
Requires `esphome` installed locally (`pip install esphome`) and `esphome/secrets.yaml` containing `wifi_ssid`, `wifi_password`, `api_encryption_key`, `ota_password`, and `fallback_ap_password`:
```powershell
esphome run esphome/lok_1.yaml --device lok-1.local
# or explicit IP:
esphome run esphome/lok_1.yaml --device 192.168.178.145
```

### Method C: Direct Browser Web-OTA
1. Compile the `.bin` once via ESPHome Dashboard or CLI (`firmware.ota.bin`).
2. Open `http://lok-1.local/` in a browser and upload the `.bin` directly in the **OTA Update** section.

---

## 3. Track Accessories (ESPHome)

All accessories use the same ESPHome OTA workflow (no Deep Sleep):

| Device | Hostname | Config |
| :--- | :--- | :--- |
| Motorized Switch #1 | `weiche-1.local` | [`esphome/weiche_1.yaml`](esphome/weiche_1.yaml) |
| Railway Gate #1 | `schranke-1.local` | [`esphome/schranke_1.yaml`](esphome/schranke_1.yaml) |
| Castle Gate #1 | `burgtor-1.local` | [`esphome/burgtor_1.yaml`](esphome/burgtor_1.yaml) |
| Bascule Bridge | `klappbruecke.local` | [`esphome/klappbruecke.yaml`](esphome/klappbruecke.yaml) |

---

## 4. Troubleshooting

- **`eisenbahn.local` does not resolve:** Pass `--upload-port <HUB_IP>` (check your router DHCP list or Hub display).
- **Windows Firewall blocks `espota`:** Allow inbound UDP/TCP reply on Python (`python.exe` in `.platformio\penv\Scripts\`) on your private network profile.
- **Hub HTTP OTA returns `401 unauthorized`:** Verify `X-OTA-Password` matches `HUB_OTA_PASSWORD` (`eisenbahn-ota`).
- **Hub OTA fails with `Not enough space`:** Make sure the Hub was migrated once via USB to the Dual-OTA partition table (`hub/partitions_4mb_hub.csv`) and `firmware.bin` is `≤ 1,900,544 bytes` (`0x1D0000`).
- **Train OTA times out:** Ensure the train is awake (not in Deep Sleep) and check signal strength at `http://lok-1.local/`.
