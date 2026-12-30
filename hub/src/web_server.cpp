#include "web_server.h"

#include <ArduinoJson.h>
#include <AsyncTCP.h>
#include <DNSServer.h>
#include <ESPAsyncWebServer.h>
#include <LittleFS.h>
#include <Update.h>
#include <WiFi.h>

#include "display_ui.h"
#include "espnow_pairing.h"
#include "pin_config.h"

static AsyncWebServer g_server(80);
static AsyncWebSocket g_ws("/ws");
static DNSServer g_dns;

static void serveGzipAsset_(AsyncWebServerRequest* req, const String& gzPath, const char* mime) {
  if (!LittleFS.exists(gzPath)) {
    req->send(404, "text/plain; charset=utf-8", "Asset missing: " + gzPath);
    return;
  }
  AsyncWebServerResponse* res = req->beginResponse(LittleFS, gzPath, mime);
  res->addHeader("Content-Encoding", "gzip");
  res->addHeader("Cache-Control", "no-cache");
  req->send(res);
}

static void handleWsEvent_(AsyncWebSocket* /*server*/, AsyncWebSocketClient* client,
                           AwsEventType type, void* arg, uint8_t* data, size_t len,
                           TrainCoordinator* coordinator) {
  if (type == WS_EVT_DATA) {
    AwsFrameInfo* info = (AwsFrameInfo*)arg;
    if (info->final && info->index == 0 && info->len == len && info->opcode == WS_TEXT) {
      JsonDocument doc;
      if (deserializeJson(doc, data, len) == DeserializationError::Ok) {
        coordinator->handleCommand(doc.as<JsonObjectConst>());
      }
    }
  } else if (type == WS_EVT_CONNECT) {
    client->text("{\"type\":\"welcome\",\"hub\":\"smart_railway_hub\",\"version\":\"" HUB_FW_VERSION "\"}");
  }
}

void HubWebServer::touchActivity_() {
  if (lastActivityMs_) *lastActivityMs_ = millis();
  if (forceDisplaySleep_) *forceDisplaySleep_ = false;
}

