#include <Arduino.h>
#include <ArduinoOTA.h>
#include <ESPmDNS.h>
#include <LittleFS.h>
#include <Preferences.h>
#include <WiFi.h>

#include "display_ui.h"
#include "espnow_pairing.h"
#include "pin_config.h"
#include "power_monitor.h"
#include "train_coordinator.h"
#include "web_server.h"

static Preferences g_prefs;
static PowerMonitor g_power;
static TrainCoordinator g_coordinator;
static DisplayUI g_display;
static EspNowPairing g_pairing;
static HubWebServer g_web;

static bool g_apMode = true;
static String g_savedSsid;
static String g_savedPass;
static bool g_pendingReboot = false;
static uint32_t g_rebootAtMs = 0;

// BOOT button debouncing (short press = cycle screen, long press 5s = factory reset Wi-Fi)
static bool g_btnWasPressed = false;
static uint32_t g_btnPressedAtMs = 0;
static uint32_t g_lastActivityMs = 0;
static bool g_forceDisplaySleep = false;

static void startSetupAp_() {
  g_apMode = true;
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(HUB_AP_SSID, HUB_AP_PASSWORD);
  g_display.setAutoScreen(true);
}

static void startNetwork_() {
  g_prefs.begin("hub_wifi", true);
  g_savedSsid = g_prefs.getString("ssid", "");
  g_savedPass = g_prefs.getString("pass", "");
  g_prefs.end();

  if (g_savedSsid.length() == 0) {
    startSetupAp_();
    return;
  }

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.setAutoReconnect(true);
  WiFi.begin(g_savedSsid.c_str(), g_savedPass.c_str());

  const uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 12000) {
    g_display.updateBootLed();
    g_display.loop();
    delay(25);
  }

  if (WiFi.status() == WL_CONNECTED) {
    g_apMode = false;
    MDNS.begin(HUB_MDNS_NAME);
    MDNS.addService("http", "tcp", 80);
    configTzTime("CET-1CEST,M3.5.0,M10.5.0/3", "pool.ntp.org", "time.nist.gov", "fritz.box");
    Serial.printf("[HUB] STA connected (%s), NTP configured\n", WiFi.localIP().toString().c_str());
    g_display.setAutoScreen(false);
  } else {
    startSetupAp_();
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BOOT_BTN, INPUT_PULLUP);

  const bool fsOk = LittleFS.begin(true, "/littlefs", 10, "littlefs");
  Serial.printf("[HUB] LittleFS %s (index.html.gz=%d)\n", fsOk ? "OK" : "FAIL",
                fsOk && LittleFS.exists("/index.html.gz"));

  g_power.begin();
  g_display.begin();

  startNetwork_();

  g_coordinator.begin([](const String& json) { g_web.broadcastJson(json); });
  g_coordinator.setPowerMonitor(&g_power);
  g_pairing.begin();
  g_lastActivityMs = millis();

  g_web.begin(&g_power, &g_coordinator, &g_display, &g_pairing, &g_savedSsid, &g_savedPass,
              &g_lastActivityMs, &g_forceDisplaySleep,
              [](const String& ssid, const String& pass) {
    g_prefs.begin("hub_wifi", false);
    g_prefs.putString("ssid", ssid);
    g_prefs.putString("pass", pass);
    g_prefs.end();
    g_pendingReboot = true;
    g_rebootAtMs = millis() + 800;
  });

  // Configure wireless ArduinoOTA (port 3232, Dual-OTA slots)
  ArduinoOTA.setHostname(HUB_MDNS_NAME);
  ArduinoOTA.setPort(HUB_OTA_PORT);
  ArduinoOTA.setPassword(HUB_OTA_PASSWORD);
  ArduinoOTA.onStart([]() {
    g_power.stopCharging();
    g_display.setSleeping(false);
    WiFi.setSleep(false);
    if (ArduinoOTA.getCommand() == U_SPIFFS) {
      LittleFS.end();
      Serial.println("[OTA] Start LittleFS update...");
    } else {
      Serial.println("[OTA] Start firmware update...");
    }
  });
  ArduinoOTA.onEnd([]() {
    Serial.println("\n[OTA] Done! Rebooting...");
  });
  ArduinoOTA.onProgress([](unsigned int progress, unsigned int total) {
    static unsigned int lastPct = 101;
    unsigned int pct = total ? (progress * 100U) / total : 0;
    if (pct != lastPct && (pct % 10 == 0 || pct == 100)) {
      lastPct = pct;
      Serial.printf("[OTA] %u%%\n", pct);
    }
  });
  ArduinoOTA.onError([](ota_error_t err) {
    Serial.printf("[OTA] Error[%u]\n", (unsigned)err);
  });
  ArduinoOTA.begin();
  Serial.printf("[HUB] ArduinoOTA ready (%s.local:%d)\n", HUB_MDNS_NAME, HUB_OTA_PORT);
}

