#include "display_ui.h"

#include <Adafruit_NeoPixel.h>
#include <LovyanGFX.hpp>
#include <lvgl.h>

#include "pin_config.h"

// =============================================================================
// LovyanGFX Driver for Waveshare ESP32-C6-LCD-1.47 (ST7789V3 172 x 320)
// =============================================================================
class Panel_WaveshareST7789_147 : public lgfx::Panel_ST7789 {
 public:
  void clearFullGram() {
    if (!_bus) return;
    startWrite();
    write_command(CMD_MADCTL);
    writeData(_cfg.rgb_order ? MAD_RGB : MAD_BGR, 1);
    write_command(CMD_CASET);
    static constexpr uint8_t caset[4] = {0x00, 0x00, 0x00, 0xEF};  // 0..239
    _bus->writeBytes(caset, 4, true, false);
    write_command(CMD_RASET);
    static constexpr uint8_t raset[4] = {0x00, 0x00, 0x01, 0x3F};  // 0..319
    _bus->writeBytes(raset, 4, true, false);
    write_command(CMD_RAMWR);
    _bus->writeDataRepeat(0x0000, 16, 240u * 320u);
    _bus->flush();
    endWrite();
    _xs = _xe = _ys = _ye = INT16_MAX;
  }

 protected:
  const uint8_t* getInitCommands(uint8_t listno) const override {
    static constexpr uint8_t list0[] = {
        CMD_PORCTRL,  5, 0x0C, 0x0C, 0x00, 0x33, 0x33,
        CMD_GCTRL,    1, 0x35,
        CMD_VCOMS,    1, 0x35,
        CMD_LCMCTRL,  1, 0x2C,
        CMD_VDVVRHEN, 1, 0x01,
        CMD_VRHS,     1, 0x13,
        CMD_VDVSET,   1, 0x20,
        CMD_FRCTR2,   1, 0x0F,
        CMD_PWCTRL1,  2, 0xA4, 0xA1,
        0xD6,         1, 0xA1,
        CMD_PVGAMCTRL, 14, 0xF0, 0x00, 0x04, 0x04, 0x04, 0x05, 0x29,
                           0x33, 0x3E, 0x38, 0x12, 0x12, 0x28, 0x30,
        CMD_NVGAMCTRL, 14, 0xF0, 0x07, 0x0A, 0x0D, 0x0B, 0x07, 0x28,
                           0x33, 0x3E, 0x36, 0x14, 0x14, 0x29, 0x32,
        CMD_SLPOUT,   0 + CMD_INIT_DELAY, 120,
        CMD_NORON,    0,
        CMD_IDMOFF,   0,
        CMD_DISPON,   0 + CMD_INIT_DELAY, 20,
        0xFF, 0xFF,
    };
    switch (listno) {
      case 0:
        return list0;
      default:
        return nullptr;
    }
  }
};

class LGFX_WaveshareC6_147 : public lgfx::LGFX_Device {
  Panel_WaveshareST7789_147 panel_;
  lgfx::Bus_SPI bus_;
  lgfx::Light_PWM light_;

 public:
  void clearFullGram() { panel_.clearFullGram(); }

  LGFX_WaveshareC6_147() {
    {
      auto cfg = bus_.config();
      cfg.spi_host = SPI2_HOST;
      cfg.spi_mode = 0;
      cfg.freq_write = 20000000;
      cfg.freq_read = 16000000;
      cfg.spi_3wire = false;
      cfg.use_lock = true;
      cfg.dma_channel = 0;
      cfg.pin_sclk = PIN_LCD_SCLK;
      cfg.pin_mosi = PIN_LCD_MOSI;
      cfg.pin_miso = -1;
      cfg.pin_dc = PIN_LCD_DC;
      bus_.config(cfg);
      panel_.setBus(&bus_);
    }
    {
      auto cfg = panel_.config();
      cfg.pin_cs = PIN_LCD_CS;
      cfg.pin_rst = PIN_LCD_RST;
      cfg.pin_busy = -1;
      cfg.memory_width = 240;
      cfg.memory_height = 320;
      cfg.panel_width = LCD_NATIVE_WIDTH;
      cfg.panel_height = LCD_NATIVE_HEIGHT;
      cfg.offset_x = LCD_OFFSET_X;
      cfg.offset_y = LCD_OFFSET_Y;
      cfg.offset_rotation = 0;
      cfg.dummy_read_pixel = 8;
      cfg.dummy_read_bits = 1;
      cfg.readable = false;
      cfg.invert = true;
      cfg.rgb_order = false;
      cfg.dlen_16bit = false;
      cfg.bus_shared = false;
      panel_.config(cfg);
    }
    {
      auto cfg = light_.config();
      cfg.pin_bl = PIN_LCD_BL;
      cfg.invert = false;
      cfg.freq = 44100;
      cfg.pwm_channel = 1;
      light_.config(cfg);
      panel_.setLight(&light_);
    }
    setPanel(&panel_);
  }
};

static LGFX_WaveshareC6_147 g_lcd;
static Adafruit_NeoPixel g_rgb(1, PIN_RGB_LED, NEO_GRB + NEO_KHZ800);

static lv_disp_draw_buf_t g_drawBuf;
static lv_color_t g_buf1[LCD_WIDTH * 24];

// Screens & Dynamic Widgets
static lv_obj_t* g_scrSetup = nullptr;
static lv_obj_t* g_scrDash = nullptr;
static lv_obj_t* g_scrQr = nullptr;
static lv_obj_t* g_faultOverlay = nullptr;

