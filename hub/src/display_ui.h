#pragma once

#include <Arduino.h>

#include "power_monitor.h"
#include "train_coordinator.h"

enum class HubScreen : uint8_t {
  SETUP_AP = 0,
  DASHBOARD = 1,
  CONNECT_QR = 2,
};

struct HubDisplayState {
  bool apMode = true;
  bool wifiConnected = false;
  bool bridgeOpen = false;
  bool emergencyStop = false;
  bool railwayPower = true;
  uint8_t wsClients = 0;
  String ssid;
  String ip;
  String mdns;
  String hubTime;
  String autoPhase;
  String autoSummary;
  RailStatus rail;
};

class DisplayUI {
 public:
  void begin();
  void loop();
  void updateBootLed();
  void updateData(const HubDisplayState& state, const TrainCoordinator& coordinator);
  void cycleScreen();
  void setScreen(HubScreen s);
  const char* screenName() const;
  void setSleeping(bool sleep);
  bool isSleeping() const { return sleeping_; }
  void setAutoScreen(bool apMode);
  HubScreen activeScreen() const { return currentScreen_; }

 private:
  void buildSetupScreen_();
  void buildDashboardScreen_();
  void buildQrInfoScreen_();
  void buildFaultOverlay_();
  void showScreen_(HubScreen s);
  void updateRgbLed_(const HubDisplayState& state);
  void applyRgbLed_(float tr, float tg, float tb, bool snap);

  HubScreen currentScreen_ = HubScreen::SETUP_AP;
  bool manualOverride_ = false;
  bool sleeping_ = false;
  uint32_t lastLedMs_ = 0;
  uint32_t lastRenderMs_ = 0;
  float ledR_ = 0.0f;
  float ledG_ = 0.0f;
  float ledB_ = 0.0f;
  uint32_t lastLedPacked_ = 0xFFFFFFFF;
};