void loop() {
  ArduinoOTA.handle();
  g_pairing.loop();
  g_power.update();
  g_coordinator.setRailFault(g_power.status().fault);
  g_coordinator.loop();
  g_web.loop();

  // Handle BOOT button (GPIO9, active LOW)
  const bool pressed = (digitalRead(PIN_BOOT_BTN) == LOW);
  const uint32_t now = millis();
  if (pressed && !g_btnWasPressed) {
    g_btnWasPressed = true;
    g_btnPressedAtMs = now;
  } else if (!pressed && g_btnWasPressed) {
    g_btnWasPressed = false;
    const uint32_t heldMs = now - g_btnPressedAtMs;
    if (heldMs >= 5000) {
      // Long press (5s): clear saved Wi-Fi and return to Setup-AP
      g_prefs.begin("hub_wifi", false);
      g_prefs.clear();
      g_prefs.end();
      ESP.restart();
    } else if (heldMs >= 1200) {
      // Medium press (1.2-5s): manual 5V charging rail wake / toggle (for deep-discharged batteries)
      if (g_power.status().fault) {
        g_power.resetFault();
      } else if (g_power.status().enabled) {
        g_power.stopCharging();
      } else {
        g_power.requestCharging(RAIL_MANUAL_WAKE_MS, "manual_wake");
      }
    } else if (heldMs >= 50) {
      g_lastActivityMs = now;
      g_forceDisplaySleep = false;
      if (g_display.isSleeping()) {
        g_display.setSleeping(false);
        if (!g_apMode) WiFi.setSleep(false);
      } else {
        g_display.cycleScreen();
      }
    }
  }

  HubDisplayState st;
  st.apMode = g_apMode;
  st.wifiConnected = (WiFi.status() == WL_CONNECTED);
  st.bridgeOpen = !g_coordinator.bridgeClosed();
  st.emergencyStop = g_coordinator.emergencyActive();
  st.railwayPower = g_coordinator.railwayPower();
  st.wsClients = g_web.clientCount();
  st.ssid = g_savedSsid;
  st.ip = g_apMode ? String("192.168.4.1") : WiFi.localIP().toString();
  st.mdns = HUB_MDNS_NAME;
  st.rail = g_power.status();
  st.hubTime = g_coordinator.dispatcher().formatTimeHHMM();
  st.autoPhase = g_coordinator.dispatcher().phaseName();
  st.autoSummary = g_coordinator.dispatcher().statusSummary();

  // Option A Hub Energy Saving: Display + RGB sleep + Wi-Fi Modem-Sleep (web UI stays online!)
  const bool safetyAwake = g_apMode || st.rail.fault || st.emergencyStop || st.bridgeOpen ||
                           st.rail.chargingActive || st.rail.enabled ||
                           g_pairing.isActive() || g_coordinator.hasMovingTrain();
  if (safetyAwake) {
    g_forceDisplaySleep = false;
    g_lastActivityMs = now;
  }
  const auto& slp = g_coordinator.sleepConfig();
  const bool shouldSleep =
      !safetyAwake &&
      (g_forceDisplaySleep ||
       (slp.hubSleepOnPowerOff && (!st.railwayPower || st.autoPhase == "idle")) ||
       (slp.hubDisplaySleepMin > 0 &&
        (now - g_lastActivityMs) >= (uint32_t)slp.hubDisplaySleepMin * 60000UL));
  if (shouldSleep != g_display.isSleeping()) {
    g_display.setSleeping(shouldSleep);
    if (!g_apMode) {
      WiFi.setSleep(shouldSleep);
    }
  }

  g_display.updateData(st, g_coordinator);
  g_display.loop();

  g_web.pushStatus(g_apMode, st.ip, st.mdns);

  if (g_pendingReboot && now >= g_rebootAtMs) {
    ESP.restart();
  }

  delay(5);
}
