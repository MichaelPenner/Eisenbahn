#include "autonomous_dispatcher.h"

#include <Preferences.h>
#include <sys/time.h>
#include <time.h>

namespace {
constexpr const char* kHubTz = "CET-1CEST,M3.5.0,M10.5.0/3";
constexpr int8_t kDx[8] = {0, 1, 1, 1, 0, -1, -1, -1};
constexpr int8_t kDy[8] = {-1, -1, 0, 1, 1, 1, 0, -1};
}  // namespace

int8_t AutonomousDispatcher::rotatePort_(int8_t port, int16_t rotationDeg) {
  if (port < 0) return -1;
  int steps = ((rotationDeg / 45) % 8 + 8) % 8;
  return (int8_t)((port + steps) & 7);
}

int8_t AutonomousDispatcher::oppositePort_(int8_t port) {
  if (port < 0) return -1;
  return (int8_t)((port + 4) & 7);
}

void AutonomousDispatcher::normalizeHost_(const char* raw, char* out, size_t outLen) {
  out[0] = '\0';
  if (!raw || !raw[0]) return;
  String s(raw);
  s.trim();
  if (!s.length()) return;
  if (!s.startsWith("http://") && !s.startsWith("https://")) {
    // Strip optional HA domain prefix (e.g. "select.weiche_1_branch" -> "weiche-1")
    int dot = s.indexOf('.');
    if (dot > 0 && (s.startsWith("select.") || s.startsWith("switch.") || s.startsWith("cover.") ||
                    s.startsWith("binary_sensor."))) {
      s = s.substring(dot + 1);
      if (s.endsWith("_branch")) s.remove(s.length() - 7);
      if (s.endsWith("_crossing")) s.remove(s.length() - 9);
      if (s.endsWith("_barrier")) s.remove(s.length() - 8);
      if (s.endsWith("_closed")) s.remove(s.length() - 7);
    }
    s.replace("_", "-");
    s = "http://" + s + ".local";
  }
  while (s.endsWith("/")) s.remove(s.length() - 1);
  strlcpy(out, s.c_str(), outLen);
}

void AutonomousDispatcher::normalizeUid_(const char* raw, char* out, size_t outLen) {
  out[0] = '\0';
  if (!raw || !raw[0]) return;
  size_t j = 0;
  for (size_t i = 0; raw[i] && j + 1 < outLen; i++) {
    char c = raw[i];
    if (c == ' ' || c == '\t' || c == '\r' || c == '\n') continue;
    if (c == '-') c = ':';
    out[j++] = (char)toupper((unsigned char)c);
  }
  out[j] = '\0';
}

uint16_t AutonomousDispatcher::parseHHMM_(const char* str, uint16_t fallback) {
  if (!str) return fallback;
  int hh = 0, mm = 0;
  if (sscanf(str, "%d:%d", &hh, &mm) == 2 && hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
    return (uint16_t)(hh * 60 + mm);
  }
  return fallback;
}

void AutonomousDispatcher::formatHHMM_(uint16_t mins, char* out, size_t outLen) {
  uint16_t h = (mins / 60) % 24;
  uint16_t m = mins % 60;
  snprintf(out, outLen, "%02u:%02u", (unsigned)h, (unsigned)m);
}

void AutonomousDispatcher::initNodePorts_(TrackNode& node, const char* typeStr) {
  String t(typeStr ? typeStr : "");
  node.kind = TrackTileKind::OTHER;
  node.portA = node.portB = node.portC = node.portD = -1;

  int8_t a = -1, b = -1, c = -1, d = -1;
  if (t == "straight" || t == "straight_short" || t == "straight_medium" || t == "straight_mini" ||
      t == "wobbly_straight" || t == "elevated" || t == "quarry_tunnel" || t == "station" ||
      t == "steel_bridge" || t == "ramp" || t == "ramp_entry" || t == "ramp_mid" ||
      t == "ramp_crest" || t == "double_curve") {
    node.kind = TrackTileKind::STRAIGHT;
    a = 6; b = 2;  // W <-> E
  } else if (t == "charger") {
    node.kind = TrackTileKind::CHARGER;
    a = 6; b = 2;
  } else if (t == "bridge") {
    node.kind = TrackTileKind::BRIDGE;
    a = 6; b = 2;
  } else if (t == "crossing" || t == "burgtor") {
    node.kind = TrackTileKind::CROSSING;
    a = 6; b = 2;
  } else if (t == "curve_left" || t == "curve_short_left" || t == "ramp_curve_left") {
    node.kind = TrackTileKind::CURVE;
    a = 6; b = 0;  // W <-> N
  } else if (t == "curve_right" || t == "curve_short_right" || t == "ramp_curve_right") {
    node.kind = TrackTileKind::CURVE;
    a = 6; b = 4;  // W <-> S
  } else if (t == "curve_45_left") {
    node.kind = TrackTileKind::CURVE;
    a = 6; b = 1;  // W <-> NE
  } else if (t == "curve_45_right") {
    node.kind = TrackTileKind::CURVE;
    a = 6; b = 3;  // W <-> SE
  } else if (t == "switch_left") {
    node.kind = TrackTileKind::SWITCH;
    a = 6; b = 2; c = 0;  // trunk W, straight E, diverge N
  } else if (t == "switch_right") {
    node.kind = TrackTileKind::SWITCH;
    a = 6; b = 2; c = 4;  // trunk W, straight E, diverge S
  } else if (t == "switch_45_left") {
    node.kind = TrackTileKind::SWITCH;
    a = 6; b = 2; c = 1;  // trunk W, straight E, diverge NE
  } else if (t == "switch_45_right") {
    node.kind = TrackTileKind::SWITCH;
    a = 6; b = 2; c = 3;  // trunk W, straight E, diverge SE
  } else if (t == "switch_y" || t == "switch_y_45") {
    node.kind = TrackTileKind::SWITCH;
    a = 6; b = 1; c = 3;  // trunk W, straight NE, diverge SE
  } else if (t == "criss_cross") {
    node.kind = TrackTileKind::CRISS_CROSS;
    a = 6; b = 2; c = 5; d = 1;  // W<->E and SW<->NE
  } else if (t == "crossing_90") {
    node.kind = TrackTileKind::CROSSING_90;
    a = 6; b = 2; c = 0; d = 4;  // W<->E and N<->S
  } else if (t == "overpass") {
    node.kind = TrackTileKind::OVERPASS;
    a = 6; b = 2; c = 0; d = 4;  // W<->E and N<->S
  } else if (t == "construction" || t == "bumper") {
    node.kind = TrackTileKind::STUB;
    a = 6;  // single open end (W)
  } else {
    a = 6; b = 2;
  }

  node.portA = rotatePort_(a, node.rotation);
  node.portB = rotatePort_(b, node.rotation);
  node.portC = rotatePort_(c, node.rotation);
  node.portD = rotatePort_(d, node.rotation);
}