static lv_obj_t* g_dashNetLbl = nullptr;
static lv_obj_t* g_dashPwrBadge = nullptr;
static lv_obj_t* g_dashPwrLbl = nullptr;
static lv_obj_t* g_chgTitle = nullptr;
static lv_obj_t* g_chgBar = nullptr;
static lv_obj_t* g_chgPct = nullptr;
static lv_obj_t* g_chgMetrics = nullptr;
static lv_obj_t* g_chgDot = nullptr;
static lv_obj_t* g_trainRows[3] = {nullptr, nullptr, nullptr};
static lv_obj_t* g_trainNames[3] = {nullptr, nullptr, nullptr};
static lv_obj_t* g_trainDots[3] = {nullptr, nullptr, nullptr};
static lv_obj_t* g_trainBars[3] = {nullptr, nullptr, nullptr};
static lv_obj_t* g_trainStats[3] = {nullptr, nullptr, nullptr};
static lv_obj_t* g_dashAlertLbl = nullptr;

static lv_obj_t* g_qrUrlCanvas = nullptr;
static lv_obj_t* g_qrUrlText = nullptr;
static lv_obj_t* g_qrSsidText = nullptr;
static lv_obj_t* g_qrClientsText = nullptr;
static String g_lastQrUrl = "";

static lv_obj_t* g_faultTitle = nullptr;
static lv_obj_t* g_faultDesc = nullptr;

static void setLabelIfChanged_(lv_obj_t* lbl, const char* text) {
  if (!lbl || !text) return;
  const char* cur = lv_label_get_text(lbl);
  if (!cur || strcmp(cur, text) != 0) {
    lv_label_set_text(lbl, text);
  }
}

static void setBarIfChanged_(lv_obj_t* bar, int32_t val) {
  if (!bar) return;
  if (lv_bar_get_value(bar) != val) {
    lv_bar_set_value(bar, val, LV_ANIM_OFF);
  }
}

static void dispFlushCb_(lv_disp_drv_t* disp, const lv_area_t* area, lv_color_t* color_p) {
  const uint32_t w = (uint32_t)(area->x2 - area->x1 + 1);
  const uint32_t h = (uint32_t)(area->y2 - area->y1 + 1);
  g_lcd.pushImage(area->x1, area->y1, w, h, (const lgfx::swap565_t*)&color_p->full);
  lv_disp_flush_ready(disp);
}

static lv_color_t batteryColor_(int pct, bool charging) {
  if (charging) return lv_color_hex(0x38BDF8);
  if (pct <= 20) return lv_color_hex(0xEF4444);
  if (pct <= 45) return lv_color_hex(0xF59E0B);
  return lv_color_hex(0x22C55E);
}

void DisplayUI::begin() {
  g_rgb.begin();
  g_rgb.setBrightness(64);
  lastLedMs_ = 0;
  lastLedPacked_ = 0xFFFFFFFF;
  updateBootLed();

  pinMode(PIN_TF_CS, OUTPUT);
  digitalWrite(PIN_TF_CS, HIGH);

  g_lcd.init();
  g_lcd.setBrightness(0);
  g_lcd.clearFullGram();
  g_lcd.setRotation(LCD_ROTATION);
  g_lcd.fillScreen(TFT_BLACK);

  lv_init();
  lv_disp_draw_buf_init(&g_drawBuf, g_buf1, nullptr, LCD_WIDTH * 24);

  static lv_disp_drv_t dispDrv;
  lv_disp_drv_init(&dispDrv);
  dispDrv.hor_res = LCD_WIDTH;
  dispDrv.ver_res = LCD_HEIGHT;
  dispDrv.flush_cb = dispFlushCb_;
  dispDrv.draw_buf = &g_drawBuf;
  lv_disp_drv_register(&dispDrv);

  buildSetupScreen_();
  buildDashboardScreen_();
  buildQrInfoScreen_();
  buildFaultOverlay_();

  showScreen_(HubScreen::SETUP_AP);
  lv_timer_handler();
  g_lcd.setBrightness(180);
  Serial.println("[HUB] Display ready: ST7789V3 320x172 @ 20MHz (full GRAM cleared)");
}