void HubWebServer::begin(PowerMonitor* power, TrainCoordinator* coordinator, DisplayUI* display,
                         EspNowPairing* pairing, const String* savedSsid, const String* savedPass,
                         uint32_t* lastActivityMs, bool* forceDisplaySleep, SaveWifiFn onSaveWifi) {
  power_ = power;
  coordinator_ = coordinator;
  display_ = display;
  pairing_ = pairing;
  savedSsid_ = savedSsid;
  savedPass_ = savedPass;
  lastActivityMs_ = lastActivityMs;
  forceDisplaySleep_ = forceDisplaySleep;
  onSaveWifi_ = onSaveWifi;

  // Allow cross-origin probes from the Home Assistant dashboard card
  DefaultHeaders::Instance().addHeader("Access-Control-Allow-Origin", "*");
  DefaultHeaders::Instance().addHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  DefaultHeaders::Instance().addHeader("Access-Control-Allow-Headers", "Content-Type");
  DefaultHeaders::Instance().addHeader("Access-Control-Allow-Private-Network", "true");

  g_ws.onEvent([this](AsyncWebSocket* server, AsyncWebSocketClient* client, AwsEventType type,
                      void* arg, uint8_t* data, size_t len) {
    if (type == WS_EVT_DATA || type == WS_EVT_CONNECT) {
      touchActivity_();
    }
    handleWsEvent_(server, client, type, arg, data, len, coordinator_);
  });
  g_server.addHandler(&g_ws);

  // REST: Hub Identity, Clock, Autonomous Status & Live Telemetry
  g_server.on("/api/hub/info", HTTP_GET, [this](AsyncWebServerRequest* req) {
    JsonDocument doc;
    doc["hub"] = "smart_railway_hub";
    doc["version"] = HUB_FW_VERSION;
    doc["apMode"] = apMode_;
    doc["wifiConnected"] = (WiFi.status() == WL_CONNECTED);
    doc["ip"] = apMode_ ? String("192.168.4.1") : WiFi.localIP().toString();
    doc["mdns"] = String(HUB_MDNS_NAME) + ".local";
    doc["railwayPower"] = coordinator_->railwayPower();
    doc["wsClients"] = (uint8_t)g_ws.count();
    const auto& disp = coordinator_->dispatcher();
    doc["hubTime"] = disp.formatTimeHHMM();
    doc["timeSynced"] = disp.hasValidTime();
    doc["autoPhase"] = disp.phaseName();
    doc["autoSummary"] = disp.statusSummary();
    doc["chargerSlotTrainId"] = disp.chargerSlotTrainId();
    doc["tileCount"] = disp.tileCount();
    doc["schedule"].to<JsonObject>();
    coordinator_->writeScheduleJson(doc["schedule"].as<JsonObject>());
    doc["sleep"].to<JsonObject>();
    coordinator_->writeSleepConfigJson(doc["sleep"].as<JsonObject>());
    if (display_) {
      JsonObject dispObj = doc["display"].to<JsonObject>();
      dispObj["sleeping"] = display_->isSleeping();
      dispObj["screen"] = display_->screenName();
    }
    JsonObject otaObj = doc["ota"].to<JsonObject>();
    otaObj["enabled"] = true;
    otaObj["port"] = HUB_OTA_PORT;
    otaObj["hostname"] = String(HUB_MDNS_NAME) + ".local";
    if (pairing_) {
      JsonObject pObj = doc["pairing"].to<JsonObject>();
      pObj["active"] = pairing_->isActive();
      pObj["remainingSec"] = pairing_->remainingSec();
      pObj["lastPairedName"] = pairing_->lastPairedName();
      pObj["lastPairedPrefix"] = pairing_->lastPairedPrefix();
    }
    const auto& r = power_->status();
    JsonObject rail = doc["rail"].to<JsonObject>();
    rail["sensorFound"] = r.sensorFound;
    rail["enabled"] = r.enabled;
    rail["fault"] = r.fault;
    rail["chargingActive"] = r.chargingActive;
    rail["reason"] = r.railReason ? r.railReason : "standby";
    rail["voltageV"] = r.voltageV;
    rail["currentMa"] = r.currentMa;
    JsonArray trArr = doc["trains"].to<JsonArray>();
    for (size_t i = 0; i < coordinator_->trainCount(); i++) {
      const TrainInfo& tr = coordinator_->trainAt(i);
      JsonObject to = trArr.add<JsonObject>();
      to["id"] = tr.id;
      to["online"] = tr.online;
      to["ip"] = tr.resolvedIp;
      to["lastRfidUid"] = tr.lastRfidUid;
      to["tileIdx"] = tr.currentTileIdx;
      to["batteryPct"] = tr.batteryPct;
      to["isCharging"] = tr.isCharging;
      to["sleeping"] = tr.isSleeping;
    }
    String out;
    serializeJson(doc, out);
    req->send(200, "application/json; charset=utf-8", out);
  });

  // REST: Instant Device Push (Locomotives, Switches, Crossings, Bridge)
  g_server.on(
      "/api/device/event", HTTP_POST, [](AsyncWebServerRequest* req) {}, nullptr,
      [this](AsyncWebServerRequest* req, uint8_t* data, size_t len, size_t index, size_t total) {
        if (index + len != total) return;
        JsonDocument doc;
        if (deserializeJson(doc, data, len) == DeserializationError::Ok) {
          String remoteIp = req->client() ? req->client()->remoteIP().toString() : "";
          String evType = doc["type"] | "";
          String device = doc["device"] | "";
          coordinator_->ingestDeviceEvent(doc.as<JsonObjectConst>(), remoteIp);
          if (evType == "rfid" || (doc["speed"] | 0) > 0 || (doc["charging"] | false)) {
            touchActivity_();
          }
          uint32_t sleepSec = coordinator_->sleepConfig().trainWakeIntervalSec;
          bool shouldSleep = coordinator_->evaluateTrainSleepDecision(device, &sleepSec);
          JsonDocument resp;
          resp["ok"] = true;
          resp["sleep"] = shouldSleep;
          resp["sleepSec"] = sleepSec;
          String out;
          serializeJson(resp, out);
          req->send(200, "application/json; charset=utf-8", out);
        } else {
          req->send(400, "application/json; charset=utf-8", "{\"error\":\"bad_json\"}");
        }
      });

  // REST: Offline / Browser Clock Sync
  g_server.on(
      "/api/hub/time", HTTP_POST, [](AsyncWebServerRequest* req) {}, nullptr,
      [this](AsyncWebServerRequest* req, uint8_t* data, size_t len, size_t index, size_t total) {
        if (index + len != total) return;
        JsonDocument doc;
        if (deserializeJson(doc, data, len) == DeserializationError::Ok) {
          uint64_t epoch = doc["epoch"] | 0ULL;
          coordinator_->dispatcher().syncEpoch(epoch);
          JsonDocument resp;
          resp["ok"] = true;
          resp["time"] = coordinator_->dispatcher().formatTimeHHMM();
          String out;
          serializeJson(resp, out);
          req->send(200, "application/json; charset=utf-8", out);
        } else {
          req->send(400, "application/json; charset=utf-8", "{\"error\":\"bad_json\"}");
        }
      });

  // REST: Autonomous 24/7 Schedule Read/Write (persisted in NVS)
  g_server.on("/api/hub/schedule", HTTP_GET, [this](AsyncWebServerRequest* req) {
    JsonDocument doc;
    coordinator_->writeScheduleJson(doc.to<JsonObject>());
    String out;
    serializeJson(doc, out);
    req->send(200, "application/json; charset=utf-8", out);
  });

  g_server.on(
      "/api/hub/schedule", HTTP_POST, [](AsyncWebServerRequest* req) {}, nullptr,
      [this](AsyncWebServerRequest* req, uint8_t* data, size_t len, size_t index, size_t total) {
        if (index + len != total) return;
        JsonDocument doc;
        if (deserializeJson(doc, data, len) == DeserializationError::Ok) {
          touchActivity_();
          coordinator_->setSchedule(doc.as<JsonObjectConst>());
          req->send(200, "application/json; charset=utf-8", "{\"ok\":true}");
          lastStatusPushMs_ = 0;  // push updated status immediately on next tick
        } else {
          req->send(400, "application/json; charset=utf-8", "{\"error\":\"bad_json\"}");
        }
      });

  // REST: Energy & Sleep Configuration Read/Write (persisted in NVS)
  g_server.on("/api/hub/sleep", HTTP_GET, [this](AsyncWebServerRequest* req) {
    JsonDocument doc;
    coordinator_->writeSleepConfigJson(doc.to<JsonObject>());
    String out;
    serializeJson(doc, out);
    req->send(200, "application/json; charset=utf-8", out);
  });

  g_server.on(
      "/api/hub/sleep", HTTP_POST, [](AsyncWebServerRequest* req) {}, nullptr,
      [this](AsyncWebServerRequest* req, uint8_t* data, size_t len, size_t index, size_t total) {
        if (index + len != total) return;
        JsonDocument doc;
        if (deserializeJson(doc, data, len) == DeserializationError::Ok) {
          touchActivity_();
          coordinator_->setSleepConfig(doc.as<JsonObjectConst>());
          lastStatusPushMs_ = 0;
          req->send(200, "application/json; charset=utf-8", "{\"ok\":true}");
        } else {
          req->send(400, "application/json; charset=utf-8", "{\"error\":\"bad_json\"}");
        }
      });

  // REST: Buttonless Hub Display Control (screen switch + manual sleep/wake)
  g_server.on(
      "/api/hub/display", HTTP_POST, [](AsyncWebServerRequest* req) {}, nullptr,
      [this](AsyncWebServerRequest* req, uint8_t* data, size_t len, size_t index, size_t total) {
        if (index + len != total) return;
        JsonDocument doc;
        if (deserializeJson(doc, data, len) == DeserializationError::Ok && display_) {
          if (doc["screen"].is<const char*>()) {
            String scr = doc["screen"].as<const char*>();
            if (scr == "qr") display_->setScreen(HubScreen::CONNECT_QR);
            else if (scr == "setup") display_->setScreen(HubScreen::SETUP_AP);
            else display_->setScreen(HubScreen::DASHBOARD);
            touchActivity_();
          }
          if (doc["sleep"].is<bool>()) {
            const bool wantSleep = doc["sleep"].as<bool>();
            if (wantSleep) {
              if (forceDisplaySleep_) *forceDisplaySleep_ = true;
              display_->setSleeping(true);
            } else {
              touchActivity_();
              display_->setSleeping(false);
            }
          }
          lastStatusPushMs_ = 0;
          JsonDocument resp;
          resp["ok"] = true;
          resp["sleeping"] = display_->isSleeping();
          resp["screen"] = display_->screenName();
          String out;
          serializeJson(resp, out);
          req->send(200, "application/json; charset=utf-8", out);
        } else {
          req->send(400, "application/json; charset=utf-8", "{\"error\":\"bad_json\"}");
        }
      });

  // REST: Wake all sleeping trains (clears sleep hold + optional 5V rail wake pulse)
  g_server.on("/api/hub/trains/wake", HTTP_POST, [this](AsyncWebServerRequest* req) {
    touchActivity_();
    coordinator_->wakeAllTrains();
    lastStatusPushMs_ = 0;
    req->send(200, "application/json; charset=utf-8", "{\"ok\":true}");
  });

  // REST: Zero-Touch Train Pairing (5V rail pulse handshake + ESP-NOW Wi-Fi/Hub provisioning)
  g_server.on("/api/hub/pair/start", HTTP_POST, [this](AsyncWebServerRequest* req) {
    touchActivity_();
    if (display_) display_->setSleeping(false);
    WiFi.setSleep(false);
    if (!pairing_ || !savedSsid_ || !savedPass_) {
      req->send(500, "application/json; charset=utf-8", "{\"error\":\"pairing_unavailable\"}");
      return;
    }
    String ssid = *savedSsid_;
    String pass = *savedPass_;
    String host = apMode_ ? String("http://192.168.4.1")
                          : (WiFi.status() == WL_CONNECTED ? ("http://" + WiFi.localIP().toString())
                                                           : (String("http://") + HUB_MDNS_NAME + ".local"));
    if (apMode_ && ssid.length() == 0) {
      ssid = HUB_AP_SSID;
      pass = HUB_AP_PASSWORD;
    }
    String chargerUid = coordinator_->getChargerRfidUid();
    power_->startPairingPulses(60000);
    pairing_->startPairing(
        60000, ssid, pass, host, chargerUid,
        [this](const uint8_t mac[6], const String& devName, uint8_t modelType,
               uint8_t featuresMask, String& outPrefix, String& outName) {
          coordinator_->registerPairedTrain(mac, devName, modelType, featuresMask, outPrefix, outName);
        },
        [this]() {
          power_->stopPairingPulses();
          lastStatusPushMs_ = 0;
        });
    lastStatusPushMs_ = 0;
    req->send(200, "application/json; charset=utf-8", "{\"ok\":true,\"durationSec\":60}");
  });

  g_server.on("/api/hub/pair/stop", HTTP_POST, [this](AsyncWebServerRequest* req) {
    touchActivity_();
    if (pairing_) pairing_->stopPairing();
    power_->stopPairingPulses();
    lastStatusPushMs_ = 0;
    req->send(200, "application/json; charset=utf-8", "{\"ok\":true}");
  });

  // REST: Browser HTTP OTA Update (firmware.bin -> /api/hub/ota, littlefs.bin -> /api/hub/ota-fs)
  auto registerOtaEndpoint = [this](const char* uri, int cmdType) {
    g_server.on(
        uri, HTTP_POST,
        [this](AsyncWebServerRequest* req) {
          if (!req->hasHeader("X-OTA-Password") ||
              req->getHeader("X-OTA-Password")->value() != HUB_OTA_PASSWORD) {
            req->send(401, "application/json; charset=utf-8", "{\"error\":\"unauthorized\"}");
            return;
          }
          const bool ok = !Update.hasError() && Update.isFinished();
          if (ok) {
            AsyncWebServerResponse* res =
                req->beginResponse(200, "application/json; charset=utf-8", "{\"ok\":true,\"rebooting\":true}");
            res->addHeader("Connection", "close");
            req->send(res);
            otaRebootPending_ = true;
            otaRebootAtMs_ = millis() + 450;
          } else {
            String msg = String("{\"error\":\"") + Update.errorString() + "\"}";
            req->send(500, "application/json; charset=utf-8", msg);
          }
        },
        [this, cmdType](AsyncWebServerRequest* req, const String& /*filename*/, size_t index,
                        uint8_t* data, size_t len, bool final) {
          if (!req->hasHeader("X-OTA-Password") ||
              req->getHeader("X-OTA-Password")->value() != HUB_OTA_PASSWORD) {
            return;
          }
          if (index == 0) {
            touchActivity_();
            power_->stopCharging();
            if (display_) display_->setSleeping(false);
            WiFi.setSleep(false);
            if (cmdType == U_SPIFFS) {
              LittleFS.end();
            }
            Serial.printf("[HTTP-OTA] Begin (%s)\n", cmdType == U_SPIFFS ? "littlefs" : "firmware");
            if (!Update.begin(UPDATE_SIZE_UNKNOWN, cmdType)) {
              Update.printError(Serial);
            }
          }
          if (!Update.hasError() && len > 0) {
            if (Update.write(data, len) != len) {
              Update.printError(Serial);
            }
          }
          if (final) {
            if (Update.end(true)) {
              Serial.printf("[HTTP-OTA] Success: %u bytes\n", (unsigned)(index + len));
            } else {
              Update.printError(Serial);
            }
          }
        });
  };
  registerOtaEndpoint("/api/hub/ota", U_FLASH);
  registerOtaEndpoint("/api/hub/ota-fs", U_SPIFFS);

  // REST: Reset short-circuit latch on charging rail
  g_server.on("/api/hub/rail/reset", HTTP_POST, [this](AsyncWebServerRequest* req) {
    touchActivity_();
    power_->resetFault();
    lastStatusPushMs_ = 0;
    req->send(200, "application/json; charset=utf-8", "{\"ok\":true}");
  });

  // REST: Manually wake 5V charging rail for 30s (e.g. deep-discharged battery)
  g_server.on("/api/hub/rail/wake", HTTP_POST, [this](AsyncWebServerRequest* req) {
    touchActivity_();
    power_->requestCharging(RAIL_MANUAL_WAKE_MS, "manual_wake");
    lastStatusPushMs_ = 0;
    req->send(200, "application/json; charset=utf-8", "{\"ok\":true}");
  });

  // REST: Manually turn OFF 5V charging rail back to safe 0V standby
  g_server.on("/api/hub/rail/off", HTTP_POST, [this](AsyncWebServerRequest* req) {
    touchActivity_();
    power_->stopCharging();
    lastStatusPushMs_ = 0;
    req->send(200, "application/json; charset=utf-8", "{\"ok\":true}");
  });

  // REST: Fallback command endpoint when WebSocket is reconnecting
  g_server.on(
      "/api/command", HTTP_POST, [](AsyncWebServerRequest* req) {}, nullptr,
      [this](AsyncWebServerRequest* req, uint8_t* data, size_t len, size_t index, size_t total) {
        if (index + len != total) return;
        JsonDocument doc;
        if (deserializeJson(doc, data, len) == DeserializationError::Ok) {
          touchActivity_();
          coordinator_->handleCommand(doc.as<JsonObjectConst>());
          req->send(200, "application/json; charset=utf-8", "{\"ok\":true}");
        } else {
          req->send(400, "application/json; charset=utf-8", "{\"error\":\"bad_json\"}");
        }
      });

  // REST: Scan nearby Wi-Fi networks during Setup-AP onboarding
  g_server.on("/api/hub/wifi/scan", HTTP_GET, [](AsyncWebServerRequest* req) {
    struct ScanEntry {
      String ssid;
      int32_t rssi;
      bool secure;
    };
    const int n = WiFi.scanNetworks(false, false, false, 200);
    ScanEntry items[16];
    int count = 0;
    if (n > 0) {
      for (int i = 0; i < n; i++) {
        String ssid = WiFi.SSID(i);
        ssid.trim();
        if (!ssid.length()) continue;
        const int32_t rssi = WiFi.RSSI(i);
        const bool secure = (WiFi.encryptionType(i) != WIFI_AUTH_OPEN);
        int dup = -1;
        for (int j = 0; j < count; j++) {
          if (items[j].ssid == ssid) {
            dup = j;
            break;
          }
        }
        if (dup >= 0) {
          if (rssi > items[dup].rssi) {
            items[dup].rssi = rssi;
            items[dup].secure = secure;
          }
        } else if (count < 16) {
          items[count++] = {ssid, rssi, secure};
        } else {
          int weakest = 0;
          for (int j = 1; j < count; j++) {
            if (items[j].rssi < items[weakest].rssi) weakest = j;
          }
          if (rssi > items[weakest].rssi) {
            items[weakest] = {ssid, rssi, secure};
          }
        }
      }
      WiFi.scanDelete();
      for (int i = 0; i < count - 1; i++) {
        for (int j = i + 1; j < count; j++) {
          if (items[j].rssi > items[i].rssi) {
            ScanEntry tmp = items[i];
            items[i] = items[j];
            items[j] = tmp;
          }
        }
      }
    }
    JsonDocument doc;
    JsonArray arr = doc["networks"].to<JsonArray>();
    const int limit = (count < 15) ? count : 15;
    for (int i = 0; i < limit; i++) {
      JsonObject o = arr.add<JsonObject>();
      o["ssid"] = items[i].ssid;
      o["rssi"] = items[i].rssi;
      o["secure"] = items[i].secure;
    }
    String out;
    serializeJson(doc, out);
    req->send(200, "application/json; charset=utf-8", out);
  });

  // REST: Customer Wi-Fi Onboarding (saved to NVS, reboots into STA mode)
  g_server.on(
      "/api/hub/wifi", HTTP_POST, [](AsyncWebServerRequest* req) {}, nullptr,
      [this](AsyncWebServerRequest* req, uint8_t* data, size_t len, size_t index, size_t total) {
        if (index + len != total) return;
        JsonDocument doc;
        if (deserializeJson(doc, data, len) == DeserializationError::Ok && onSaveWifi_) {
          String ssid = doc["ssid"] | "";
          String pass = doc["password"] | "";
          if (ssid.length() > 0) {
            req->send(200, "application/json; charset=utf-8", "{\"ok\":true,\"rebooting\":true}");
            onSaveWifi_(ssid, pass);
            return;
          }
        }
        req->send(400, "application/json; charset=utf-8", "{\"error\":\"invalid_wifi\"}");
      });

  // REST: Shared Layout & Fleet State (LittleFS /state.json)
  g_server.on("/api/state", HTTP_GET, [](AsyncWebServerRequest* req) {
    if (LittleFS.exists("/state.json")) {
      req->send(LittleFS, "/state.json", "application/json; charset=utf-8");
    } else {
      req->send(200, "application/json; charset=utf-8", "{}");
    }
  });

  g_server.on(
      "/api/state", HTTP_POST, [](AsyncWebServerRequest* req) {}, nullptr,
      [this](AsyncWebServerRequest* req, uint8_t* data, size_t len, size_t index, size_t total) {
        static File s_file;
        if (index == 0) {
          s_file = LittleFS.open("/state.json", "w");
        }
        if (s_file) {
          s_file.write(data, len);
        }
        if (index + len == total) {
          if (s_file) s_file.close();
          if (LittleFS.exists("/state.json")) {
            File r = LittleFS.open("/state.json", "r");
            if (r) {
              coordinator_->loadFromStateJson(r.readString());
              r.close();
            }
          }
          req->send(200, "application/json; charset=utf-8", "{\"ok\":true}");
          lastStatusPushMs_ = 0;
        }
      });

  // Static Offline Gzipped Web App Assets
  g_server.on("/", HTTP_GET, [](AsyncWebServerRequest* req) {
    serveGzipAsset_(req, "/index.html.gz", "text/html; charset=utf-8");
  });
  g_server.on("/index.html", HTTP_GET, [](AsyncWebServerRequest* req) {
    serveGzipAsset_(req, "/index.html.gz", "text/html; charset=utf-8");
  });
  g_server.on("/styles.css", HTTP_GET, [](AsyncWebServerRequest* req) {
    serveGzipAsset_(req, "/styles.css.gz", "text/css; charset=utf-8");
  });
  g_server.on("/manifest.webmanifest", HTTP_GET, [](AsyncWebServerRequest* req) {
    serveGzipAsset_(req, "/manifest.webmanifest.gz", "application/manifest+json; charset=utf-8");
  });
  g_server.on("/icon-192.png", HTTP_GET, [](AsyncWebServerRequest* req) {
    if (!LittleFS.exists("/icon-192.png")) {
      req->send(404, "text/plain; charset=utf-8", "Icon missing");
      return;
    }
    AsyncWebServerResponse* res = req->beginResponse(LittleFS, "/icon-192.png", "image/png");
    res->addHeader("Cache-Control", "public, max-age=86400");
    req->send(res);
  });

  // Dynamic handler for /js/*.js -> /js/*.js.gz and captive portal redirect
  g_server.onNotFound([this](AsyncWebServerRequest* req) {
    if (req->method() == HTTP_OPTIONS) {
      req->send(204);
      return;
    }
    String path = req->url();
    if (path.startsWith("/js/") && path.endsWith(".js")) {
      serveGzipAsset_(req, path + ".gz", "application/javascript; charset=utf-8");
      return;
    }
    if (apMode_) {
      req->redirect("http://192.168.4.1/");
      return;
    }
    req->send(404, "text/plain; charset=utf-8", "Not Found");
  });

  // Start Captive Portal DNS on AP interface
  g_dns.start(53, "*", IPAddress(192, 168, 4, 1));
  g_server.begin();
}