void AutonomousDispatcher::begin() {
  // Default Schedule: Window 0 enabled 08:00-09:00 daily, Window 1 optional 16:00-17:00
  cfg_.scheduleEnabled = false;
  cfg_.preChargeMinutes = 45;
  cfg_.minSpacingBlocks = 1;
  cfg_.autoSwitches = true;
  cfg_.autoChargeEnabled = true;
  cfg_.lowBatteryPct = 20;
  cfg_.chargeResumePct = 95;
  cfg_.cruiseSpeed = 55;
  for (int i = 0; i < HUB_MAX_SCHEDULES; i++) {
    cfg_.windows[i] = ScheduleWindow{};
  }
  cfg_.windows[0].enabled = true;
  cfg_.windows[0].startMin = 8 * 60;
  cfg_.windows[0].endMin = 9 * 60;
  cfg_.windows[0].daysMask = 0x7F;
  cfg_.windows[1].enabled = false;
  cfg_.windows[1].startMin = 16 * 60;
  cfg_.windows[1].endMin = 17 * 60;
  cfg_.windows[1].daysMask = 0x7F;

  loadScheduleFromNvs();
}

void AutonomousDispatcher::loadScheduleFromNvs() {
  Preferences p;
  if (!p.begin("hub_sched", true)) return;
  cfg_.scheduleEnabled = p.getBool("en", cfg_.scheduleEnabled);
  cfg_.preChargeMinutes = p.getUShort("pre", cfg_.preChargeMinutes);
  cfg_.minSpacingBlocks = p.getUChar("spc", cfg_.minSpacingBlocks);
  cfg_.autoSwitches = p.getBool("sw", cfg_.autoSwitches);
  cfg_.autoChargeEnabled = p.getBool("chg", cfg_.autoChargeEnabled);
  cfg_.lowBatteryPct = p.getUChar("low", cfg_.lowBatteryPct);
  cfg_.chargeResumePct = p.getUChar("res", cfg_.chargeResumePct);
  cfg_.cruiseSpeed = p.getUChar("spd", cfg_.cruiseSpeed);
  for (int i = 0; i < HUB_MAX_SCHEDULES; i++) {
    String prefix = "w" + String(i);
    if (p.isKey((prefix + "s").c_str())) {
      cfg_.windows[i].enabled = p.getBool((prefix + "e").c_str(), false);
      cfg_.windows[i].startMin = p.getUShort((prefix + "s").c_str(), 480);
      cfg_.windows[i].endMin = p.getUShort((prefix + "n").c_str(), 540);
      cfg_.windows[i].daysMask = p.getUChar((prefix + "d").c_str(), 0x7F);
    }
  }
  p.end();
}

void AutonomousDispatcher::saveScheduleToNvs() const {
  Preferences p;
  if (!p.begin("hub_sched", false)) return;
  p.putBool("en", cfg_.scheduleEnabled);
  p.putUShort("pre", cfg_.preChargeMinutes);
  p.putUChar("spc", cfg_.minSpacingBlocks);
  p.putBool("sw", cfg_.autoSwitches);
  p.putBool("chg", cfg_.autoChargeEnabled);
  p.putUChar("low", cfg_.lowBatteryPct);
  p.putUChar("res", cfg_.chargeResumePct);
  p.putUChar("spd", cfg_.cruiseSpeed);
  for (int i = 0; i < HUB_MAX_SCHEDULES; i++) {
    String prefix = "w" + String(i);
    p.putBool((prefix + "e").c_str(), cfg_.windows[i].enabled);
    p.putUShort((prefix + "s").c_str(), cfg_.windows[i].startMin);
    p.putUShort((prefix + "n").c_str(), cfg_.windows[i].endMin);
    p.putUChar((prefix + "d").c_str(), cfg_.windows[i].daysMask);
  }
  p.end();
}