void DisplayUI::buildSetupScreen_() {
  g_scrSetup = lv_obj_create(nullptr);
  lv_obj_set_style_bg_color(g_scrSetup, lv_color_hex(0x0F172A), 0);
  lv_obj_set_style_border_width(g_scrSetup, 0, 0);
  lv_obj_clear_flag(g_scrSetup, LV_OBJ_FLAG_SCROLLABLE);

  // Left: Scannable Wi-Fi Setup QR Code
  lv_obj_t* qrCard = lv_obj_create(g_scrSetup);
  lv_obj_set_size(qrCard, 126, 126);
  lv_obj_set_pos(qrCard, 12, 23);
  lv_obj_set_style_bg_color(qrCard, lv_color_hex(0xFFFFFF), 0);
  lv_obj_set_style_radius(qrCard, 10, 0);
  lv_obj_set_style_pad_all(qrCard, 7, 0);
  lv_obj_set_style_border_width(qrCard, 0, 0);
  lv_obj_clear_flag(qrCard, LV_OBJ_FLAG_SCROLLABLE);

  lv_obj_t* qr = lv_qrcode_create(qrCard, 112, lv_color_hex(0x000000), lv_color_hex(0xFFFFFF));
  lv_qrcode_update(qr, HUB_AP_QR_PAYLOAD, strlen(HUB_AP_QR_PAYLOAD));
  lv_obj_center(qr);

  // Right: Guided Setup Steps
  lv_obj_t* title = lv_label_create(g_scrSetup);
  lv_label_set_text(title, "SmartTrain Setup");
  lv_obj_set_style_text_font(title, &lv_font_montserrat_16, 0);
  lv_obj_set_style_text_color(title, lv_color_hex(0x38BDF8), 0);
  lv_obj_set_pos(title, 150, 14);

  lv_obj_t* step1 = lv_label_create(g_scrSetup);
  lv_label_set_text(step1, "1. QR scannen / WLAN:");
  lv_obj_set_style_text_font(step1, &lv_font_montserrat_12, 0);
  lv_obj_set_style_text_color(step1, lv_color_hex(0x94A3B8), 0);
  lv_obj_set_pos(step1, 150, 40);

  lv_obj_t* ssidLbl = lv_label_create(g_scrSetup);
  lv_label_set_text(ssidLbl, HUB_AP_SSID);
  lv_obj_set_style_text_font(ssidLbl, &lv_font_montserrat_14, 0);
  lv_obj_set_style_text_color(ssidLbl, lv_color_hex(0xF8FAFC), 0);
  lv_obj_set_pos(ssidLbl, 150, 56);

  lv_obj_t* pwLbl = lv_label_create(g_scrSetup);
  lv_label_set_text(pwLbl, "PW: " HUB_AP_PASSWORD);
  lv_obj_set_style_text_font(pwLbl, &lv_font_montserrat_12, 0);
  lv_obj_set_style_text_color(pwLbl, lv_color_hex(0xFDE047), 0);
  lv_obj_set_pos(pwLbl, 150, 76);

  lv_obj_t* step2 = lv_label_create(g_scrSetup);
  lv_label_set_text(step2, "2. Browser oeffnen:");
  lv_obj_set_style_text_font(step2, &lv_font_montserrat_12, 0);
  lv_obj_set_style_text_color(step2, lv_color_hex(0x94A3B8), 0);
  lv_obj_set_pos(step2, 150, 102);

  lv_obj_t* urlLbl = lv_label_create(g_scrSetup);
  lv_label_set_text(urlLbl, "http://192.168.4.1");
  lv_obj_set_style_text_font(urlLbl, &lv_font_montserrat_14, 0);
  lv_obj_set_style_text_color(urlLbl, lv_color_hex(0x4ADE80), 0);
  lv_obj_set_pos(urlLbl, 150, 118);

  lv_obj_t* hint = lv_label_create(g_scrSetup);
  lv_label_set_text(hint, "BOOT-Taste: Ansicht wechseln");
  lv_obj_set_style_text_font(hint, &lv_font_montserrat_12, 0);
  lv_obj_set_style_text_color(hint, lv_color_hex(0x64748B), 0);
  lv_obj_set_pos(hint, 150, 146);
}

