#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <functional>

#include "autonomous_dispatcher.h"
#include "pin_config.h"

class PowerMonitor;

struct HubSleepConfig {
  uint16_t hubDisplaySleepMin = 5;     // 0 = always on, 1..60 min
  bool hubSleepOnPowerOff = true;      // dim LCD + RGB on Bahn AUS / schedule idle
  bool trainSleepEnabled = false;      // opt-in: send idle trains to ESP32 Deep Sleep + RC522 PowerDown
  uint16_t trainIdleMinutes = 5;       // 1..60 min idle before sleep
  uint16_t trainWakeIntervalSec = 30;  // 10..600 s periodic check-in wake timer
  bool trainSleepOnPowerOff = true;    // sleep immediately on Bahn AUS / schedule idle
};

struct TrainInfo {
  String id;
  String name;
  String entityPrefix;
  String host;        // e.g. "http://lok-1.local"
  String resolvedIp;  // cached IP from push events for zero-mDNS-latency REST calls
  bool online = false;
  bool enabled = true;
  bool isSleeping = false;
  int speed = 0;
  String direction = "stop";
  float batteryVoltage = 3.9f;
  float smoothedVoltage = 3.9f;
  bool batteryInit = false;
  int batteryPct = 70;
  bool isCharging = false;
  bool returnToCharge = false;
  bool lightOn = false;
  String steamMode = "off";
  String lastRfidUid;
  int currentTileIdx = -1;
  int entryPort = -1;
  String holdReason;
  uint32_t lastSeenMs = 0;
  uint32_t lastRfidMs = 0;
  uint32_t lastCmdMs = 0;
  uint32_t lastActiveMs = 0;
  uint32_t lastSleepCmdMs = 0;
  uint8_t missedPolls = 0;
  bool needsRfidSync = true;
};

using BroadcastFn = std::function<void(const String& json)>;

class TrainCoordinator : public DispatcherActions {
 public:
  void begin(BroadcastFn broadcast);
  void loop();
  void loadFromStateJson(const String& json);
  void handleCommand(JsonObjectConst cmd);
  void ingestDeviceEvent(JsonObjectConst ev, const String& remoteIp);
  void setSchedule(JsonObjectConst schedObj);
  void writeScheduleJson(JsonObject out) const;
  void setSleepConfig(JsonObjectConst sleepObj);
  void writeSleepConfigJson(JsonObject out) const;
  const HubSleepConfig& sleepConfig() const { return sleepCfg_; }
  String getChargerRfidUid() const;
  void registerPairedTrain(const uint8_t mac[6], const String& deviceName,
                           uint8_t modelType, uint8_t featuresMask,
                           String& outPrefix, String& outName);
  bool hasMovingTrain() const;
  void wakeAllTrains();
  bool evaluateTrainSleepDecision(const String& deviceName, uint32_t* outSleepSec);
  void setRailFault(bool fault) { railFault_ = fault; }
  void setPowerMonitor(PowerMonitor* power) { power_ = power; }

  size_t trainCount() const { return trainCount_; }
  const TrainInfo& trainAt(size_t idx) const { return trains_[idx]; }
  const TrainInfo* getChargingTrain() const;
  AutonomousDispatcher& dispatcher() { return dispatcher_; }
  const AutonomousDispatcher& dispatcher() const { return dispatcher_; }

  bool bridgeClosed() const { return bridgeClosed_; }
  bool railwayPower() const { return railwayPower_; }
  bool autoMode() const { return autoMode_; }
  bool emergencyActive() const { return emergencyActive_; }

  // DispatcherActions interface
  void cmdTrainSpeed(size_t trainIdx, int speed) override;
  void cmdTrainDirection(size_t trainIdx, const char* dir) override;
  void cmdTrainReturnToCharge(size_t trainIdx, bool on) override;
  void cmdSwitchBranch(int tileIdx, bool diverge) override;
  void cmdCrossingActive(int tileIdx, bool active) override;
  void emitTelemetry(size_t trainIdx) override;

 private:
  struct HttpJob {
    char url[160];
  };

  static void httpWorkerTask_(void* param);
  void enqueueRestPost_(const String& url);
  String resolveTrainBaseUrl_(const TrainInfo& t) const;
  void pollTrain_(TrainInfo& t);
  bool fetchRestJson_(const String& url, JsonDocument& doc);
  void updateBattery_(TrainInfo& t, float rawVoltage);
  void broadcastTelemetry_(const TrainInfo& t);
  void syncViewsToDispatcher_();
  void syncViewsFromDispatcher_();
  static float voltageToPctFloat_(float v);
  static int voltageToPct_(float v);
  TrainInfo* findTrain_(const String& id, const String& prefix, int* outIdx = nullptr);
  TrainInfo* findTrainByDevice_(const String& deviceName, int* outIdx = nullptr);
  void handleChargerRfid_(TrainInfo& t, int tileIdx);
  void disarmRailIfOwned_(const String& trainId);
  void loadSleepConfig_();
  void saveSleepConfig_();
  bool shouldTrainSleepNow_(const TrainInfo& t, uint32_t now) const;

  PowerMonitor* power_ = nullptr;
  String chargingRailTrainId_;
  uint32_t railArmedAtMs_ = 0;
  HubSleepConfig sleepCfg_;

  TrainInfo trains_[HUB_MAX_TRAINS];
  TrainControlView views_[HUB_MAX_TRAINS];
  size_t trainCount_ = 0;
  size_t pollIdx_ = 0;
  uint32_t lastPollMs_ = 0;
  uint32_t lastDispatchMs_ = 0;

  bool bridgeClosed_ = true;
  bool railwayPower_ = true;
  bool autoMode_ = false;
  bool emergencyActive_ = false;
  bool railFault_ = false;

  AutonomousDispatcher dispatcher_;
  QueueHandle_t httpQueue_ = nullptr;
  BroadcastFn broadcast_;
};