void AutonomousDispatcher::loadScheduleFromJson(JsonObjectConst schedObj, bool persist) {
  if (schedObj.isNull()) return;
  if (schedObj["enabled"].is<bool>()) cfg_.scheduleEnabled = schedObj["enabled"].as<bool>();
  if (schedObj["preChargeMinutes"].is<int>()) {
    int v = schedObj["preChargeMinutes"].as<int>();
    cfg_.preChargeMinutes = (uint16_t)max(0, min(180, v));
  }
  if (schedObj["minSpacingBlocks"].is<int>()) {
    int v = schedObj["minSpacingBlocks"].as<int>();
    cfg_.minSpacingBlocks = (uint8_t)max(1, min(4, v));
  }
  if (schedObj["autoSwitches"].is<bool>()) cfg_.autoSwitches = schedObj["autoSwitches"].as<bool>();
  if (schedObj["autoChargeEnabled"].is<bool>()) {
    cfg_.autoChargeEnabled = schedObj["autoChargeEnabled"].as<bool>();
  }
  if (schedObj["lowBatteryPct"].is<int>()) {
    cfg_.lowBatteryPct = (uint8_t)max(5, min(50, schedObj["lowBatteryPct"].as<int>()));
  }
  if (schedObj["chargeResumePct"].is<int>()) {
    cfg_.chargeResumePct = (uint8_t)max(60, min(100, schedObj["chargeResumePct"].as<int>()));
  }
  if (schedObj["cruiseSpeed"].is<int>()) {
    cfg_.cruiseSpeed = (uint8_t)max(25, min(95, schedObj["cruiseSpeed"].as<int>()));
  }

  JsonArrayConst wins = schedObj["windows"].as<JsonArrayConst>();
  if (!wins.isNull()) {
    int i = 0;
    for (JsonObjectConst w : wins) {
      if (i >= HUB_MAX_SCHEDULES) break;
      cfg_.windows[i].enabled = w["enabled"] | false;
      cfg_.windows[i].startMin = parseHHMM_(w["start"] | "08:00", 480);
      cfg_.windows[i].endMin = parseHHMM_(w["end"] | "09:00", 540);
      JsonArrayConst days = w["days"].as<JsonArrayConst>();
      if (!days.isNull()) {
        uint8_t mask = 0;
        for (int d : days) {
          if (d >= 0 && d <= 6) mask |= (uint8_t)(1 << d);
        }
        cfg_.windows[i].daysMask = mask;
      } else if (w["daysMask"].is<int>()) {
        cfg_.windows[i].daysMask = (uint8_t)(w["daysMask"].as<int>() & 0x7F);
      } else {
        cfg_.windows[i].daysMask = 0x7F;
      }
      i++;
    }
    for (; i < HUB_MAX_SCHEDULES; i++) {
      cfg_.windows[i].enabled = false;
    }
  }

  if (persist) saveScheduleToNvs();
}

void AutonomousDispatcher::writeScheduleJson(JsonObject out) const {
  out["enabled"] = cfg_.scheduleEnabled;
  out["preChargeMinutes"] = cfg_.preChargeMinutes;
  out["minSpacingBlocks"] = cfg_.minSpacingBlocks;
  out["autoSwitches"] = cfg_.autoSwitches;
  out["autoChargeEnabled"] = cfg_.autoChargeEnabled;
  out["lowBatteryPct"] = cfg_.lowBatteryPct;
  out["chargeResumePct"] = cfg_.chargeResumePct;
  out["cruiseSpeed"] = cfg_.cruiseSpeed;
  JsonArray wins = out["windows"].to<JsonArray>();
  for (int i = 0; i < 2; i++) {
    JsonObject w = wins.add<JsonObject>();
    w["enabled"] = cfg_.windows[i].enabled;
    char sBuf[8], eBuf[8];
    formatHHMM_(cfg_.windows[i].startMin, sBuf, sizeof(sBuf));
    formatHHMM_(cfg_.windows[i].endMin, eBuf, sizeof(eBuf));
    w["start"] = sBuf;
    w["end"] = eBuf;
    JsonArray days = w["days"].to<JsonArray>();
    for (int d = 0; d <= 6; d++) {
      if (cfg_.windows[i].daysMask & (1 << d)) days.add(d);
    }
  }
}

void AutonomousDispatcher::loadSettingsFromJson(JsonObjectConst s) {
  if (s.isNull()) return;
  if (s["autoChargeEnabled"].is<bool>()) cfg_.autoChargeEnabled = s["autoChargeEnabled"].as<bool>();
  if (s["lowBatteryPct"].is<int>()) {
    cfg_.lowBatteryPct = (uint8_t)max(5, min(50, s["lowBatteryPct"].as<int>()));
  }
  if (s["chargeResumePct"].is<int>()) {
    cfg_.chargeResumePct = (uint8_t)max(60, min(100, s["chargeResumePct"].as<int>()));
  }
  if (s["autoCruiseSpeed"].is<int>()) {
    cfg_.cruiseSpeed = (uint8_t)max(25, min(95, s["autoCruiseSpeed"].as<int>()));
  }
  JsonObjectConst sched = s["schedule"].as<JsonObjectConst>();
  if (!sched.isNull()) {
    loadScheduleFromJson(sched, true);
  } else {
    saveScheduleToNvs();
  }
}

void AutonomousDispatcher::loadTrackFromJson(JsonObjectConst trackObj) {
  tileCount_ = 0;
  if (trackObj.isNull()) return;
  JsonArrayConst arr = trackObj["tiles"].as<JsonArrayConst>();
  if (arr.isNull()) return;

  for (JsonObjectConst obj : arr) {
    if (tileCount_ >= HUB_MAX_TILES) break;
    TrackNode& node = tiles_[tileCount_];
    node = TrackNode{};
    strlcpy(node.id, obj["id"] | "", sizeof(node.id));
    node.x = (int8_t)(obj["x"] | 0);
    node.y = (int8_t)(obj["y"] | 0);
    node.rotation = (int16_t)(obj["rotation"] | 0);
    const char* typeStr = obj["type"] | "straight";
    initNodePorts_(node, typeStr);
    normalizeUid_(obj["rfidUid"] | "", node.rfidUid, sizeof(node.rfidUid));
    const char* hostSrc = obj["esphomeUrl"] | "";
    if (!hostSrc[0]) hostSrc = obj["haEntityId"] | "";
    normalizeHost_(hostSrc, node.deviceHost, sizeof(node.deviceHost));
    JsonObjectConst st = obj["state"].as<JsonObjectConst>();
    if (!st.isNull()) {
      const char* br = st["branch"] | "straight";
      node.branchDiverge = (strcmp(br, "diverge") == 0);
      node.crossingActive = st["active"] | false;
      node.bridgeOpen = st["open"] | false;
    }
    tileCount_++;
  }
}

