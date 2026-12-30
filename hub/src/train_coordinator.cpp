#include "train_coordinator.h"

#include <Arduino.h>
#include <ESPmDNS.h>
#include <LittleFS.h>
#include <Preferences.h>
#include <WiFi.h>
#include <WiFiClient.h>

#include "power_monitor.h"

static bool resolveMdnsHost_(String& host) {
  if (!host.endsWith(".local")) return true;
  if (WiFi.status() != WL_CONNECTED) return false;
  struct CacheEntry {
    char name[48];
    IPAddress ip;
    uint32_t ts;
  };
  static CacheEntry cache[4] = {};
  const uint32_t now = millis();
  for (int i = 0; i < 4; i++) {
    if (cache[i].name[0] && host.equalsIgnoreCase(cache[i].name) && (now - cache[i].ts) < 120000UL) {
      if (cache[i].ip != IPAddress(0, 0, 0, 0)) {
        host = cache[i].ip.toString();
        return true;
      }
      return false;
    }
  }
  String qName = host.substring(0, host.length() - 6);
  IPAddress ip = MDNS.queryHost(qName.c_str(), 400);
  int slot = 0;
  uint32_t oldest = cache[0].ts;
  for (int i = 0; i < 4; i++) {
    if (!cache[i].name[0] || host.equalsIgnoreCase(cache[i].name)) {
      slot = i;
      break;
    }
    if (cache[i].ts < oldest) {
      oldest = cache[i].ts;
      slot = i;
    }
  }
  strlcpy(cache[slot].name, host.c_str(), sizeof(cache[slot].name));
  cache[slot].ip = ip;
  cache[slot].ts = now;
  if (ip != IPAddress(0, 0, 0, 0)) {
    host = ip.toString();
    return true;
  }
  return false;
}

static String urlEncode_(const String& s) {
  String out;
  for (size_t i = 0; i < s.length(); i++) {
    char c = s[i];
    if (isalnum(c) || c == '-' || c == '_' || c == '.' || c == '~') {
      out += c;
    } else {
      char buf[4];
      snprintf(buf, sizeof(buf), "%%%02X", (uint8_t)c);
      out += buf;
    }
  }
  return out;
}

static String normalizeSlug_(const String& s) {
  String out = s;
  out.trim();
  out.toLowerCase();
  out.replace("_", "-");
  return out;
}

float TrainCoordinator::voltageToPctFloat_(float v) {
  static const float kV[] = {3.20f, 3.30f, 3.40f, 3.50f, 3.60f, 3.70f, 3.80f, 3.90f, 4.00f, 4.10f, 4.20f};
  static const float kP[] = {0.0f, 2.0f, 6.0f, 13.0f, 24.0f, 40.0f, 56.0f, 70.0f, 82.0f, 92.0f, 100.0f};
  float clamped = max(3.20f, min(4.20f, v));
  for (int i = 1; i < 11; i++) {
    if (clamped <= kV[i]) {
      float t = (clamped - kV[i - 1]) / (kV[i] - kV[i - 1]);
      return kP[i - 1] + t * (kP[i] - kP[i - 1]);
    }
  }
  return 100.0f;
}

int TrainCoordinator::voltageToPct_(float v) {
  return (int)roundf(voltageToPctFloat_(v));
}

static bool parseHttpUrl_(const char* url, String& host, uint16_t& port, String& path) {
  if (!url) return false;
  String s(url);
  if (s.startsWith("http://")) {
    s.remove(0, 7);
  } else {
    return false;
  }
  int slashIdx = s.indexOf('/');
  String hostPort = (slashIdx >= 0) ? s.substring(0, slashIdx) : s;
  path = (slashIdx >= 0) ? s.substring(slashIdx) : "/";
  int colonIdx = hostPort.indexOf(':');
  if (colonIdx >= 0) {
    host = hostPort.substring(0, colonIdx);
    int p = hostPort.substring(colonIdx + 1).toInt();
    port = (p > 0 && p < 65536) ? (uint16_t)p : 80;
  } else {
    host = hostPort;
    port = 80;
  }
  return host.length() > 0;
}

