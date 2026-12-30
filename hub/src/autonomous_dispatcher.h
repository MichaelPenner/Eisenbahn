#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>

#include "pin_config.h"

enum class TrackTileKind : uint8_t {
  OTHER = 0,
  STRAIGHT = 1,
  CURVE = 2,
  SWITCH = 3,
  CHARGER = 4,
  CROSSING = 5,
  BRIDGE = 6,
  OVERPASS = 7,
  STUB = 8,
  CRISS_CROSS = 9,
  CROSSING_90 = 10,
};

enum class HubAutoPhase : uint8_t {
  MANUAL = 0,
  SCHEDULE_IDLE = 1,
  PRE_CHARGE = 2,
  ACTIVE_RUN = 3,
};

struct TrackNode {
  char id[20];
  int8_t x = 0;
  int8_t y = 0;
  int16_t rotation = 0;
  TrackTileKind kind = TrackTileKind::OTHER;
  char rfidUid[24];
  char deviceHost[48];
  char resolvedIp[20];
  // 8-direction octilinear ports: 0=N, 1=NE, 2=E, 3=SE, 4=S, 5=SW, 6=W, 7=NW (-1 unused)
  int8_t portA = -1;       // common/entry port (for switch: trunk port; for overpass: upper A)
  int8_t portB = -1;       // straight/exit port (for switch: straight branch; for overpass: upper B)
  int8_t portC = -1;       // switch diverge port OR 2nd axis port A (criss_cross/crossing_90/overpass)
  int8_t portD = -1;       // 2nd axis port B (criss_cross/crossing_90/overpass)
  bool branchDiverge = false;
  bool crossingActive = false;  // true = barrier closed / track blocked
  bool bridgeOpen = false;
  uint32_t lastCmdMs = 0;
};

struct ScheduleWindow {
  bool enabled = false;
  uint16_t startMin = 480;   // 08:00
  uint16_t endMin = 540;     // 09:00
  uint8_t daysMask = 0x7F;   // bit 0 = Sun, 1 = Mon .. 6 = Sat
};

struct HubScheduleConfig {
  bool scheduleEnabled = false;
  uint16_t preChargeMinutes = 45;
  uint8_t minSpacingBlocks = 1;
  bool autoSwitches = true;
  bool autoChargeEnabled = true;
  uint8_t lowBatteryPct = 20;
  uint8_t chargeResumePct = 95;
  uint8_t cruiseSpeed = 55;
  ScheduleWindow windows[HUB_MAX_SCHEDULES];
};

struct TrainControlView {
  String id;
  String name;
  bool online = false;
  bool enabled = true;
  int speed = 0;
  String direction = "stop";
  int batteryPct = 70;
  bool isCharging = false;
  bool returnToCharge = false;
  int currentTileIdx = -1;
  int entryPort = -1;
  String holdReason;
  uint32_t lastRfidMs = 0;
  uint32_t lastCmdMs = 0;
};

class DispatcherActions {
 public:
  virtual ~DispatcherActions() = default;
  virtual void cmdTrainSpeed(size_t trainIdx, int speed) = 0;
  virtual void cmdTrainDirection(size_t trainIdx, const char* dir) = 0;
  virtual void cmdTrainReturnToCharge(size_t trainIdx, bool on) = 0;
  virtual void cmdSwitchBranch(int tileIdx, bool diverge) = 0;
  virtual void cmdCrossingActive(int tileIdx, bool active) = 0;
  virtual void emitTelemetry(size_t trainIdx) = 0;
};

class AutonomousDispatcher {
 public:
  void begin();
  void loadTrackFromJson(JsonObjectConst trackObj);
  void loadSettingsFromJson(JsonObjectConst settingsObj);
  void loadScheduleFromJson(JsonObjectConst schedObj, bool persist = true);
  void writeScheduleJson(JsonObject out) const;
  void saveScheduleToNvs() const;
  void loadScheduleFromNvs();

  // Clock helpers (CET/CEST with offline epoch sync support)
  bool hasValidTime() const;
  String formatTimeHHMM() const;
  void syncEpoch(uint64_t epochSec);

  // Lookup helpers
  int tileCount() const { return tileCount_; }
  const TrackNode& tileAt(int idx) const { return tiles_[idx]; }
  TrackNode* mutableTileAt(int idx) { return (idx >= 0 && idx < tileCount_) ? &tiles_[idx] : nullptr; }
  int findTileByRfid(const String& uid) const;
  int findTileById(const String& id) const;
  int findTileByHost(const String& hostOrSlug) const;
  int findChargerTile() const;
  bool hasBridge() const;

  // Config / state getters
  HubScheduleConfig& config() { return cfg_; }
  const HubScheduleConfig& config() const { return cfg_; }
  HubAutoPhase phase() const { return phase_; }
  const char* phaseName() const;
  const String& statusSummary() const { return statusSummary_; }
  const String& chargerSlotTrainId() const { return chargerSlotTrainId_; }

  // Event & control loop
  void onTrainRfid(TrainControlView* trains, size_t trainCount, size_t trainIdx, int tileIdx,
                   bool autoModeOverride, bool railwayPower, bool bridgeClosed,
                   bool emergencyActive, bool railFault, DispatcherActions& actions);

  void tick(TrainControlView* trains, size_t trainCount, bool autoModeOverride, bool railwayPower,
            bool bridgeClosed, bool emergencyActive, bool railFault, DispatcherActions& actions);

  void resetForManual();

 private:
  static int8_t rotatePort_(int8_t port, int16_t rotationDeg);
  static int8_t oppositePort_(int8_t port);
  static void normalizeHost_(const char* raw, char* out, size_t outLen);
  static void normalizeUid_(const char* raw, char* out, size_t outLen);
  static uint16_t parseHHMM_(const char* str, uint16_t fallback);
  static void formatHHMM_(uint16_t mins, char* out, size_t outLen);
  static void initNodePorts_(TrackNode& node, const char* type);

  int resolveExitPort_(const TrackNode& node, int entryPort) const;
  int findNeighbor_(int tileIdx, int outPort, int* outEntryPort = nullptr) const;
  bool isTileOccupied_(const TrainControlView* trains, size_t trainCount, int tileIdx,
                       size_t selfIdx) const;
  int bfsDistanceToTarget_(int startTileIdx, int startEntryPort, int targetTileIdx,
                           bool avoidCharger, bool bridgeClosed,
                           const TrainControlView* trains, size_t trainCount,
                           size_t selfIdx) const;
  bool isBranchBlocked_(int firstTileIdx, int firstEntryPort, bool bridgeClosed,
                        const TrainControlView* trains, size_t trainCount,
                        size_t selfIdx, int maxDepth, bool* outHasStub = nullptr) const;

  HubAutoPhase evaluatePhase_(String& outNextWindowLabel) const;
  void updateSwitchAhead_(TrainControlView* trains, size_t trainCount, size_t trainIdx,
                          int dir, bool wantsCharger, bool bridgeClosed,
                          DispatcherActions& actions);

  TrackNode tiles_[HUB_MAX_TILES];
  int tileCount_ = 0;

  HubScheduleConfig cfg_;
  HubAutoPhase phase_ = HubAutoPhase::MANUAL;
  String statusSummary_ = "Manuell";
  String chargerSlotTrainId_;
  uint32_t chargerClearUntilMs_ = 0;
  size_t chargerClearTrainIdx_ = 0;
  bool chargerClearActive_ = false;
  uint32_t lastLaunchMs_ = 0;
  uint32_t lastPhaseEvalMs_ = 0;
};