bool AutonomousDispatcher::hasValidTime() const {
  time_t now = time(nullptr);
  return now > 1700000000;
}

String AutonomousDispatcher::formatTimeHHMM() const {
  if (!hasValidTime()) return "--:--";
  time_t now = time(nullptr);
  struct tm ti;
  localtime_r(&now, &ti);
  char buf[8];
  snprintf(buf, sizeof(buf), "%02d:%02d", ti.tm_hour, ti.tm_min);
  return String(buf);
}

void AutonomousDispatcher::syncEpoch(uint64_t epochSec) {
  if (epochSec < 1700000000ULL) return;
  setenv("TZ", kHubTz, 1);
  tzset();
  struct timeval tv;
  tv.tv_sec = (time_t)epochSec;
  tv.tv_usec = 0;
  settimeofday(&tv, nullptr);
}

int AutonomousDispatcher::findTileByRfid(const String& uid) const {
  char norm[24];
  normalizeUid_(uid.c_str(), norm, sizeof(norm));
  if (!norm[0]) return -1;
  for (int i = 0; i < tileCount_; i++) {
    if (tiles_[i].rfidUid[0] && strcmp(tiles_[i].rfidUid, norm) == 0) return i;
  }
  return -1;
}

int AutonomousDispatcher::findTileById(const String& id) const {
  if (!id.length()) return -1;
  for (int i = 0; i < tileCount_; i++) {
    if (id == tiles_[i].id) return i;
  }
  return -1;
}

int AutonomousDispatcher::findTileByHost(const String& hostOrSlug) const {
  char norm[48];
  normalizeHost_(hostOrSlug.c_str(), norm, sizeof(norm));
  if (!norm[0]) return -1;
  for (int i = 0; i < tileCount_; i++) {
    if (tiles_[i].deviceHost[0] && strcmp(tiles_[i].deviceHost, norm) == 0) return i;
  }
  return -1;
}

int AutonomousDispatcher::findChargerTile() const {
  for (int i = 0; i < tileCount_; i++) {
    if (tiles_[i].kind == TrackTileKind::CHARGER) return i;
  }
  return -1;
}

bool AutonomousDispatcher::hasBridge() const {
  for (int i = 0; i < tileCount_; i++) {
    if (tiles_[i].kind == TrackTileKind::BRIDGE) return true;
  }
  return false;
}

int AutonomousDispatcher::resolveExitPort_(const TrackNode& node, int entryPort) const {
  if (node.kind == TrackTileKind::STUB) return -1;
  if (node.kind == TrackTileKind::SWITCH) {
    if (entryPort == node.portA) {
      return node.branchDiverge ? node.portC : node.portB;
    }
    return node.portA;  // trailing-point merges back to trunk
  }
  if (node.kind == TrackTileKind::CRISS_CROSS || node.kind == TrackTileKind::CROSSING_90 ||
      node.kind == TrackTileKind::OVERPASS) {
    if (entryPort == node.portA) return node.portB;
    if (entryPort == node.portB) return node.portA;
    if (entryPort == node.portC) return node.portD;
    if (entryPort == node.portD) return node.portC;
    return -1;
  }
  if (entryPort == node.portA) return node.portB;
  if (entryPort == node.portB) return node.portA;
  return node.portB >= 0 ? node.portB : node.portA;
}

int AutonomousDispatcher::findNeighbor_(int tileIdx, int outPort, int* outEntryPort) const {
  if (tileIdx < 0 || tileIdx >= tileCount_ || outPort < 0 || outPort > 7) return -1;
  const TrackNode& cur = tiles_[tileIdx];
  int nx = cur.x + kDx[outPort];
  int ny = cur.y + kDy[outPort];
  int needPort = oppositePort_((int8_t)outPort);
  for (int i = 0; i < tileCount_; i++) {
    if (i == tileIdx) continue;
    const TrackNode& cand = tiles_[i];
    if (cand.x != nx || cand.y != ny) continue;
    if (cand.portA == needPort || cand.portB == needPort || cand.portC == needPort ||
        cand.portD == needPort) {
      if (outEntryPort) *outEntryPort = needPort;
      return i;
    }
  }
  return -1;
}

bool AutonomousDispatcher::isTileOccupied_(const TrainControlView* trains, size_t trainCount,
                                           int tileIdx, size_t selfIdx) const {
  if (tileIdx < 0) return false;
  for (size_t i = 0; i < trainCount; i++) {
    if (i == selfIdx) continue;
    if (trains[i].currentTileIdx == tileIdx) return true;
  }
  return false;
}

