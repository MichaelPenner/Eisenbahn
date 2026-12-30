#pragma once

// =============================================================================
// Waveshare ESP32-C6-LCD-1.47 Official Pinout & Hub Configuration
// =============================================================================

// Onboard 1.47" IPS ST7789 Display (172 x 320 portrait -> 320 x 172 landscape)
#define PIN_LCD_MOSI       6
#define PIN_LCD_SCLK       7
#define PIN_LCD_CS         14
#define PIN_LCD_DC         15
#define PIN_LCD_RST        21
#define PIN_LCD_BL         22

#define LCD_NATIVE_WIDTH   172
#define LCD_NATIVE_HEIGHT  320
#define LCD_WIDTH          320
#define LCD_HEIGHT         172
#define LCD_OFFSET_X       34   // ST7789 172x320 native column offset (240 - 172) / 2
#define LCD_OFFSET_Y       0
#define LCD_ROTATION       1    // 1 or 3 for landscape orientation along the track

// Onboard TF/MicroSD Card (reserved for future sound packs / large layouts)
#define PIN_TF_CS          4
#define PIN_TF_MISO        5

// Onboard RGB LED (WS2812 diffuser) & BOOT button
#define PIN_RGB_LED        8
#define PIN_BOOT_BTN       9

// External Smart Charging Rail & INA219 Sensor (non-strapping expansion pins)
#define PIN_I2C_SDA        1
#define PIN_I2C_SCL        2
#define PIN_RAIL_EN        3    // HIGH = 5V rail ON, LOW = 5V rail OFF (external 10k pull-down!)
#define PIN_AUX_IO         0    // Reserved (external push-button or hall sensor)

#define INA219_I2C_ADDR    0x40

// Charging Rail Safety & Telemetry Thresholds
#define RAIL_OVERCURRENT_MA       1350.0f
#define RAIL_OVERCURRENT_HOLD_MS  150
#define RAIL_BROWNOUT_V           4.10f
#define RAIL_CHARGING_THRESH_MA   45.0f
#define RAIL_BOOT_DELAY_MS        300
#define RAIL_NFC_GRACE_MS         20000UL
#define RAIL_MANUAL_WAKE_MS       30000UL
#define RAIL_IDLE_OFF_MS          10000UL
#define RAIL_IDLE_CURR_MA         30.0f

// Hub Identity, OTA & Default Onboarding AP
#define HUB_FW_VERSION     "1.2.0"
#define HUB_MDNS_NAME      "eisenbahn"
#define HUB_OTA_PORT       3232
#define HUB_OTA_PASSWORD   "eisenbahn-ota"
#define HUB_AP_SSID        "SmartTrain-Setup"
#define HUB_AP_PASSWORD    "eisenbahn123"
#define HUB_AP_QR_PAYLOAD  "WIFI:T:WPA;S:SmartTrain-Setup;P:eisenbahn123;;"
#define HUB_MAX_TRAINS     4
#define HUB_MAX_DEVICES    12
#define HUB_MAX_TILES      80
#define HUB_MAX_SCHEDULES  4
#define HUB_CMD_QUEUE_LEN  24