void DisplayUI::buildDashboardScreen_() {
  g_scrDash = lv_obj_create(nullptr);
  lv_obj_set_style_bg_color(g_scrDash, lv_color_hex(0x0B1120), 0);
  lv_obj_set_style_border_width(g_scrDash, 0, 0);
  lv_obj_clear_flag(g_scrDash, LV_OBJ_FLAG_SCROLLABLE);

  // Top Header Bar
  lv_obj_t* hdr = lv_obj_create(g_scrDash);
  lv_obj_set_size(hdr, 308, 24);
  lv_obj_set_pos(hdr, 6, 4);
  lv_obj_set_style_bg_color(hdr, lv_color_hex(0x1E293B), 0);
  lv_obj_set_style_radius(hdr, 6, 0);
  lv_obj_set_style_border_width(hdr, 0, 0);
  lv_obj_set_style_pad_all(hdr, 0, 0);
  lv_obj_clear_flag(hdr, LV_OBJ_FLAG_SCROLLABLE);

  g_dashNetLbl = lv_label_create(hdr);
  lv_label_set_text(g_dashNetLbl, "SmartTrain | eisenbahn.local");
  lv_obj_set_style_text_font(g_dashNetLbl, &lv_font_montserrat_12, 0);
  lv_obj_set_style_text_color(g_dashNetLbl, lv_color_hex(0xE2E8F0), 0);
  lv_obj_align(g_dashNetLbl, LV_ALIGN_LEFT_MID, 8, 0);

  g_dashPwrBadge = lv_obj_create(hdr);
  lv_obj_set_size(g_dashPwrBadge, 52, 18);
  lv_obj_align(g_dashPwrBadge, LV_ALIGN_RIGHT_MID, -4, 0);
  lv_obj_set_style_bg_color(g_dashPwrBadge, lv_color_hex(0x16A34A), 0);
  lv_obj_set_style_radius(g_dashPwrBadge, 5, 0);
  lv_obj_set_style_border_width(g_dashPwrBadge, 0, 0);
  lv_obj_set_style_pad_all(g_dashPwrBadge, 0, 0);
  lv_obj_clear_flag(g_dashPwrBadge, LV_OBJ_FLAG_SCROLLABLE);

  g_dashPwrLbl = lv_label_create(g_dashPwrBadge);
  lv_label_set_text(g_dashPwrLbl, "5V AN");
  lv_obj_set_style_text_font(g_dashPwrLbl, &lv_font_montserrat_12, 0);
  lv_obj_set_style_text_color(g_dashPwrLbl, lv_color_hex(0xFFFFFF), 0);
  lv_obj_center(g_dashPwrLbl);

  // Left Card: Charging Station & INA219 Live Readout
  lv_obj_t* chgCard = lv_obj_create(g_scrDash);
  lv_obj_set_size(chgCard, 134, 114);
  lv_obj_set_pos(chgCard, 6, 33);
  lv_obj_set_style_bg_color(chgCard, lv_color_hex(0x131F35), 0);
  lv_obj_set_style_border_color(chgCard, lv_color_hex(0x2563EB), 0);
  lv_obj_set_style_border_width(chgCard, 1, 0);
  lv_obj_set_style_radius(chgCard, 8, 0);
  lv_obj_set_style_pad_all(chgCard, 8, 0);
  lv_obj_clear_flag(chgCard, LV_OBJ_FLAG_SCROLLABLE);

  lv_obj_t* chgHdr = lv_label_create(chgCard);
  lv_label_set_text(chgHdr, "LADEGLEIS");
  lv_obj_set_style_text_font(chgHdr, &lv_font_montserrat_12, 0);
  lv_obj_set_style_text_color(chgHdr, lv_color_hex(0x38BDF8), 0);
  lv_obj_set_pos(chgHdr, 0, 0);

  g_chgDot = lv_obj_create(chgCard);
  lv_obj_set_size(g_chgDot, 10, 10);
  lv_obj_set_pos(g_chgDot, 106, 2);
  lv_obj_set_style_radius(g_chgDot, LV_RADIUS_CIRCLE, 0);
  lv_obj_set_style_bg_color(g_chgDot, lv_color_hex(0x475569), 0);
  lv_obj_set_style_border_width(g_chgDot, 0, 0);
  lv_obj_clear_flag(g_chgDot, LV_OBJ_FLAG_SCROLLABLE);

  g_chgTitle = lv_label_create(chgCard);
  lv_label_set_text(g_chgTitle, "Bereit");
  lv_obj_set_style_text_font(g_chgTitle, &lv_font_montserrat_14, 0);
  lv_obj_set_style_text_color(g_chgTitle, lv_color_hex(0xF8FAFC), 0);
  lv_obj_set_width(g_chgTitle, 116);
  lv_label_set_long_mode(g_chgTitle, LV_LABEL_LONG_DOT);
  lv_obj_set_pos(g_chgTitle, 0, 20);

  g_chgPct = lv_label_create(chgCard);
  lv_label_set_text(g_chgPct, "-- %");
  lv_obj_set_style_text_font(g_chgPct, &lv_font_montserrat_20, 0);
  lv_obj_set_style_text_color(g_chgPct, lv_color_hex(0x38BDF8), 0);
  lv_obj_set_pos(g_chgPct, 0, 42);

  g_chgBar = lv_bar_create(chgCard);
  lv_obj_set_size(g_chgBar, 116, 10);
  lv_obj_set_pos(g_chgBar, 0, 68);
  lv_bar_set_range(g_chgBar, 0, 100);
  lv_bar_set_value(g_chgBar, 0, LV_ANIM_OFF);
  lv_obj_set_style_bg_color(g_chgBar, lv_color_hex(0x1E293B), LV_PART_MAIN);
  lv_obj_set_style_bg_color(g_chgBar, lv_color_hex(0x38BDF8), LV_PART_INDICATOR);
  lv_obj_set_style_radius(g_chgBar, 5, LV_PART_MAIN);
  lv_obj_set_style_radius(g_chgBar, 5, LV_PART_INDICATOR);

  g_chgMetrics = lv_label_create(chgCard);
  lv_label_set_text(g_chgMetrics, "0 mA | 0.00 V");
  lv_obj_set_style_text_font(g_chgMetrics, &lv_font_montserrat_12, 0);
  lv_obj_set_style_text_color(g_chgMetrics, lv_color_hex(0x94A3B8), 0);
  lv_obj_set_pos(g_chgMetrics, 0, 82);

  // Right Card: Fleet Overview (up to 3 trains)
  lv_obj_t* fleetCard = lv_obj_create(g_scrDash);
  lv_obj_set_size(fleetCard, 168, 114);
  lv_obj_set_pos(fleetCard, 146, 33);
  lv_obj_set_style_bg_color(fleetCard, lv_color_hex(0x131F35), 0);
  lv_obj_set_style_border_color(fleetCard, lv_color_hex(0x334155), 0);
  lv_obj_set_style_border_width(fleetCard, 1, 0);
  lv_obj_set_style_radius(fleetCard, 8, 0);
  lv_obj_set_style_pad_all(fleetCard, 7, 0);
  lv_obj_clear_flag(fleetCard, LV_OBJ_FLAG_SCROLLABLE);

  lv_obj_t* fleetHdr = lv_label_create(fleetCard);
  lv_label_set_text(fleetHdr, "ZUG-FLOTTE");
  lv_obj_set_style_text_font(fleetHdr, &lv_font_montserrat_12, 0);
  lv_obj_set_style_text_color(fleetHdr, lv_color_hex(0xF59E0B), 0);
  lv_obj_set_pos(fleetHdr, 0, 0);

  for (int i = 0; i < 3; i++) {
    lv_obj_t* row = lv_obj_create(fleetCard);
    g_trainRows[i] = row;
    lv_obj_set_size(row, 152, 26);
    lv_obj_set_pos(row, 0, 18 + i * 28);
    lv_obj_set_style_bg_color(row, lv_color_hex(0x1E293B), 0);
    lv_obj_set_style_radius(row, 5, 0);
    lv_obj_set_style_border_width(row, 0, 0);
    lv_obj_set_style_pad_all(row, 0, 0);
    lv_obj_clear_flag(row, LV_OBJ_FLAG_SCROLLABLE);

    g_trainDots[i] = lv_obj_create(row);
    lv_obj_set_size(g_trainDots[i], 7, 7);
    lv_obj_set_pos(g_trainDots[i], 5, 5);
    lv_obj_set_style_radius(g_trainDots[i], LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_color(g_trainDots[i], lv_color_hex(0x475569), 0);
    lv_obj_set_style_border_width(g_trainDots[i], 0, 0);
    lv_obj_clear_flag(g_trainDots[i], LV_OBJ_FLAG_SCROLLABLE);

    g_trainNames[i] = lv_label_create(row);
    lv_label_set_text(g_trainNames[i], "-");
    lv_obj_set_style_text_font(g_trainNames[i], &lv_font_montserrat_12, 0);
    lv_obj_set_style_text_color(g_trainNames[i], lv_color_hex(0xF1F5F9), 0);
    lv_obj_set_width(g_trainNames[i], 78);
    lv_label_set_long_mode(g_trainNames[i], LV_LABEL_LONG_CLIP);
    lv_obj_set_pos(g_trainNames[i], 15, 2);

    g_trainStats[i] = lv_label_create(row);
    lv_label_set_text(g_trainStats[i], "--%");
    lv_obj_set_style_text_font(g_trainStats[i], &lv_font_montserrat_12, 0);
    lv_obj_set_style_text_color(g_trainStats[i], lv_color_hex(0x94A3B8), 0);
    lv_obj_align(g_trainStats[i], LV_ALIGN_TOP_RIGHT, -5, 2);

    g_trainBars[i] = lv_bar_create(row);
    lv_obj_set_size(g_trainBars[i], 142, 4);
    lv_obj_set_pos(g_trainBars[i], 5, 19);
    lv_bar_set_range(g_trainBars[i], 0, 100);
    lv_obj_set_style_bg_color(g_trainBars[i], lv_color_hex(0x0F172A), LV_PART_MAIN);
    lv_obj_set_style_bg_color(g_trainBars[i], lv_color_hex(0x22C55E), LV_PART_INDICATOR);
  }

  // Bottom Status Strip
  g_dashAlertLbl = lv_label_create(g_scrDash);
  lv_label_set_text(g_dashAlertLbl, "Alles bereit | BOOT-Taste fuer QR-Code");
  lv_obj_set_style_text_font(g_dashAlertLbl, &lv_font_montserrat_12, 0);
  lv_obj_set_style_text_color(g_dashAlertLbl, lv_color_hex(0x64748B), 0);
  lv_obj_set_pos(g_dashAlertLbl, 8, 152);
}

void DisplayUI::buildQrInfoScreen_() {
  g_scrQr = lv_obj_create(nullptr);
  lv_obj_set_style_bg_color(g_scrQr, lv_color_hex(0x0F172A), 0);
  lv_obj_set_style_border_width(g_scrQr, 0, 0);
  lv_obj_clear_flag(g_scrQr, LV_OBJ_FLAG_SCROLLABLE);

  lv_obj_t* qrCard = lv_obj_create(g_scrQr);
  lv_obj_set_size(qrCard, 126, 126);
  lv_obj_set_pos(qrCard, 12, 23);
  lv_obj_set_style_bg_color(qrCard, lv_color_hex(0xFFFFFF), 0);
  lv_obj_set_style_radius(qrCard, 10, 0);
  lv_obj_set_style_pad_all(qrCard, 7, 0);
  lv_obj_set_style_border_width(qrCard, 0, 0);
  lv_obj_clear_flag(qrCard, LV_OBJ_FLAG_SCROLLABLE);

  g_qrUrlCanvas = lv_qrcode_create(qrCard, 112, lv_color_hex(0x000000), lv_color_hex(0xFFFFFF));
  const char* initUrl = "http://eisenbahn.local";
  lv_qrcode_update(g_qrUrlCanvas, initUrl, strlen(initUrl));
  lv_obj_center(g_qrUrlCanvas);
  g_lastQrUrl = initUrl;

  lv_obj_t* title = lv_label_create(g_scrQr);
  lv_label_set_text(title, "Stellwerk oeffnen");
  lv_obj_set_style_text_font(title, &lv_font_montserrat_16, 0);
  lv_obj_set_style_text_color(title, lv_color_hex(0x4ADE80), 0);
  lv_obj_set_pos(title, 150, 18);

  g_qrUrlText = lv_label_create(g_scrQr);
  lv_label_set_text(g_qrUrlText, initUrl);
  lv_obj_set_style_text_font(g_qrUrlText, &lv_font_montserrat_14, 0);
  lv_obj_set_style_text_color(g_qrUrlText, lv_color_hex(0x38BDF8), 0);
  lv_obj_set_pos(g_qrUrlText, 150, 48);

  g_qrSsidText = lv_label_create(g_scrQr);
  lv_label_set_text(g_qrSsidText, "WLAN: " HUB_AP_SSID);
  lv_obj_set_style_text_font(g_qrSsidText, &lv_font_montserrat_12, 0);
  lv_obj_set_style_text_color(g_qrSsidText, lv_color_hex(0xCBD5E1), 0);
  lv_obj_set_pos(g_qrSsidText, 150, 82);

  g_qrClientsText = lv_label_create(g_scrQr);
  lv_label_set_text(g_qrClientsText, "Clients: 0 | FW v" HUB_FW_VERSION);
  lv_obj_set_style_text_font(g_qrClientsText, &lv_font_montserrat_12, 0);
  lv_obj_set_style_text_color(g_qrClientsText, lv_color_hex(0x94A3B8), 0);
  lv_obj_set_pos(g_qrClientsText, 150, 108);

  lv_obj_t* hint = lv_label_create(g_scrQr);
  lv_label_set_text(hint, "BOOT: zurueck zum Dashboard");
  lv_obj_set_style_text_font(hint, &lv_font_montserrat_12, 0);
  lv_obj_set_style_text_color(hint, lv_color_hex(0x64748B), 0);
  lv_obj_set_pos(hint, 150, 144);
}

void DisplayUI::buildFaultOverlay_() {
  g_faultOverlay = lv_obj_create(lv_layer_top());
  lv_obj_set_size(g_faultOverlay, LCD_WIDTH, LCD_HEIGHT);
  lv_obj_set_pos(g_faultOverlay, 0, 0);
  lv_obj_set_style_bg_color(g_faultOverlay, lv_color_hex(0x7F1D1D), 0);
  lv_obj_set_style_bg_opa(g_faultOverlay, LV_OPA_90, 0);
  lv_obj_set_style_border_color(g_faultOverlay, lv_color_hex(0xEF4444), 0);
  lv_obj_set_style_border_width(g_faultOverlay, 4, 0);
  lv_obj_set_style_radius(g_faultOverlay, 8, 0);
  lv_obj_clear_flag(g_faultOverlay, LV_OBJ_FLAG_SCROLLABLE);

  g_faultTitle = lv_label_create(g_faultOverlay);
  lv_label_set_text(g_faultTitle, "KURZSCHLUSS!");
  lv_obj_set_style_text_font(g_faultTitle, &lv_font_montserrat_20, 0);
  lv_obj_set_style_text_color(g_faultTitle, lv_color_hex(0xFFFFFF), 0);
  lv_obj_align(g_faultTitle, LV_ALIGN_CENTER, 0, -24);

  g_faultDesc = lv_label_create(g_faultOverlay);
  lv_label_set_text(g_faultDesc, "5V Ladeschiene abgeschaltet\nHindernis entfernen & Reset");
  lv_obj_set_style_text_font(g_faultDesc, &lv_font_montserrat_14, 0);
  lv_obj_set_style_text_color(g_faultDesc, lv_color_hex(0xFECACA), 0);
  lv_obj_set_style_text_align(g_faultDesc, LV_TEXT_ALIGN_CENTER, 0);
  lv_obj_align(g_faultDesc, LV_ALIGN_CENTER, 0, 18);

  lv_obj_add_flag(g_faultOverlay, LV_OBJ_FLAG_HIDDEN);
}

void DisplayUI::showScreen_(HubScreen s) {
  currentScreen_ = s;
  if (s == HubScreen::SETUP_AP) {
    lv_scr_load(g_scrSetup);
  } else if (s == HubScreen::DASHBOARD) {
    lv_scr_load(g_scrDash);
  } else {
    lv_scr_load(g_scrQr);
  }
}

void DisplayUI::setScreen(HubScreen s) {
  manualOverride_ = true;
  showScreen_(s);
}

const char* DisplayUI::screenName() const {
  if (currentScreen_ == HubScreen::SETUP_AP) return "setup";
  if (currentScreen_ == HubScreen::CONNECT_QR) return "qr";
  return "dashboard";
}

void DisplayUI::setSleeping(bool sleep) {
  if (sleep == sleeping_) return;
  sleeping_ = sleep;
  if (sleeping_) {
    g_lcd.setBrightness(0);
    g_lcd.sleep();
    applyRgbLed_(0.0f, 0.0f, 0.0f, true);
    Serial.println("[HUB] Display sleep ON (LCD + RGB off)");
  } else {
    g_lcd.wakeup();
    lv_obj_invalidate(lv_scr_act());
    lv_timer_handler();
    g_lcd.setBrightness(180);
    lastRenderMs_ = 0;
    lastLedPacked_ = 0xFFFFFFFF;
    Serial.println("[HUB] Display sleep OFF (LCD + RGB awake)");
  }
}

void DisplayUI::cycleScreen() {
  manualOverride_ = true;
  if (currentScreen_ == HubScreen::DASHBOARD) {
    showScreen_(HubScreen::CONNECT_QR);
  } else if (currentScreen_ == HubScreen::CONNECT_QR) {
    showScreen_(HubScreen::SETUP_AP);
  } else {
    showScreen_(HubScreen::DASHBOARD);
  }
}

void DisplayUI::setAutoScreen(bool apMode) {
  if (manualOverride_) return;
  HubScreen desired = apMode ? HubScreen::SETUP_AP : HubScreen::DASHBOARD;
  if (desired != currentScreen_) {
    showScreen_(desired);
  }
}

void DisplayUI::updateData(const HubDisplayState& state, const TrainCoordinator& coordinator) {
  if (sleeping_) {
    return;
  }
  const uint32_t now = millis();
  updateRgbLed_(state);

  if (now - lastRenderMs_ < 200) {
    return;
  }
  lastRenderMs_ = now;

  // Fault / Emergency overlay
  if (state.rail.fault) {
    setLabelIfChanged_(g_faultTitle, "KURZSCHLUSS!");
    String d = String(state.rail.faultReason) + "\n5V AUS | Metall entfernen";
    setLabelIfChanged_(g_faultDesc, d.c_str());
    lv_obj_clear_flag(g_faultOverlay, LV_OBJ_FLAG_HIDDEN);
  } else if (state.emergencyStop) {
    setLabelIfChanged_(g_faultTitle, "NOT-AUS AKTIV");
    setLabelIfChanged_(g_faultDesc, "Alle Zuege wurden gestoppt");
    lv_obj_clear_flag(g_faultOverlay, LV_OBJ_FLAG_HIDDEN);
  } else {
    lv_obj_add_flag(g_faultOverlay, LV_OBJ_FLAG_HIDDEN);
  }

  // Update QR Screen URL
  String url = state.ip.length() ? ("http://" + state.ip) : ("http://" + state.mdns + ".local");
  if (url != g_lastQrUrl) {
    lv_qrcode_update(g_qrUrlCanvas, url.c_str(), url.length());
    g_lastQrUrl = url;
  }
  setLabelIfChanged_(g_qrUrlText, url.c_str());
  String ssidLine = "WLAN: " + (state.apMode ? String(HUB_AP_SSID) : state.ssid);
  setLabelIfChanged_(g_qrSsidText, ssidLine.c_str());
  String cliLine = "Clients: " + String(state.wsClients) + " | FW v" HUB_FW_VERSION;
  setLabelIfChanged_(g_qrClientsText, cliLine.c_str());

  // Header
  String hdrTxt = state.apMode ? String("Setup-AP | 192.168.4.1")
                               : (state.ip.length() ? state.ip : state.mdns + ".local");
  setLabelIfChanged_(g_dashNetLbl, hdrTxt.c_str());

  if (state.rail.fault) {
    lv_obj_set_style_bg_color(g_dashPwrBadge, lv_color_hex(0xDC2626), 0);
    setLabelIfChanged_(g_dashPwrLbl, "FAULT");
  } else if (!state.rail.enabled) {
    lv_obj_set_style_bg_color(g_dashPwrBadge, lv_color_hex(0x475569), 0);
    setLabelIfChanged_(g_dashPwrLbl, "0V SICHER");
  } else if (state.rail.chargingActive) {
    lv_obj_set_style_bg_color(g_dashPwrBadge, lv_color_hex(0x0284C7), 0);
    setLabelIfChanged_(g_dashPwrLbl, "5V LADT");
  } else {
    lv_obj_set_style_bg_color(g_dashPwrBadge, lv_color_hex(0x16A34A), 0);
    setLabelIfChanged_(g_dashPwrLbl, "5V BEREIT");
  }

  // Charging station card (left)
  const TrainInfo* chargingTrain = coordinator.getChargingTrain();
  if (chargingTrain) {
    setLabelIfChanged_(g_chgTitle, chargingTrain->name.c_str());
    String pctStr = String(chargingTrain->batteryPct) + " %";
    setLabelIfChanged_(g_chgPct, pctStr.c_str());
    setBarIfChanged_(g_chgBar, chargingTrain->batteryPct);
    lv_obj_set_style_bg_color(g_chgDot, lv_color_hex(0x38BDF8), 0);
    lv_obj_set_style_bg_color(g_chgBar, lv_color_hex(0x38BDF8), LV_PART_INDICATOR);
  } else if (state.rail.chargingActive) {
    setLabelIfChanged_(g_chgTitle, "Zug laedt...");
    setLabelIfChanged_(g_chgPct, "LADT");
    setBarIfChanged_(g_chgBar, 100);
    lv_obj_set_style_bg_color(g_chgDot, lv_color_hex(0x38BDF8), 0);
  } else if (!state.rail.enabled) {
    setLabelIfChanged_(g_chgTitle, "0V Sicher (NFC)");
    setLabelIfChanged_(g_chgPct, "-- %");
    setBarIfChanged_(g_chgBar, 0);
    lv_obj_set_style_bg_color(g_chgDot, lv_color_hex(0x22C55E), 0);
  } else {
    setLabelIfChanged_(g_chgTitle, "5V Bereit (Warte)");
    setLabelIfChanged_(g_chgPct, "-- %");
    setBarIfChanged_(g_chgBar, 0);
    lv_obj_set_style_bg_color(g_chgDot, lv_color_hex(0xF59E0B), 0);
  }
  char mBuf[40];
  snprintf(mBuf, sizeof(mBuf), "%d mA | %.2f V", (int)roundf(state.rail.currentMa), state.rail.voltageV);
  setLabelIfChanged_(g_chgMetrics, mBuf);

  // Fleet rows (right)
  const size_t count = coordinator.trainCount();
  for (int i = 0; i < 3; i++) {
    if ((size_t)i < count) {
      const TrainInfo& t = coordinator.trainAt(i);
      lv_obj_clear_flag(g_trainRows[i], LV_OBJ_FLAG_HIDDEN);
      setLabelIfChanged_(g_trainNames[i], t.name.c_str());
      lv_obj_set_style_bg_color(
          g_trainDots[i],
          t.online ? (t.isCharging ? lv_color_hex(0x38BDF8) : lv_color_hex(0x22C55E))
                   : lv_color_hex(0x64748B),
          0);
      setBarIfChanged_(g_trainBars[i], t.batteryPct);
      lv_obj_set_style_bg_color(g_trainBars[i], batteryColor_(t.batteryPct, t.isCharging), LV_PART_INDICATOR);
      char sBuf[20];
      if (!t.online) {
        snprintf(sBuf, sizeof(sBuf), "off");
      } else if (t.isCharging) {
        snprintf(sBuf, sizeof(sBuf), "L%d%%", t.batteryPct);
      } else {
        snprintf(sBuf, sizeof(sBuf), "%d%%", t.batteryPct);
      }
      setLabelIfChanged_(g_trainStats[i], sBuf);
    } else {
      lv_obj_add_flag(g_trainRows[i], LV_OBJ_FLAG_HIDDEN);
    }
  }

  // Bottom status bar
  if (state.bridgeOpen) {
    setLabelIfChanged_(g_dashAlertLbl, "WARNUNG: Klappbruecke OFFEN!");
    lv_obj_set_style_text_color(g_dashAlertLbl, lv_color_hex(0xFBBF24), 0);
  } else if (state.autoPhase == "pre_charge") {
    String foot = (state.hubTime.length() ? state.hubTime + " | " : String("")) + "VORLADEN";
    setLabelIfChanged_(g_dashAlertLbl, foot.c_str());
    lv_obj_set_style_text_color(g_dashAlertLbl, lv_color_hex(0x38BDF8), 0);
  } else if (state.autoPhase == "active") {
    String foot = (state.hubTime.length() ? state.hubTime + " | " : String("")) + "AUTARK | " +
                  String(coordinator.trainCount()) + " Zug";
    setLabelIfChanged_(g_dashAlertLbl, foot.c_str());
    lv_obj_set_style_text_color(g_dashAlertLbl, lv_color_hex(0x4ADE80), 0);
  } else if (state.autoPhase == "idle") {
    String foot = (state.hubTime.length() ? state.hubTime + " | " : String("")) + state.autoSummary;
    setLabelIfChanged_(g_dashAlertLbl, foot.c_str());
    lv_obj_set_style_text_color(g_dashAlertLbl, lv_color_hex(0x94A3B8), 0);
  } else {
    String foot = (state.hubTime.length() && state.hubTime != "--:--" ? state.hubTime + " | " : String("")) +
                  "Clients: " + String(state.wsClients) + " | eisenbahn.local";
    setLabelIfChanged_(g_dashAlertLbl, foot.c_str());
    lv_obj_set_style_text_color(g_dashAlertLbl, lv_color_hex(0x64748B), 0);
  }
}

static float smoothBreath_(uint32_t now, uint32_t periodMs, float minAmp, float maxAmp) {
  const float phase = (float)(now % periodMs) / (float)periodMs;
  const float wave = 0.5f - 0.5f * cosf(phase * 6.2831853f);
  return minAmp + (maxAmp - minAmp) * wave;
}

static uint8_t clampU8_(float v) {
  if (v <= 0.0f) return 0;
  if (v >= 255.0f) return 255;
  return (uint8_t)lroundf(v);
}

void DisplayUI::applyRgbLed_(float tr, float tg, float tb, bool snap) {
  const float alpha = snap ? 1.0f : 0.16f;
  ledR_ += (tr - ledR_) * alpha;
  ledG_ += (tg - ledG_) * alpha;
  ledB_ += (tb - ledB_) * alpha;

  const uint8_t r = g_rgb.gamma8(clampU8_(ledR_));
  const uint8_t g = g_rgb.gamma8(clampU8_(ledG_));
  const uint8_t b = g_rgb.gamma8(clampU8_(ledB_));
  const uint32_t packed = g_rgb.Color(r, g, b);
  if (packed != lastLedPacked_) {
    lastLedPacked_ = packed;
    g_rgb.setPixelColor(0, packed);
    g_rgb.show();
  }
}

void DisplayUI::updateBootLed() {
  const uint32_t now = millis();
  if (lastLedMs_ != 0 && now - lastLedMs_ < 25) return;
  lastLedMs_ = now;

  // Smooth breathing between royal-blue (20, 95, 255) and sky-cyan (65, 190, 255)
  const float t = smoothBreath_(now, 2400, 0.0f, 1.0f);
  const float amp = 0.40f + 0.55f * t;
  const float tr = (20.0f + (65.0f - 20.0f) * t) * amp;
  const float tg = (95.0f + (190.0f - 95.0f) * t) * amp;
  const float tb = 255.0f * amp;
  applyRgbLed_(tr, tg, tb, lastLedPacked_ == 0xFFFFFFFF);
}

void DisplayUI::updateRgbLed_(const HubDisplayState& state) {
  const uint32_t now = millis();
  if (now - lastLedMs_ < 25) return;
  lastLedMs_ = now;

  float tr = 0.0f;
  float tg = 0.0f;
  float tb = 0.0f;
  bool snap = false;

  if (state.rail.fault) {
    // 1. Short-circuit / rail fault: urgent crimson-red double-heartbeat alarm
    const uint32_t t = now % 1100;
    const bool flash = (t < 130) || (t >= 230 && t < 360);
    tr = flash ? 255.0f : 12.0f;
    tg = flash ? 16.0f : 0.0f;
    tb = flash ? 16.0f : 0.0f;
    snap = true;
  } else if (state.emergencyStop) {
    // 2. Emergency stop: deep red smooth warning pulse
    const float a = smoothBreath_(now, 900, 0.12f, 1.0f);
    tr = 255.0f * a;
    tg = 24.0f * a;
    tb = 12.0f * a;
    snap = true;
  } else if (state.bridgeOpen) {
    // 3. Drawbridge open: warm amber-gold double-pulse
    const uint32_t t = now % 1600;
    const bool pulse = (t < 240) || (t >= 380 && t < 620);
    tr = pulse ? 255.0f : 55.0f;
    tg = pulse ? 145.0f : 28.0f;
    tb = 0.0f;
  } else if (state.apMode) {
    // 4. Setup-AP mode: welcoming royal-blue / cyan breathing
    const float t = smoothBreath_(now, 3200, 0.0f, 1.0f);
    const float a = 0.25f + 0.70f * t;
    tr = (24.0f + (70.0f - 24.0f) * t) * a;
    tg = (115.0f + (195.0f - 115.0f) * t) * a;
    tb = 255.0f * a;
  } else if (!state.wifiConnected) {
    // 5. Wi-Fi disconnected / reconnecting: soft lavender-violet pulse
    const float a = smoothBreath_(now, 2200, 0.20f, 0.90f);
    tr = 145.0f * a;
    tg = 55.0f * a;
    tb = 255.0f * a;
  } else if (state.rail.chargingActive) {
    // 6. Actively charging: serene ocean-cyan / aqua breathing (matches #38BDF8 LCD)
    const float a = smoothBreath_(now, 3000, 0.28f, 1.0f);
    tr = 0.0f;
    tg = 195.0f * a;
    tb = 255.0f * a;
  } else if (state.rail.enabled) {
    // 7. 5V rail armed / standby waiting for train: warm golden-amber calm breath
    const float a = smoothBreath_(now, 3600, 0.35f, 0.92f);
    tr = 255.0f * a;
    tg = 160.0f * a;
    tb = 20.0f * a;
  } else if (!state.railwayPower) {
    // 8. Railway master OFF: restful dim warm-amber / moonlight ember
    const float a = smoothBreath_(now, 5000, 0.35f, 0.85f);
    tr = 48.0f * a;
    tg = 32.0f * a;
    tb = 18.0f * a;
  } else if (state.autoPhase == "pre_charge") {
    // 9. Autonomous pre-charge window: soft ice-teal breath
    const float a = smoothBreath_(now, 3400, 0.30f, 0.90f);
    tr = 20.0f * a;
    tg = 185.0f * a;
    tb = 225.0f * a;
  } else if (state.autoPhase == "active") {
    // 10. Autonomous running window: living mint-emerald breath
    const float a = smoothBreath_(now, 3800, 0.35f, 0.95f);
    tr = 25.0f * a;
    tg = 220.0f * a;
    tb = 115.0f * a;
  } else {
    // 11. Online, railway ON, 0V safe standby: calm emerald-jade ambient glow
    const float a = smoothBreath_(now, 4600, 0.40f, 0.85f);
    tr = 16.0f * a;
    tg = 170.0f * a;
    tb = 92.0f * a;
  }

  applyRgbLed_(tr, tg, tb, snap);
}

void DisplayUI::loop() {
  lv_timer_handler();
}