int AutonomousDispatcher::bfsDistanceToTarget_(int startTileIdx, int startEntryPort,
                                               int targetTileIdx, bool avoidCharger,
                                               bool bridgeClosed,
                                               const TrainControlView* trains, size_t trainCount,
                                               size_t selfIdx) const {
  if (startTileIdx < 0 || targetTileIdx < 0) return 9999;
  if (startTileIdx == targetTileIdx) return 0;

  bool visited[HUB_MAX_TILES] = {false};
  struct QItem {
    int8_t idx;
    int8_t entry;
    uint8_t dist;
  };
  QItem q[HUB_MAX_TILES];
  int qHead = 0, qTail = 0;
  q[qTail++] = {(int8_t)startTileIdx, (int8_t)startEntryPort, 1};
  visited[startTileIdx] = true;

  while (qHead < qTail) {
    QItem cur = q[qHead++];
    const TrackNode& n = tiles_[cur.idx];
    if (n.kind == TrackTileKind::STUB) continue;
    if (n.kind == TrackTileKind::BRIDGE && (n.bridgeOpen || !bridgeClosed)) continue;
    if (avoidCharger && n.kind == TrackTileKind::CHARGER &&
        isTileOccupied_(trains, trainCount, cur.idx, selfIdx)) {
      continue;
    }

    int8_t exits[2] = {-1, -1};
    int exitCnt = 0;
    if (n.kind == TrackTileKind::SWITCH && cur.entry == n.portA) {
      exits[exitCnt++] = n.portB;
      exits[exitCnt++] = n.portC;
    } else {
      exits[exitCnt++] = (int8_t)resolveExitPort_(n, cur.entry);
    }

    for (int e = 0; e < exitCnt; e++) {
      if (exits[e] < 0) continue;
      int nextEntry = -1;
      int ni = findNeighbor_(cur.idx, exits[e], &nextEntry);
      if (ni < 0 || ni >= tileCount_) continue;
      if (ni == targetTileIdx) return cur.dist + 1;
      if (!visited[ni] && qTail < HUB_MAX_TILES) {
        visited[ni] = true;
        q[qTail++] = {(int8_t)ni, (int8_t)nextEntry, (uint8_t)(cur.dist + 1)};
      }
    }
  }
  return 9999;
}

bool AutonomousDispatcher::isBranchBlocked_(int firstTileIdx, int firstEntryPort,
                                            bool bridgeClosed, const TrainControlView* trains,
                                            size_t trainCount, size_t selfIdx, int maxDepth,
                                            bool* outHasStub) const {
  if (outHasStub) *outHasStub = false;
  if (firstTileIdx < 0) return true;
  int curIdx = firstTileIdx;
  int entry = firstEntryPort;
  for (int d = 0; d < maxDepth; d++) {
    const TrackNode& n = tiles_[curIdx];
    if (n.kind == TrackTileKind::BRIDGE && (n.bridgeOpen || !bridgeClosed)) return true;
    if (n.kind == TrackTileKind::CROSSING && n.crossingActive) return true;
    if (n.kind == TrackTileKind::STUB) {
      if (outHasStub) *outHasStub = true;
      return true;
    }
    if (isTileOccupied_(trains, trainCount, curIdx, selfIdx)) return true;
    if (n.kind == TrackTileKind::SWITCH) return false;
    int exitP = resolveExitPort_(n, entry);
    if (exitP < 0) return true;
    int nextEntry = -1;
    int ni = findNeighbor_(curIdx, exitP, &nextEntry);
    if (ni < 0) return true;
    curIdx = ni;
    entry = nextEntry;
  }
  return false;
}

const char* AutonomousDispatcher::phaseName() const {
  switch (phase_) {
    case HubAutoPhase::SCHEDULE_IDLE:
      return "idle";
    case HubAutoPhase::PRE_CHARGE:
      return "pre_charge";
    case HubAutoPhase::ACTIVE_RUN:
      return "active";
    default:
      return "manual";
  }
}

HubAutoPhase AutonomousDispatcher::evaluatePhase_(String& outNextWindowLabel) const {
  outNextWindowLabel = "";
  if (!cfg_.scheduleEnabled || !hasValidTime()) return HubAutoPhase::MANUAL;

  time_t now = time(nullptr);
  struct tm ti;
  localtime_r(&now, &ti);
  const int curWday = ti.tm_wday;  // 0=Sun..6=Sat
  const int curMin = ti.tm_hour * 60 + ti.tm_min;

  bool anyWindow = false;
  int bestWaitMin = 100000;
  char bestStartBuf[8] = "--:--";
  char activeRangeBuf[16] = "";

  for (int i = 0; i < HUB_MAX_SCHEDULES; i++) {
    const ScheduleWindow& w = cfg_.windows[i];
    if (!w.enabled || w.daysMask == 0) continue;
    anyWindow = true;

    // 1. Check active window (supports same-day and midnight-spanning windows)
    bool inActive = false;
    if (w.startMin < w.endMin) {
      inActive = ((w.daysMask & (1 << curWday)) != 0) && (curMin >= w.startMin && curMin < w.endMin);
    } else if (w.startMin > w.endMin) {
      bool todayStart = ((w.daysMask & (1 << curWday)) != 0) && (curMin >= w.startMin);
      int yday = (curWday + 6) % 7;
      bool ydayCarry = ((w.daysMask & (1 << yday)) != 0) && (curMin < w.endMin);
      inActive = todayStart || ydayCarry;
    }
    if (inActive) {
      char sBuf[8], eBuf[8];
      formatHHMM_(w.startMin, sBuf, sizeof(sBuf));
      formatHHMM_(w.endMin, eBuf, sizeof(eBuf));
      snprintf(activeRangeBuf, sizeof(activeRangeBuf), "%s-%s", sBuf, eBuf);
      outNextWindowLabel = activeRangeBuf;
      return HubAutoPhase::ACTIVE_RUN;
    }

    // 2. Minutes until next occurrence of this window's start
    for (int dOff = 0; dOff <= 7; dOff++) {
      int wd = (curWday + dOff) % 7;
      if ((w.daysMask & (1 << wd)) == 0) continue;
      int waitMin = dOff * 1440 + (int)w.startMin - curMin;
      if (waitMin <= 0) continue;
      if (waitMin < bestWaitMin) {
        bestWaitMin = waitMin;
        formatHHMM_(w.startMin, bestStartBuf, sizeof(bestStartBuf));
      }
      break;
    }
  }

  if (!anyWindow) return HubAutoPhase::MANUAL;
  outNextWindowLabel = bestStartBuf;
  if (cfg_.preChargeMinutes > 0 && bestWaitMin <= (int)cfg_.preChargeMinutes) {
    return HubAutoPhase::PRE_CHARGE;
  }
  return HubAutoPhase::SCHEDULE_IDLE;
}