void HubWebServer::broadcastJson(const String& json) {
  if (g_ws.count() > 0) {
    g_ws.textAll(json);
  }
}

uint8_t HubWebServer::clientCount() const {
  return (uint8_t)g_ws.count();
}

void HubWebServer::pushStatus(bool apMode, const String& ip, const String& mdns) {
  apMode_ = apMode;
  const uint32_t now = millis();
  if (lastStatusPushMs_ != 0 && now - lastStatusPushMs_ < 1000) return;
  lastStatusPushMs_ = now;

  if (g_ws.count() == 0) return;

  JsonDocument doc;
  doc["type"] = "hub_status";
  doc["apMode"] = apMode;
  doc["ip"] = ip;
  doc["mdns"] = mdns + ".local";
  doc["railwayPower"] = coordinator_->railwayPower();
  doc["autoMode"] = coordinator_->autoMode();

  const auto& disp = coordinator_->dispatcher();
  doc["hubTime"] = disp.formatTimeHHMM();
  doc["timeSynced"] = disp.hasValidTime();
  doc["autoPhase"] = disp.phaseName();
  doc["autoSummary"] = disp.statusSummary();
  doc["tileCount"] = disp.tileCount();
  String slotId = disp.chargerSlotTrainId();
  if (slotId.length()) {
    doc["chargingTrainId"] = slotId;
    doc["chargerSlotTrainId"] = slotId;
  } else {
    const TrainInfo* chg = coordinator_->getChargingTrain();
    if (chg) doc["chargingTrainId"] = chg->id;
  }
  doc["schedule"].to<JsonObject>();
  coordinator_->writeScheduleJson(doc["schedule"].as<JsonObject>());
  doc["sleep"].to<JsonObject>();
  coordinator_->writeSleepConfigJson(doc["sleep"].as<JsonObject>());
  if (display_) {
    JsonObject dispObj = doc["display"].to<JsonObject>();
    dispObj["sleeping"] = display_->isSleeping();
    dispObj["screen"] = display_->screenName();
  }
  if (pairing_) {
    JsonObject pObj = doc["pairing"].to<JsonObject>();
    pObj["active"] = pairing_->isActive();
    pObj["remainingSec"] = pairing_->remainingSec();
    pObj["lastPairedName"] = pairing_->lastPairedName();
    pObj["lastPairedPrefix"] = pairing_->lastPairedPrefix();
  }

  const auto& r = power_->status();
  JsonObject rail = doc["rail"].to<JsonObject>();
  rail["sensorFound"] = r.sensorFound;
  rail["enabled"] = r.enabled;
  rail["fault"] = r.fault;
  rail["chargingActive"] = r.chargingActive;
  rail["reason"] = r.railReason ? r.railReason : "standby";
  rail["voltageV"] = r.voltageV;
  rail["currentMa"] = r.currentMa;

  String out;
  serializeJson(doc, out);
  g_ws.textAll(out);
}

void HubWebServer::loop() {
  if (apMode_) {
    g_dns.processNextRequest();
  }
  g_ws.cleanupClients();
  if (otaRebootPending_ && (int32_t)(millis() - otaRebootAtMs_) >= 0) {
    otaRebootPending_ = false;
    ESP.restart();
  }
}
