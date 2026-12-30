#pragma once

#include <Arduino.h>
#include <functional>

#include "power_monitor.h"
#include "train_coordinator.h"

class DisplayUI;
class EspNowPairing;

using SaveWifiFn = std::function<void(const String& ssid, const String& password)>;

class HubWebServer {
 public:
  void begin(PowerMonitor* power, TrainCoordinator* coordinator, DisplayUI* display,
             EspNowPairing* pairing, const String* savedSsid, const String* savedPass,
             uint32_t* lastActivityMs, bool* forceDisplaySleep, SaveWifiFn onSaveWifi);
  void loop();
  void broadcastJson(const String& json);
  void pushStatus(bool apMode, const String& ip, const String& mdns);
  uint8_t clientCount() const;

 private:
  void touchActivity_();

  PowerMonitor* power_ = nullptr;
  TrainCoordinator* coordinator_ = nullptr;
  DisplayUI* display_ = nullptr;
  EspNowPairing* pairing_ = nullptr;
  const String* savedSsid_ = nullptr;
  const String* savedPass_ = nullptr;
  uint32_t* lastActivityMs_ = nullptr;
  bool* forceDisplaySleep_ = nullptr;
  SaveWifiFn onSaveWifi_;
  uint32_t lastStatusPushMs_ = 0;
  bool apMode_ = true;
  bool otaRebootPending_ = false;
  uint32_t otaRebootAtMs_ = 0;
};