void AutonomousDispatcher::resetForManual() {
  phase_ = HubAutoPhase::MANUAL;
  statusSummary_ = "Manuell";
  chargerClearActive_ = false;
}

void AutonomousDispatcher::updateSwitchAhead_(TrainControlView* trains, size_t trainCount,
                                              size_t trainIdx, int dir, bool wantsCharger,
                                              bool bridgeClosed, DispatcherActions& actions) {
  if (!cfg_.autoSwitches) return;
  TrainControlView& t = trains[trainIdx];
  if (t.currentTileIdx < 0 || t.entryPort < 0) return;

  const uint32_t now = millis();
  int chargerIdx = findChargerTile();
  int curIdx = t.currentTileIdx;
  int entry = t.entryPort;

  for (int step = 0; step < 3; step++) {
    const TrackNode& cur = tiles_[curIdx];
    int outPort = (dir >= 0) ? resolveExitPort_(cur, entry) : entry;
    if (outPort < 0) break;
    int nextEntry = -1;
    int nextIdx = findNeighbor_(curIdx, outPort, &nextEntry);
    if (nextIdx < 0) break;
    TrackNode& next = tiles_[nextIdx];

    if (next.kind == TrackTileKind::SWITCH && nextEntry == next.portA) {
      int sEntry = -1, dEntry = -1;
      int sIdx = findNeighbor_(nextIdx, next.portB, &sEntry);
      int dIdx = findNeighbor_(nextIdx, next.portC, &dEntry);
      bool wantDiverge = next.branchDiverge;

      if (wantsCharger && chargerIdx >= 0) {
        int ds = bfsDistanceToTarget_(sIdx, sEntry, chargerIdx, false, bridgeClosed, trains, trainCount, trainIdx);
        int dd = bfsDistanceToTarget_(dIdx, dEntry, chargerIdx, false, bridgeClosed, trains, trainCount, trainIdx);
        if (dd < ds) wantDiverge = true;
        else if (ds < dd) wantDiverge = false;
      } else {
        bool sStub = false, dStub = false;
        bool sBlocked = isBranchBlocked_(sIdx, sEntry, bridgeClosed, trains, trainCount, trainIdx, 4, &sStub);
        bool dBlocked = isBranchBlocked_(dIdx, dEntry, bridgeClosed, trains, trainCount, trainIdx, 4, &dStub);
        if (next.branchDiverge && dBlocked && !sBlocked) wantDiverge = false;
        else if (!next.branchDiverge && sBlocked && !dBlocked) wantDiverge = true;
        // Prefer mainline straight if both are free and not charging
        else if (!sBlocked && !dBlocked && chargerIdx >= 0 && !wantsCharger) {
          if (sIdx == chargerIdx && dIdx != chargerIdx) wantDiverge = true;
          else if (dIdx == chargerIdx && sIdx != chargerIdx) wantDiverge = false;
        }
      }

      if (wantDiverge != next.branchDiverge && (now - next.lastCmdMs >= 1200)) {
        next.branchDiverge = wantDiverge;
        next.lastCmdMs = now;
        actions.cmdSwitchBranch(nextIdx, wantDiverge);
      }
      break;
    }

    if (next.kind == TrackTileKind::CROSSING && next.crossingActive &&
        (now - next.lastCmdMs >= 1500)) {
      next.lastCmdMs = now;
      actions.cmdCrossingActive(nextIdx, false);
    }

    curIdx = nextIdx;
    entry = nextEntry;
  }
}

void AutonomousDispatcher::onTrainRfid(TrainControlView* trains, size_t trainCount, size_t trainIdx,
                                       int tileIdx, bool autoModeOverride, bool railwayPower,
                                       bool bridgeClosed, bool emergencyActive, bool railFault,
                                       DispatcherActions& actions) {
  if (trainIdx >= trainCount || tileIdx < 0 || tileIdx >= tileCount_) return;
  TrainControlView& t = trains[trainIdx];
  int prevTile = t.currentTileIdx;
  t.currentTileIdx = tileIdx;
  t.lastRfidMs = millis();

  // Infer entryPort from previous tile if adjacent
  if (prevTile >= 0 && prevTile != tileIdx) {
    const TrackNode& p = tiles_[prevTile];
    const TrackNode& c = tiles_[tileIdx];
    int dx = c.x - p.x;
    int dy = c.y - p.y;
    for (int dir = 0; dir < 8; dir++) {
      if (kDx[dir] == dx && kDy[dir] == dy) {
        t.entryPort = oppositePort_((int8_t)dir);
        break;
      }
    }
  }
  if (t.entryPort < 0) {
    t.entryPort = tiles_[tileIdx].portA;
  }

  // Immediate reaction on RFID scan if autonomous mode is running
  if (!railwayPower || emergencyActive || railFault) return;
  if (phase_ == HubAutoPhase::ACTIVE_RUN || phase_ == HubAutoPhase::PRE_CHARGE || autoModeOverride) {
    bool wantsCharger = (chargerSlotTrainId_.length() > 0 && chargerSlotTrainId_ == t.id);
    int dir = (t.direction == "reverse") ? -1 : 1;
    updateSwitchAhead_(trains, trainCount, trainIdx, dir, wantsCharger, bridgeClosed, actions);
    tick(trains, trainCount, autoModeOverride, railwayPower, bridgeClosed, emergencyActive,
         railFault, actions);
  }
}