static void httpPostPlain_(const char* url) {
  String host, path;
  uint16_t port = 80;
  if (!parseHttpUrl_(url, host, port, path)) return;
  if (!resolveMdnsHost_(host)) return;
  WiFiClient client;
  client.setTimeout(600);
  if (!client.connect(host.c_str(), port, 450)) return;
  client.printf("POST %s HTTP/1.1\r\nHost: %s\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                path.c_str(), host.c_str());
  uint32_t t0 = millis();
  while (client.connected() && !client.available() && (millis() - t0 < 250)) {
    delay(2);
  }
  while (client.available()) client.read();
  client.stop();
}

static bool httpGetPlain_(const String& url, String& outBody) {
  String host, path;
  uint16_t port = 80;
  if (!parseHttpUrl_(url.c_str(), host, port, path)) return false;
  if (!resolveMdnsHost_(host)) return false;
  WiFiClient client;
  client.setTimeout(700);
  if (!client.connect(host.c_str(), port, 600)) return false;
  client.printf("GET %s HTTP/1.1\r\nHost: %s\r\nConnection: close\r\n\r\n",
                path.c_str(), host.c_str());
  uint32_t t0 = millis();
  while (client.connected() && !client.available() && (millis() - t0 < 700)) {
    delay(2);
  }
  if (!client.available()) {
    client.stop();
    return false;
  }
  String statusLine = client.readStringUntil('\n');
  bool is200 = (statusLine.indexOf(" 200") >= 0);
  int contentLength = -1;
  while (millis() - t0 < 800) {
    String h = client.readStringUntil('\n');
    h.trim();
    if (h.length() == 0) break;
    String hl = h;
    hl.toLowerCase();
    if (hl.startsWith("content-length:")) {
      contentLength = hl.substring(15).toInt();
    }
  }
  outBody = "";
  if (is200) {
    if (contentLength > 0 && contentLength < 4096) {
      outBody.reserve(contentLength + 1);
      while ((int)outBody.length() < contentLength && (millis() - t0 < 800)) {
        if (client.available()) {
          outBody += (char)client.read();
        } else {
          delay(2);
        }
      }
    } else {
      uint32_t lastByteMs = millis();
      while (millis() - t0 < 800 && (millis() - lastByteMs < 150)) {
        if (client.available()) {
          outBody += (char)client.read();
          lastByteMs = millis();
        } else if (!client.connected()) {
          break;
        } else {
          delay(2);
        }
      }
    }
  }
  client.stop();
  return is200 && outBody.length() > 0;
}

void TrainCoordinator::httpWorkerTask_(void* param) {
  TrainCoordinator* self = static_cast<TrainCoordinator*>(param);
  HttpJob job;
  for (;;) {
    if (xQueueReceive(self->httpQueue_, &job, portMAX_DELAY) == pdTRUE) {
      if (WiFi.status() == WL_CONNECTED || WiFi.softAPgetStationNum() > 0) {
        httpPostPlain_(job.url);
      }
      vTaskDelay(pdMS_TO_TICKS(5));
    }
  }
}

void TrainCoordinator::enqueueRestPost_(const String& url) {
  if (!httpQueue_ || !url.length()) return;
  if (url.length() >= sizeof(HttpJob::url)) return;
  HttpJob job;
  strlcpy(job.url, url.c_str(), sizeof(job.url));
  xQueueSend(httpQueue_, &job, 0);
}

String TrainCoordinator::resolveTrainBaseUrl_(const TrainInfo& t) const {
  if (t.resolvedIp.length() >= 7) {
    return "http://" + t.resolvedIp;
  }
  return t.host;
}

void TrainCoordinator::begin(BroadcastFn broadcast) {
  broadcast_ = broadcast;
  dispatcher_.begin();
  loadSleepConfig_();

  httpQueue_ = xQueueCreate(HUB_CMD_QUEUE_LEN, sizeof(HttpJob));
  if (httpQueue_) {
    xTaskCreate(httpWorkerTask_, "hub_http", 4096, this, 1, nullptr);
  }

  // Seed default train matching the starter kit's lok_1.yaml
  trainCount_ = 1;
  trains_[0].id = "train_1";
  trains_[0].name = "Kohlezug #1";
  trains_[0].entityPrefix = "lok_1";
  trains_[0].host = "http://lok-1.local";
  trains_[0].lastActiveMs = millis();

  if (LittleFS.exists("/state.json")) {
    File f = LittleFS.open("/state.json", "r");
    if (f) {
      loadFromStateJson(f.readString());
      f.close();
    }
  }
}

void TrainCoordinator::loadFromStateJson(const String& json) {
  JsonDocument doc;
  if (deserializeJson(doc, json) != DeserializationError::Ok) return;

  JsonArrayConst arr = doc["trains"].as<JsonArrayConst>();
  if (!arr.isNull() && arr.size() > 0) {
    size_t n = 0;
    for (JsonObjectConst obj : arr) {
      if (n >= HUB_MAX_TRAINS) break;
      String id = obj["id"] | String("train_" + String(n + 1));
      String name = obj["name"] | String("Zug #" + String(n + 1));
      String prefix = obj["entityPrefix"] | String("lok_" + String(n + 1));
      String host = obj["esphomeUrl"] | "";
      if (host == "http://192.168.1.51" || host == "http://192.168.1.51/") {
        host = "";
      }
      if (!host.length()) {
        String slug = prefix;
        slug.replace("_", "-");
        host = "http://" + slug + ".local";
      }
      while (host.endsWith("/")) host.remove(host.length() - 1);

      bool sameTrain = (n < trainCount_ && trains_[n].id == id);
      if (!sameTrain) {
        trains_[n] = TrainInfo{};
      }
      trains_[n].id = id;
      trains_[n].name = name;
      trains_[n].entityPrefix = prefix;
      trains_[n].host = host;
      trains_[n].enabled = obj["enabled"] | true;
      if (trains_[n].lastActiveMs == 0) trains_[n].lastActiveMs = millis();
      n++;
    }
    trainCount_ = n;
  }

  JsonObjectConst trackObj = doc["track"].as<JsonObjectConst>();
  if (!trackObj.isNull()) {
    dispatcher_.loadTrackFromJson(trackObj);
    // Re-match already-known train NFC tags against updated track tiles (e.g. newly assigned charger tag)
    for (size_t i = 0; i < trainCount_; i++) {
      if (trains_[i].lastRfidUid.length() > 3) {
        int tileIdx = dispatcher_.findTileByRfid(trains_[i].lastRfidUid);
        if (tileIdx >= 0) {
          trains_[i].currentTileIdx = tileIdx;
          handleChargerRfid_(trains_[i], tileIdx);
          broadcastTelemetry_(trains_[i]);
        }
      }
    }
  }

  JsonObjectConst settingsObj = doc["settings"].as<JsonObjectConst>();
  if (!settingsObj.isNull()) {
    if (settingsObj["autoMode"].is<bool>()) {
      autoMode_ = settingsObj["autoMode"].as<bool>();
    }
    if (settingsObj["railwayPower"].is<bool>()) {
      railwayPower_ = settingsObj["railwayPower"].as<bool>();
    }
    JsonObjectConst sleepObj = settingsObj["sleep"].as<JsonObjectConst>();
    if (!sleepObj.isNull()) {
      setSleepConfig(sleepObj);
    }
    dispatcher_.loadSettingsFromJson(settingsObj);
  }

  Serial.printf("[HUB] State loaded: %u train(s), %d tile(s)\n",
                (unsigned)trainCount_, dispatcher_.tileCount());
}

void TrainCoordinator::setSchedule(JsonObjectConst schedObj) {
  dispatcher_.loadScheduleFromJson(schedObj, true);
}

void TrainCoordinator::writeScheduleJson(JsonObject out) const {
  dispatcher_.writeScheduleJson(out);
}

void TrainCoordinator::loadSleepConfig_() {
  Preferences p;
  if (!p.begin("hub_sleep", true)) return;
  sleepCfg_.hubDisplaySleepMin = p.getUShort("hdmin", sleepCfg_.hubDisplaySleepMin);
  sleepCfg_.hubSleepOnPowerOff = p.getBool("hpoff", sleepCfg_.hubSleepOnPowerOff);
  sleepCfg_.trainSleepEnabled = p.getBool("ten", sleepCfg_.trainSleepEnabled);
  sleepCfg_.trainIdleMinutes = p.getUShort("timin", sleepCfg_.trainIdleMinutes);
  sleepCfg_.trainWakeIntervalSec = p.getUShort("twsec", sleepCfg_.trainWakeIntervalSec);
  sleepCfg_.trainSleepOnPowerOff = p.getBool("tpoff", sleepCfg_.trainSleepOnPowerOff);
  p.end();
}

void TrainCoordinator::saveSleepConfig_() {
  Preferences p;
  if (!p.begin("hub_sleep", false)) return;
  p.putUShort("hdmin", sleepCfg_.hubDisplaySleepMin);
  p.putBool("hpoff", sleepCfg_.hubSleepOnPowerOff);
  p.putBool("ten", sleepCfg_.trainSleepEnabled);
  p.putUShort("timin", sleepCfg_.trainIdleMinutes);
  p.putUShort("twsec", sleepCfg_.trainWakeIntervalSec);
  p.putBool("tpoff", sleepCfg_.trainSleepOnPowerOff);
  p.end();
}

void TrainCoordinator::setSleepConfig(JsonObjectConst obj) {
  if (obj.isNull()) return;
  if (obj["hubDisplaySleepMin"].is<int>()) {
    sleepCfg_.hubDisplaySleepMin = (uint16_t)max(0, min(60, obj["hubDisplaySleepMin"].as<int>()));
  }
  if (obj["hubSleepOnPowerOff"].is<bool>()) {
    sleepCfg_.hubSleepOnPowerOff = obj["hubSleepOnPowerOff"].as<bool>();
  }
  if (obj["trainSleepEnabled"].is<bool>()) {
    sleepCfg_.trainSleepEnabled = obj["trainSleepEnabled"].as<bool>();
  }
  if (obj["trainIdleMinutes"].is<int>()) {
    sleepCfg_.trainIdleMinutes = (uint16_t)max(1, min(60, obj["trainIdleMinutes"].as<int>()));
  }
  if (obj["trainWakeIntervalSec"].is<int>()) {
    sleepCfg_.trainWakeIntervalSec = (uint16_t)max(10, min(600, obj["trainWakeIntervalSec"].as<int>()));
  }
  if (obj["trainSleepOnPowerOff"].is<bool>()) {
    sleepCfg_.trainSleepOnPowerOff = obj["trainSleepOnPowerOff"].as<bool>();
  }
  saveSleepConfig_();
}

void TrainCoordinator::writeSleepConfigJson(JsonObject out) const {
  out["hubDisplaySleepMin"] = sleepCfg_.hubDisplaySleepMin;
  out["hubSleepOnPowerOff"] = sleepCfg_.hubSleepOnPowerOff;
  out["trainSleepEnabled"] = sleepCfg_.trainSleepEnabled;
  out["trainIdleMinutes"] = sleepCfg_.trainIdleMinutes;
  out["trainWakeIntervalSec"] = sleepCfg_.trainWakeIntervalSec;
  out["trainSleepOnPowerOff"] = sleepCfg_.trainSleepOnPowerOff;
}

String TrainCoordinator::getChargerRfidUid() const {
  const int cIdx = dispatcher_.findChargerTile();
  if (cIdx >= 0) {
    const char* uid = dispatcher_.tileAt(cIdx).rfidUid;
    if (uid && uid[0]) {
      return String(uid);
    }
  }
  return String("04:43:D1:13:BD:2A:81");
}

void TrainCoordinator::registerPairedTrain(const uint8_t /*mac*/[6], const String& deviceName,
                                           uint8_t modelType, uint8_t featuresMask,
                                           String& outPrefix, String& outName) {
  int existingIdx = -1;
  TrainInfo* t = nullptr;
  if (deviceName.length() > 0) {
    t = findTrainByDevice_(deviceName, &existingIdx);
  }
  if (!t) {
    if (trainCount_ < HUB_MAX_TRAINS) {
      size_t idx = trainCount_++;
      t = &trains_[idx];
      *t = TrainInfo{};
      t->id = "train_" + String(idx + 1);
      t->entityPrefix = "lok_" + String(idx + 1);
      t->name = "Lok #" + String(idx + 1);
      String slug = t->entityPrefix;
      slug.replace("_", "-");
      t->host = "http://" + slug + ".local";
      t->enabled = true;
    } else {
      // Reuse last slot if fleet is full
      t = &trains_[HUB_MAX_TRAINS - 1];
    }
  }

  t->online = false;
  t->isSleeping = false;
  t->lastActiveMs = millis();
  t->lastSleepCmdMs = millis();

  outPrefix = t->entityPrefix;
  outName = t->name;

  if (broadcast_) {
    const char* modelNames[] = {"coal_steam", "steam", "express", "cargo", "diesel"};
    const char* modelStr = (modelType < 5) ? modelNames[modelType] : "coal_steam";
    JsonDocument doc;
    doc["type"] = "train_paired";
    doc["trainId"] = t->id;
    doc["name"] = t->name;
    doc["entityPrefix"] = t->entityPrefix;
    doc["model"] = modelStr;
    doc["featuresMask"] = featuresMask;
    String out;
    serializeJson(doc, out);
    broadcast_(out);
  }
  broadcastTelemetry_(*t);
}

bool TrainCoordinator::hasMovingTrain() const {
  for (size_t i = 0; i < trainCount_; i++) {
    if (trains_[i].speed > 0 && !trains_[i].isSleeping) return true;
  }
  return false;
}

void TrainCoordinator::wakeAllTrains() {
  const uint32_t now = millis();
  const int chargerIdx = dispatcher_.findChargerTile();
  bool pulsedRail = false;
  for (size_t i = 0; i < trainCount_; i++) {
    TrainInfo& t = trains_[i];
    const bool wasSleeping = t.isSleeping;
    t.isSleeping = false;
    t.lastActiveMs = now;
    t.lastSleepCmdMs = now;
    if (wasSleeping) {
      broadcastTelemetry_(t);
      if (!pulsedRail && power_ && !railFault_ &&
          (chargerIdx < 0 || t.currentTileIdx == chargerIdx || trainCount_ == 1)) {
        power_->requestCharging(3000, "train_wake");
        pulsedRail = true;
      }
    }
  }
}

bool TrainCoordinator::shouldTrainSleepNow_(const TrainInfo& t, uint32_t now) const {
  if (!sleepCfg_.trainSleepEnabled) return false;
  if (!t.enabled || t.speed > 0 || t.isCharging || t.returnToCharge) return false;
  if (chargingRailTrainId_.length() > 0 && chargingRailTrainId_ == t.id) {
    return false;
  }
  const int chargerIdx = dispatcher_.findChargerTile();
  if (chargerIdx >= 0 && t.currentTileIdx == chargerIdx && t.batteryPct < 95 && railwayPower_) {
    return false;
  }
  if (dispatcher_.chargerSlotTrainId().length() > 0 && dispatcher_.chargerSlotTrainId() == t.id) {
    return false;
  }
  if (sleepCfg_.trainSleepOnPowerOff &&
      (!railwayPower_ || dispatcher_.phase() == HubAutoPhase::SCHEDULE_IDLE)) {
    return true;
  }
  const uint32_t idleMs = (uint32_t)sleepCfg_.trainIdleMinutes * 60000UL;
  if (t.lastActiveMs > 0 && (now - t.lastActiveMs) >= idleMs) {
    return true;
  }
  return false;
}

bool TrainCoordinator::evaluateTrainSleepDecision(const String& deviceName, uint32_t* outSleepSec) {
  if (outSleepSec) *outSleepSec = sleepCfg_.trainWakeIntervalSec;
  int idx = -1;
  TrainInfo* t = findTrainByDevice_(deviceName, &idx);
  if (!t) {
    if (trainCount_ == 1) t = &trains_[0];
    else return false;
  }
  const uint32_t now = millis();
  if (shouldTrainSleepNow_(*t, now)) {
    t->isSleeping = true;
    t->lastSleepCmdMs = now;
    broadcastTelemetry_(*t);
    return true;
  }
  if (t->isSleeping) {
    t->isSleeping = false;
    t->lastActiveMs = now;
    broadcastTelemetry_(*t);
  }
  return false;
}

TrainInfo* TrainCoordinator::findTrain_(const String& id, const String& prefix, int* outIdx) {
  for (size_t i = 0; i < trainCount_; i++) {
    if ((id.length() && trains_[i].id == id) ||
        (prefix.length() && trains_[i].entityPrefix == prefix)) {
      if (outIdx) *outIdx = (int)i;
      return &trains_[i];
    }
  }
  return nullptr;
}

TrainInfo* TrainCoordinator::findTrainByDevice_(const String& deviceName, int* outIdx) {
  String target = normalizeSlug_(deviceName);
  if (!target.length()) return nullptr;
  for (size_t i = 0; i < trainCount_; i++) {
    String pSlug = normalizeSlug_(trains_[i].entityPrefix);
    if (target == pSlug || target == normalizeSlug_(trains_[i].id)) {
      if (outIdx) *outIdx = (int)i;
      return &trains_[i];
    }
  }
  return nullptr;
}

const TrainInfo* TrainCoordinator::getChargingTrain() const {
  for (size_t i = 0; i < trainCount_; i++) {
    if (trains_[i].isCharging) return &trains_[i];
  }
  return nullptr;
}

void TrainCoordinator::updateBattery_(TrainInfo& t, float v) {
  if (v < 2.5f || v > 4.5f) return;
  float clamped = max(3.10f, min(4.25f, v));
  if (!t.batteryInit) {
    t.smoothedVoltage = clamped;
    t.batteryInit = true;
    t.batteryPct = voltageToPct_(t.smoothedVoltage);
  } else {
    float delta = (clamped - t.smoothedVoltage) * 0.18f;
    if (delta > 0.03f) delta = 0.03f;
    if (delta < -0.03f) delta = -0.03f;
    t.smoothedVoltage += delta;
    float targetPct = voltageToPctFloat_(t.smoothedVoltage);
    if (fabsf(targetPct - (float)t.batteryPct) >= 1.5f || targetPct <= 0.5f || targetPct >= 99.5f) {
      t.batteryPct = (int)roundf(targetPct);
    }
  }
  t.batteryVoltage = t.smoothedVoltage;
}

bool TrainCoordinator::fetchRestJson_(const String& url, JsonDocument& doc) {
  if (WiFi.status() != WL_CONNECTED && WiFi.softAPgetStationNum() == 0) return false;
  String body;
  if (!httpGetPlain_(url, body)) return false;
  return (deserializeJson(doc, body) == DeserializationError::Ok);
}

void TrainCoordinator::broadcastTelemetry_(const TrainInfo& t) {
  if (!broadcast_) return;
  JsonDocument doc;
  doc["type"] = "train_telemetry";
  doc["trainId"] = t.id;
  doc["entityPrefix"] = t.entityPrefix;
  doc["online"] = t.online;
  doc["speed"] = t.speed;
  doc["direction"] = t.direction;
  doc["batteryVoltage"] = t.batteryVoltage;
  doc["batteryPct"] = t.batteryPct;
  doc["isCharging"] = t.isCharging;
  doc["sleeping"] = t.isSleeping;
  doc["lightOn"] = t.lightOn;
  doc["steamMode"] = t.steamMode;
  doc["holdReason"] = t.holdReason;
  if (t.currentTileIdx >= 0 && t.currentTileIdx < dispatcher_.tileCount()) {
    doc["currentTileId"] = dispatcher_.tileAt(t.currentTileIdx).id;
  }
  if (t.lastRfidUid.length() > 0) {
    doc["lastRfidUid"] = t.lastRfidUid;
  }
  String out;
  serializeJson(doc, out);
  broadcast_(out);
}

void TrainCoordinator::syncViewsToDispatcher_() {
  for (size_t i = 0; i < trainCount_; i++) {
    TrainControlView& v = views_[i];
    const TrainInfo& t = trains_[i];
    v.id = t.id;
    v.name = t.name;
    v.online = t.online;
    v.enabled = t.enabled;
    v.speed = t.speed;
    v.direction = t.direction;
    v.batteryPct = t.batteryPct;
    v.isCharging = t.isCharging;
    v.returnToCharge = t.returnToCharge;
    v.currentTileIdx = t.currentTileIdx;
    v.entryPort = t.entryPort;
    v.holdReason = t.holdReason;
    v.lastRfidMs = t.lastRfidMs;
    v.lastCmdMs = t.lastCmdMs;
  }
}

void TrainCoordinator::syncViewsFromDispatcher_() {
  for (size_t i = 0; i < trainCount_; i++) {
    trains_[i].currentTileIdx = views_[i].currentTileIdx;
    trains_[i].entryPort = views_[i].entryPort;
    trains_[i].holdReason = views_[i].holdReason;
    trains_[i].lastRfidMs = views_[i].lastRfidMs;
    trains_[i].lastCmdMs = views_[i].lastCmdMs;
  }
}

void TrainCoordinator::disarmRailIfOwned_(const String& trainId) {
  if (chargingRailTrainId_.length() > 0 && chargingRailTrainId_ == trainId) {
    chargingRailTrainId_ = "";
    railArmedAtMs_ = 0;
    if (power_) {
      power_->stopCharging();
    }
  }
}

void TrainCoordinator::handleChargerRfid_(TrainInfo& t, int tileIdx) {
  if (tileIdx < 0 || tileIdx >= dispatcher_.tileCount()) return;
  const TrackNode& node = dispatcher_.tileAt(tileIdx);
  if (node.kind == TrackTileKind::CHARGER) {
    const bool wantsCharge =
        railwayPower_ && !emergencyActive_ && !railFault_ && t.enabled &&
        (t.batteryPct < 99 || t.returnToCharge);
    if (wantsCharge) {
      if (t.speed > 0) {
        t.speed = 0;
        t.direction = "stop";
        t.lastCmdMs = millis();
        String base = resolveTrainBaseUrl_(t);
        enqueueRestPost_(base + "/number/Speed/set?value=0");
        enqueueRestPost_(base + "/select/Direction/set?option=stop");
      }
      chargingRailTrainId_ = t.id;
      railArmedAtMs_ = millis();
      if (power_) {
        power_->requestCharging(RAIL_NFC_GRACE_MS, "nfc_dock");
      }
    }
  } else {
    disarmRailIfOwned_(t.id);
  }
}

void TrainCoordinator::cmdTrainSpeed(size_t trainIdx, int speed) {
  if (trainIdx >= trainCount_) return;
  TrainInfo& t = trains_[trainIdx];
  const int clamped = max(0, min(100, speed));
  if (clamped > 0) {
    disarmRailIfOwned_(t.id);
  }
  t.speed = clamped;
  t.lastCmdMs = millis();
  views_[trainIdx].speed = t.speed;
  views_[trainIdx].lastCmdMs = t.lastCmdMs;
  enqueueRestPost_(resolveTrainBaseUrl_(t) + "/number/Speed/set?value=" + String(t.speed));
}

void TrainCoordinator::cmdTrainDirection(size_t trainIdx, const char* dir) {
  if (trainIdx >= trainCount_ || !dir) return;
  TrainInfo& t = trains_[trainIdx];
  t.direction = dir;
  t.lastCmdMs = millis();
  views_[trainIdx].direction = t.direction;
  views_[trainIdx].lastCmdMs = t.lastCmdMs;
  enqueueRestPost_(resolveTrainBaseUrl_(t) + "/select/Direction/set?option=" + urlEncode_(t.direction));
}

void TrainCoordinator::cmdTrainReturnToCharge(size_t trainIdx, bool on) {
  if (trainIdx >= trainCount_) return;
  TrainInfo& t = trains_[trainIdx];
  t.returnToCharge = on;
  t.lastCmdMs = millis();
  views_[trainIdx].returnToCharge = on;
  views_[trainIdx].lastCmdMs = t.lastCmdMs;
  enqueueRestPost_(resolveTrainBaseUrl_(t) + "/switch/Return%20to%20Charge/" + (on ? "turn_on" : "turn_off"));
}

void TrainCoordinator::cmdSwitchBranch(int tileIdx, bool diverge) {
  TrackNode* n = dispatcher_.mutableTileAt(tileIdx);
  if (!n) return;
  const char* branch = diverge ? "diverge" : "straight";
  if (n->deviceHost[0] || n->resolvedIp[0]) {
    String base = n->resolvedIp[0] ? ("http://" + String(n->resolvedIp)) : String(n->deviceHost);
    enqueueRestPost_(base + "/select/Branch/set?option=" + branch);
  }
  if (broadcast_) {
    JsonDocument ev;
    ev["type"] = "track_element_state";
    ev["tileId"] = n->id;
    ev["branch"] = branch;
    String out;
    serializeJson(ev, out);
    broadcast_(out);
  }
}

void TrainCoordinator::cmdCrossingActive(int tileIdx, bool active) {
  TrackNode* n = dispatcher_.mutableTileAt(tileIdx);
  if (!n) return;
  n->crossingActive = active;
  if (n->deviceHost[0] || n->resolvedIp[0]) {
    String base = n->resolvedIp[0] ? ("http://" + String(n->resolvedIp)) : String(n->deviceHost);
    enqueueRestPost_(base + "/switch/Crossing/" + (active ? "turn_on" : "turn_off"));
  }
  if (broadcast_) {
    JsonDocument ev;
    ev["type"] = "track_element_state";
    ev["tileId"] = n->id;
    ev["active"] = active;
    String out;
    serializeJson(ev, out);
    broadcast_(out);
  }
}

void TrainCoordinator::emitTelemetry(size_t trainIdx) {
  if (trainIdx < trainCount_) {
    broadcastTelemetry_(trains_[trainIdx]);
  }
}

void TrainCoordinator::ingestDeviceEvent(JsonObjectConst ev, const String& remoteIp) {
  String type = ev["type"] | "";
  String device = ev["device"] | "";

  if (type == "bridge") {
    bridgeClosed_ = ev["closed"] | true;
    if (broadcast_) {
      JsonDocument outDoc;
      outDoc["type"] = "bridge_state";
      outDoc["closed"] = bridgeClosed_;
      String out;
      serializeJson(outDoc, out);
      broadcast_(out);
    }
    return;
  }

  if (type == "switch" || type == "crossing") {
    int tIdx = dispatcher_.findTileByHost(device);
    if (tIdx >= 0) {
      TrackNode* n = dispatcher_.mutableTileAt(tIdx);
      if (remoteIp.length() >= 7 && remoteIp.length() < sizeof(n->resolvedIp)) {
        strlcpy(n->resolvedIp, remoteIp.c_str(), sizeof(n->resolvedIp));
      }
      if (type == "switch") {
        String br = ev["branch"] | "straight";
        n->branchDiverge = (br == "diverge");
        if (broadcast_) {
          JsonDocument outDoc;
          outDoc["type"] = "track_element_state";
          outDoc["tileId"] = n->id;
          outDoc["branch"] = br;
          String out;
          serializeJson(outDoc, out);
          broadcast_(out);
        }
      } else {
        n->crossingActive = ev["active"] | false;
        if (broadcast_) {
          JsonDocument outDoc;
          outDoc["type"] = "track_element_state";
          outDoc["tileId"] = n->id;
          outDoc["active"] = n->crossingActive;
          String out;
          serializeJson(outDoc, out);
          broadcast_(out);
        }
      }
    }
    return;
  }

  int trainIdx = -1;
  TrainInfo* t = findTrainByDevice_(device, &trainIdx);
  if (!t) {
    // Fallback if only one train exists and event comes from an unnamed train
    if (trainCount_ == 1 && (type == "rfid" || type == "telemetry" || type == "charging")) {
      trainIdx = 0;
      t = &trains_[0];
    } else {
      return;
    }
  }

  if (remoteIp.length() >= 7) {
    t->resolvedIp = remoteIp;
  }
  t->online = true;
  t->missedPolls = 0;
  t->lastSeenMs = millis();
  if (type == "telemetry" && t->lastRfidUid.length() == 0) {
    t->needsRfidSync = true;
  }

  if (ev["voltage"].is<float>() || ev["voltage"].is<int>()) {
    updateBattery_(*t, ev["voltage"].as<float>());
  }
  if (ev["charging"].is<bool>()) {
    t->isCharging = ev["charging"].as<bool>();
    if (t->isCharging) {
      t->isSleeping = false;
      t->lastActiveMs = millis();
    }
  }
  if (ev["speed"].is<int>() || ev["speed"].is<float>()) {
    t->speed = max(0, min(100, (int)roundf(ev["speed"].as<float>())));
    if (t->speed > 0) {
      t->isSleeping = false;
      t->lastActiveMs = millis();
    }
  }
  if (ev["direction"].is<const char*>()) {
    t->direction = ev["direction"].as<const char*>();
  }

  if (type == "wakeup") {
    // Stay marked awake only if Hub decides not to send it straight back to sleep
    if (!shouldTrainSleepNow_(*t, millis())) {
      t->isSleeping = false;
      t->lastActiveMs = millis();
    }
    broadcastTelemetry_(*t);
    return;
  }

  if (type == "rfid") {
    t->isSleeping = false;
    t->needsRfidSync = false;
    t->lastActiveMs = millis();
    String uid = ev["uid"] | "";
    uid.trim();
    uid.toUpperCase();
    if (uid.length() > 3) {
      t->lastRfidUid = uid;
      t->lastRfidMs = millis();
      int tileIdx = dispatcher_.findTileByRfid(uid);
      if (tileIdx >= 0) {
        t->currentTileIdx = tileIdx;
        handleChargerRfid_(*t, tileIdx);
        syncViewsToDispatcher_();
        dispatcher_.onTrainRfid(views_, trainCount_, (size_t)trainIdx, tileIdx, autoMode_,
                                railwayPower_, bridgeClosed_, emergencyActive_, railFault_, *this);
        syncViewsFromDispatcher_();
      }
      if (broadcast_) {
        JsonDocument rDoc;
        rDoc["type"] = "rfid_scan";
        rDoc["trainId"] = t->id;
        rDoc["entityPrefix"] = t->entityPrefix;
        rDoc["uid"] = uid;
        String out;
        serializeJson(rDoc, out);
        broadcast_(out);
      }
    }
  }

  broadcastTelemetry_(*t);
}

void TrainCoordinator::pollTrain_(TrainInfo& t) {
  String base = resolveTrainBaseUrl_(t);
  if (!base.length()) return;
  JsonDocument doc;
  bool gotBat = fetchRestJson_(base + "/sensor/Battery%20Voltage", doc);
  if (!gotBat) {
    if (t.missedPolls < 255) t.missedPolls++;
    if (t.online && t.missedPolls >= 3 && (millis() - t.lastSeenMs) > 45000UL) {
      t.online = false;
      broadcastTelemetry_(t);
    }
    return;
  }

  t.missedPolls = 0;
  t.needsRfidSync = false;
  t.online = true;
  t.lastSeenMs = millis();
  float v = doc["value"] | t.batteryVoltage;
  updateBattery_(t, v);

  doc.clear();
  if (fetchRestJson_(base + "/binary_sensor/Is%20Charging", doc)) {
    t.isCharging = doc["value"] | false;
  }

  doc.clear();
  if (fetchRestJson_(base + "/text_sensor/RFID%20UID", doc)) {
    String uid = doc["state"] | "";
    uid.trim();
    uid.toUpperCase();
    if (uid.length() > 3 && (uid != t.lastRfidUid || t.currentTileIdx < 0)) {
      t.lastRfidUid = uid;
      t.lastRfidMs = millis();
      int tileIdx = dispatcher_.findTileByRfid(uid);
      if (tileIdx >= 0) {
        t.currentTileIdx = tileIdx;
        handleChargerRfid_(t, tileIdx);
      }
      if (broadcast_) {
        JsonDocument ev;
        ev["type"] = "rfid_scan";
        ev["trainId"] = t.id;
        ev["entityPrefix"] = t.entityPrefix;
        ev["uid"] = uid;
        String out;
        serializeJson(ev, out);
        broadcast_(out);
      }
    }
  }

  broadcastTelemetry_(t);
}

void TrainCoordinator::handleCommand(JsonObjectConst cmd) {
  String type = cmd["type"] | "";

  if (type == "sync_time") {
    uint64_t epoch = cmd["epoch"] | 0ULL;
    dispatcher_.syncEpoch(epoch);
    return;
  }

  if (type == "set_schedule") {
    JsonObjectConst sched = cmd["schedule"].as<JsonObjectConst>();
    if (!sched.isNull()) {
      dispatcher_.loadScheduleFromJson(sched, true);
    }
    return;
  }

  if (type == "set_sleep") {
    JsonObjectConst slp = cmd["sleep"].as<JsonObjectConst>();
    if (!slp.isNull()) {
      setSleepConfig(slp);
    }
    return;
  }

  if (type == "wake_trains") {
    wakeAllTrains();
    return;
  }

  if (type == "set_railway_power") {
    railwayPower_ = cmd["value"] | true;
    if (!railwayPower_) {
      chargingRailTrainId_ = "";
      railArmedAtMs_ = 0;
      if (power_) power_->stopCharging();
      for (size_t i = 0; i < trainCount_; i++) {
        trains_[i].speed = 0;
        trains_[i].direction = "stop";
        enqueueRestPost_(resolveTrainBaseUrl_(trains_[i]) + "/number/Speed/set?value=0");
        enqueueRestPost_(resolveTrainBaseUrl_(trains_[i]) + "/select/Direction/set?option=stop");
      }
    } else {
      emergencyActive_ = false;
      wakeAllTrains();
    }
    return;
  }

  if (type == "set_auto_mode") {
    autoMode_ = cmd["value"] | false;
    if (!autoMode_) {
      for (size_t i = 0; i < trainCount_; i++) {
        trains_[i].holdReason = "";
      }
    }
    return;
  }

  if (type == "track_element") {
    String tileId = cmd["tileId"] | "";
    String elemType = cmd["elementType"] | "";
    String host = cmd["prefix"] | "";
    if (!host.startsWith("http")) {
      String slug = host;
      slug.replace("_", "-");
      host = "http://" + slug + ".local";
    }
    int tileIdx = dispatcher_.findTileById(tileId);
    if (elemType.startsWith("switch")) {
      String branch = cmd["branch"] | "straight";
      if (tileIdx >= 0) {
        dispatcher_.mutableTileAt(tileIdx)->branchDiverge = (branch == "diverge");
        dispatcher_.mutableTileAt(tileIdx)->lastCmdMs = millis();
      }
      enqueueRestPost_(host + "/select/Branch/set?option=" + urlEncode_(branch));
      if (broadcast_) {
        JsonDocument ev;
        ev["type"] = "track_element_state";
        ev["tileId"] = tileId;
        ev["branch"] = branch;
        String out;
        serializeJson(ev, out);
        broadcast_(out);
      }
    } else if (elemType == "crossing" || elemType == "burgtor") {
      bool active = cmd["active"] | false;
      if (tileIdx >= 0) {
        dispatcher_.mutableTileAt(tileIdx)->crossingActive = active;
        dispatcher_.mutableTileAt(tileIdx)->lastCmdMs = millis();
      }
      enqueueRestPost_(host + "/switch/Crossing/" + (active ? "turn_on" : "turn_off"));
      if (broadcast_) {
        JsonDocument ev;
        ev["type"] = "track_element_state";
        ev["tileId"] = tileId;
        ev["active"] = active;
        String out;
        serializeJson(ev, out);
        broadcast_(out);
      }
    }
    return;
  }

  if (type == "train_command") {
    String id = cmd["trainId"] | "";
    String prefix = cmd["entityPrefix"] | "";
    String command = cmd["command"] | "";
    TrainInfo* t = findTrain_(id, prefix);
    if (!t) return;
    String base = resolveTrainBaseUrl_(*t);

    if (command == "set_speed") {
      const int nextSpd = cmd["value"] | 0;
      if (nextSpd > 0) disarmRailIfOwned_(t->id);
      t->speed = nextSpd;
      t->lastCmdMs = millis();
      t->lastActiveMs = millis();
      enqueueRestPost_(base + "/number/Speed/set?value=" + String(t->speed));
      if (t->speed > 0) emergencyActive_ = false;
    } else if (command == "set_direction") {
      t->direction = cmd["value"] | String("stop");
      t->lastCmdMs = millis();
      enqueueRestPost_(base + "/select/Direction/set?option=" + urlEncode_(t->direction));
    } else if (command == "emergency_stop") {
      chargingRailTrainId_ = "";
      railArmedAtMs_ = 0;
      if (power_) power_->stopCharging();
      t->speed = 0;
      t->direction = "stop";
      t->lastCmdMs = millis();
      emergencyActive_ = true;
      enqueueRestPost_(base + "/button/Emergency%20Stop/press");
    } else if (command == "set_steam") {
      t->steamMode = cmd["value"] | String("off");
      enqueueRestPost_(base + "/select/Steam%20Mode/set?option=" + urlEncode_(t->steamMode));
    } else if (command == "set_light") {
      bool on = cmd["value"]["on"] | false;
      t->lightOn = on;
      if (!on) {
        enqueueRestPost_(base + "/light/WS2812/turn_off");
      } else {
        String eff = cmd["value"]["effect"] | "";
        int briPct = cmd["value"]["brightnessPct"] | 85;
        int bri = (int)roundf(max(10, min(100, briPct)) * 2.55f);
        String url = base + "/light/WS2812/turn_on?brightness=" + String(bri);
        if (eff.length()) url += "&effect=" + urlEncode_(eff);
        enqueueRestPost_(url);
      }
    } else if (command == "set_cabin_light") {
      bool on = cmd["value"]["on"] | false;
      if (!on) {
        enqueueRestPost_(base + "/light/Cabin%20Light/turn_off");
      } else {
        String eff = cmd["value"]["effect"] | "";
        String url = base + "/light/Cabin%20Light/turn_on?brightness=255";
        if (eff.length()) url += "&effect=" + urlEncode_(eff);
        enqueueRestPost_(url);
      }
    } else if (command == "trigger_horn") {
      enqueueRestPost_(base + "/button/Horn/press");
    } else if (command == "set_horn_sound") {
      String opt = cmd["value"] | String("Dampfpfeife");
      enqueueRestPost_(base + "/select/Horn%20Sound/set?option=" + urlEncode_(opt));
    } else if (command == "set_sound_volume") {
      int vol = cmd["value"] | 60;
      enqueueRestPost_(base + "/number/Sound%20Volume/set?value=" + String(vol));
    } else if (command == "set_sound") {
      bool on = cmd["value"] | false;
      enqueueRestPost_(base + "/switch/Driving%20Sound/" + (on ? "turn_on" : "turn_off"));
    } else if (command == "set_return_to_charge") {
      bool on = cmd["value"] | false;
      t->returnToCharge = on;
      enqueueRestPost_(base + "/switch/Return%20to%20Charge/" + (on ? "turn_on" : "turn_off"));
      if (on && t->currentTileIdx >= 0 && t->currentTileIdx == dispatcher_.findChargerTile() &&
          railwayPower_ && !emergencyActive_ && !railFault_ && t->enabled) {
        chargingRailTrainId_ = t->id;
        railArmedAtMs_ = millis();
        if (power_) power_->requestCharging(RAIL_NFC_GRACE_MS, "nfc_dock");
      } else if (!on && !t->isCharging) {
        disarmRailIfOwned_(t->id);
      }
    } else if (command == "set_enabled") {
      bool on = cmd["value"] | true;
      t->enabled = on;
      enqueueRestPost_(base + "/switch/Enabled/" + (on ? "turn_on" : "turn_off"));
    }
  }
}

void TrainCoordinator::loop() {
  const uint32_t now = millis();

  // 1. Run autonomous 24/7 dispatcher every 500 ms
  if (now - lastDispatchMs_ >= 500) {
    lastDispatchMs_ = now;
    syncViewsToDispatcher_();
    dispatcher_.tick(views_, trainCount_, autoMode_, railwayPower_, bridgeClosed_,
                     emergencyActive_, railFault_, *this);
    syncViewsFromDispatcher_();

    // Supervise on-demand MOSFET charging rail ownership
    if (power_) {
      if (chargingRailTrainId_.length() > 0) {
        if (!railwayPower_ || emergencyActive_ || railFault_) {
          chargingRailTrainId_ = "";
          railArmedAtMs_ = 0;
          power_->stopCharging();
        } else if (!power_->status().enabled) {
          chargingRailTrainId_ = "";
          railArmedAtMs_ = 0;
        } else {
          const TrainInfo* owner = findTrain_(chargingRailTrainId_, "");
          if (!owner || !owner->online || !owner->enabled ||
              (owner->batteryPct >= 99 && !owner->isCharging &&
               (now - railArmedAtMs_ > RAIL_NFC_GRACE_MS))) {
            chargingRailTrainId_ = "";
            railArmedAtMs_ = 0;
            power_->stopCharging();
          }
        }
      } else if (!power_->status().enabled && railwayPower_ && !emergencyActive_ && !railFault_) {
        const String& slotId = dispatcher_.chargerSlotTrainId();
        const int chargerIdx = dispatcher_.findChargerTile();
        if (slotId.length() > 0 && chargerIdx >= 0) {
          TrainInfo* slotTrain = findTrain_(slotId, "");
          if (slotTrain && slotTrain->online && slotTrain->enabled &&
              slotTrain->speed == 0 && slotTrain->currentTileIdx == chargerIdx &&
              slotTrain->batteryPct < dispatcher_.config().chargeResumePct) {
            chargingRailTrainId_ = slotTrain->id;
            railArmedAtMs_ = now;
            power_->requestCharging(RAIL_NFC_GRACE_MS, "nfc_dock");
          }
        }
      }
    }
  }

  // 2. Periodically send idle trains to ESP32 Deep Sleep + RC522 PowerDown
  if (sleepCfg_.trainSleepEnabled) {
    for (size_t i = 0; i < trainCount_; i++) {
      TrainInfo& t = trains_[i];
      if (t.online && !t.isSleeping && shouldTrainSleepNow_(t, now) &&
          (now - t.lastSleepCmdMs >= 8000)) {
        String base = resolveTrainBaseUrl_(t);
        enqueueRestPost_(base + "/number/Sleep%20Duration/set?value=" + String(sleepCfg_.trainWakeIntervalSec));
        enqueueRestPost_(base + "/button/Enter%20Deep%20Sleep/press");
        t.isSleeping = true;
        t.lastSleepCmdMs = now;
        broadcastTelemetry_(t);
      }
    }
  }

  // 3. Fallback slow REST poll only for awake trains that need initial RFID sync or haven't pushed recently (> 28 s)
  if (trainCount_ == 0) return;
  if (now - lastPollMs_ < 2000) return;
  lastPollMs_ = now;

  TrainInfo& t = trains_[pollIdx_];
  pollIdx_ = (pollIdx_ + 1) % trainCount_;
  if (!t.isSleeping && (t.needsRfidSync || t.lastSeenMs == 0 || (now - t.lastSeenMs) > 28000UL)) {
    pollTrain_(t);
  }
}
