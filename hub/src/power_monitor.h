#pragma once

#include <Arduino.h>

struct RailStatus {
  bool sensorFound = false;
  bool enabled = false;
  bool fault = false;
  bool chargingActive = false;
  float voltageV = 0.0f;
  float currentMa = 0.0f;
  float powerMw = 0.0f;
  const char* faultReason = "";
  const char* railReason = "standby";
};

class PowerMonitor {
 public:
  void begin();
  void update();
  void setRailEnabled(bool enabled);
  void requestCharging(uint32_t graceMs, const char* reason);
  void stopCharging();
  void startPairingPulses(uint32_t durationMs);
  void stopPairingPulses();
  bool isPairingPulsing() const { return pairingActive_; }
  bool resetFault();
  const RailStatus& status() const { return status_; }

 private:
  void applyRailPin_(bool on);

  RailStatus status_;
  bool bootDelayDone_ = false;
  uint32_t bootAtMs_ = 0;
  uint32_t lastSampleMs_ = 0;
  uint32_t overcurrentSinceMs_ = 0;
  uint32_t brownoutSinceMs_ = 0;
  uint32_t graceUntilMs_ = 0;
  uint32_t idleSinceMs_ = 0;
  bool pairingActive_ = false;
  uint32_t pairingStartMs_ = 0;
  uint32_t pairingUntilMs_ = 0;
};