void AutonomousDispatcher::tick(TrainControlView* trains, size_t trainCount, bool autoModeOverride,
                                bool railwayPower, bool bridgeClosed, bool emergencyActive,
                                bool railFault, DispatcherActions& actions) {
  const uint32_t now = millis();
  if (now - lastPhaseEvalMs_ >= 1000) {
    lastPhaseEvalMs_ = now;
    String label;
    HubAutoPhase schedPhase = evaluatePhase_(label);
    if (cfg_.scheduleEnabled && hasValidTime() && schedPhase != HubAutoPhase::MANUAL) {
      if (schedPhase == HubAutoPhase::SCHEDULE_IDLE && autoModeOverride) {
        phase_ = HubAutoPhase::ACTIVE_RUN;
        statusSummary_ = "Automatik aktiv (manuell)";
      } else {
        phase_ = schedPhase;
        if (phase_ == HubAutoPhase::ACTIVE_RUN) {
          statusSummary_ = "Autark " + label;
        } else if (phase_ == HubAutoPhase::PRE_CHARGE) {
          statusSummary_ = "Vorladen -> Start " + label;
        } else {
          statusSummary_ = "Pause · Start " + label;
        }
      }
    } else if (autoModeOverride) {
      phase_ = HubAutoPhase::ACTIVE_RUN;
      statusSummary_ = "Automatik aktiv";
    } else {
      phase_ = HubAutoPhase::MANUAL;
      statusSummary_ = cfg_.scheduleEnabled && !hasValidTime() ? "Warte auf Uhrzeit..." : "Manuell";
    }
  }

  // Handle short move to clear the charger pad after finishing pre-charge
  if (chargerClearActive_) {
    if (now >= chargerClearUntilMs_ || chargerClearTrainIdx_ >= trainCount) {
      if (chargerClearTrainIdx_ < trainCount) {
        actions.cmdTrainSpeed(chargerClearTrainIdx_, 0);
        actions.cmdTrainDirection(chargerClearTrainIdx_, "stop");
        trains[chargerClearTrainIdx_].holdReason = "schedule";
        actions.emitTelemetry(chargerClearTrainIdx_);
      }
      chargerClearActive_ = false;
    }
  }

  // Hard Safety Gate: Power off, E-Stop, or INA219 Short-Circuit Fault
  if (!railwayPower || emergencyActive || railFault) {
    for (size_t i = 0; i < trainCount; i++) {
      if (trains[i].speed > 0) {
        actions.cmdTrainSpeed(i, 0);
        actions.cmdTrainDirection(i, "stop");
      }
      trains[i].holdReason = railFault ? "fault" : (emergencyActive ? "estop" : "power_off");
    }
    return;
  }

  if (phase_ == HubAutoPhase::MANUAL) {
    return;
  }

  // =========================================================================
  // PHASE: SCHEDULE_IDLE -> cleanly stop moving trains & keep charger safe
  // =========================================================================
  if (phase_ == HubAutoPhase::SCHEDULE_IDLE) {
    for (size_t i = 0; i < trainCount; i++) {
      TrainControlView& t = trains[i];
      if (!t.online) continue;
      if (t.speed > 0 && !(chargerClearActive_ && i == chargerClearTrainIdx_)) {
        actions.cmdTrainSpeed(i, 0);
        actions.cmdTrainDirection(i, "stop");
      }
      if (t.isCharging && t.batteryPct < cfg_.chargeResumePct) {
        t.holdReason = "charging";
        chargerSlotTrainId_ = t.id;
      } else {
        t.holdReason = "schedule";
        if (chargerSlotTrainId_ == t.id) chargerSlotTrainId_ = "";
      }
    }
    return;
  }

  // =========================================================================
  // Exclusive 1-Train Charger Slot Management (PRE_CHARGE & ACTIVE_RUN)
  // =========================================================================
  int chargerHolderIdx = -1;
  if (chargerSlotTrainId_.length() > 0) {
    for (size_t i = 0; i < trainCount; i++) {
      if (trains[i].id == chargerSlotTrainId_) {
        chargerHolderIdx = (int)i;
        break;
      }
    }
    if (chargerHolderIdx < 0 || !trains[chargerHolderIdx].online ||
        !trains[chargerHolderIdx].enabled) {
      chargerSlotTrainId_ = "";
      chargerHolderIdx = -1;
    } else if (trains[chargerHolderIdx].batteryPct >= cfg_.chargeResumePct) {
      // Finished charging!
      TrainControlView& doneT = trains[chargerHolderIdx];
      if (doneT.returnToCharge) actions.cmdTrainReturnToCharge((size_t)chargerHolderIdx, false);
      chargerSlotTrainId_ = "";
      if (phase_ == HubAutoPhase::PRE_CHARGE && doneT.isCharging && trainCount > 1) {
        // Move full train slightly off the charger pad so the next train can dock
        chargerClearActive_ = true;
        chargerClearTrainIdx_ = (size_t)chargerHolderIdx;
        chargerClearUntilMs_ = now + 4000;
        actions.cmdTrainDirection((size_t)chargerHolderIdx, "forward");
        actions.cmdTrainSpeed((size_t)chargerHolderIdx, cfg_.cruiseSpeed);
      }
      chargerHolderIdx = -1;
    }
  }

  if (chargerHolderIdx < 0 && cfg_.autoChargeEnabled && !chargerClearActive_) {
    int bestIdx = -1;
    int bestPct = 101;
    for (size_t i = 0; i < trainCount; i++) {
      const TrainControlView& t = trains[i];
      if (!t.online || !t.enabled) continue;
      bool needs = (phase_ == HubAutoPhase::PRE_CHARGE)
                       ? (t.batteryPct < cfg_.chargeResumePct)
                       : (t.batteryPct <= cfg_.lowBatteryPct);
      if (needs && t.batteryPct < bestPct) {
        bestPct = t.batteryPct;
        bestIdx = (int)i;
      }
    }
    if (bestIdx >= 0) {
      chargerSlotTrainId_ = trains[bestIdx].id;
      chargerHolderIdx = bestIdx;
    }
  }

  // =========================================================================
  // PHASE: PRE_CHARGE -> rotate low trains onto charger, keep others parked
  // =========================================================================
  if (phase_ == HubAutoPhase::PRE_CHARGE) {
    for (size_t i = 0; i < trainCount; i++) {
      TrainControlView& t = trains[i];
      if (!t.online || !t.enabled) continue;
      if (chargerClearActive_ && i == chargerClearTrainIdx_) continue;

      if ((int)i == chargerHolderIdx) {
        statusSummary_ = "Vorladen: " + t.name + " (" + String(t.batteryPct) + "%)";
        if (t.isCharging) {
          if (t.speed > 0) {
            actions.cmdTrainSpeed(i, 0);
            actions.cmdTrainDirection(i, "stop");
          }
          t.holdReason = "charging";
        } else {
          if (!t.returnToCharge) actions.cmdTrainReturnToCharge(i, true);
          updateSwitchAhead_(trains, trainCount, i, 1, true, bridgeClosed, actions);
          if (t.speed == 0 && (now - t.lastCmdMs >= 1500)) {
            actions.cmdTrainDirection(i, "forward");
            actions.cmdTrainSpeed(i, cfg_.cruiseSpeed);
          }
          t.holdReason = "to_charge";
        }
      } else {
        if (t.speed > 0) {
          actions.cmdTrainSpeed(i, 0);
          actions.cmdTrainDirection(i, "stop");
        }
        t.holdReason = "schedule";
      }
    }
    return;
  }

  // =========================================================================
  // PHASE: ACTIVE_RUN -> Spacing, Block Reservation, Switches & Auto-Charge
  // =========================================================================
  const bool mapHasBridge = hasBridge();
  for (size_t i = 0; i < trainCount; i++) {
    TrainControlView& t = trains[i];
    if (!t.online || !t.enabled) continue;

    bool wantsCharger = ((int)i == chargerHolderIdx);
    if (wantsCharger && t.isCharging) {
      if (t.speed > 0) {
        actions.cmdTrainSpeed(i, 0);
        actions.cmdTrainDirection(i, "stop");
      }
      t.holdReason = "charging";
      continue;
    }

    if (wantsCharger && !t.returnToCharge) {
      actions.cmdTrainReturnToCharge(i, true);
    }

    int dir = (t.direction == "reverse") ? -1 : 1;

    // Lookahead spacing / bridge / crossing / stub protection
    String newHold = "";
    if (t.currentTileIdx >= 0 && t.entryPort >= 0) {
      int curIdx = t.currentTileIdx;
      int entry = t.entryPort;
      int lookahead = (int)cfg_.minSpacingBlocks + 1;
      for (int step = 0; step < lookahead; step++) {
        const TrackNode& cur = tiles_[curIdx];
        int outPort = (dir >= 0) ? resolveExitPort_(cur, entry) : entry;
        if (outPort < 0) {
          newHold = "stub";
          break;
        }
        int nextEntry = -1;
        int nextIdx = findNeighbor_(curIdx, outPort, &nextEntry);
        if (nextIdx < 0) {
          newHold = "stub";
          break;
        }
        const TrackNode& next = tiles_[nextIdx];
        if (next.kind == TrackTileKind::BRIDGE && (next.bridgeOpen || !bridgeClosed)) {
          newHold = "bridge";
          break;
        }
        if (next.kind == TrackTileKind::CROSSING && next.crossingActive && step == 0) {
          newHold = "crossing";
          break;
        }
        if (isTileOccupied_(trains, trainCount, nextIdx, i)) {
          newHold = "block";
          break;
        }
        curIdx = nextIdx;
        entry = nextEntry;
      }
    } else if (mapHasBridge && !bridgeClosed) {
      newHold = "bridge";
    }

    if (newHold.length() > 0) {
      if (t.speed > 0) {
        actions.cmdTrainSpeed(i, 0);
        actions.cmdTrainDirection(i, "stop");
      }
      if (t.holdReason != newHold) {
        t.holdReason = newHold;
        actions.emitTelemetry(i);
      }
      continue;
    }

    // Path is clear: update facing switches & crossings ahead
    updateSwitchAhead_(trains, trainCount, i, dir, wantsCharger, bridgeClosed, actions);

    // Clear previous hold & launch with stagger so trains distribute evenly
    if (t.holdReason.length() > 0 && t.holdReason != "to_charge") {
      t.holdReason = "";
      actions.emitTelemetry(i);
    }

    if (t.speed == 0 && (now - lastLaunchMs_ >= 2500 || trainCount == 1) &&
        (now - t.lastCmdMs >= 1200)) {
      lastLaunchMs_ = now;
      actions.cmdTrainDirection(i, dir < 0 ? "reverse" : "forward");
      actions.cmdTrainSpeed(i, cfg_.cruiseSpeed);
      t.holdReason = wantsCharger ? "to_charge" : "";
      actions.emitTelemetry(i);
    }
  }
}
