#pragma once

#include <Arduino.h>
#include <functional>

// Packed wire structs shared verbatim with esphome/common/espnow_pair.h
struct __attribute__((packed)) PairRequestPacket {
  char magic[4];         // "SRPR"
  uint8_t version;       // 1
  uint8_t pulseCount;    // must be >= 3 to prove physical contact on Charging Track
  uint8_t modelType;     // 0=coal_steam, 1=steam, 2=express, 3=cargo, 4=diesel
  uint8_t featuresMask;  // bit0=steam, bit1=light, bit2=sound, bit3=battery
  uint8_t mac[6];        // train STA MAC address
  char deviceName[24];   // e.g. "lok-2" (or empty for auto-assign)
};

struct __attribute__((packed)) PairOfferPacket {
  char magic[4];            // "SRPO"
  uint8_t version;          // 1
  uint8_t wifiChannel;      // current home router channel (1..13)
  uint8_t reserved;
  char wifiSsid[33];
  char wifiPass[65];
  char hubHost[40];         // e.g. "http://192.168.178.50" or "http://eisenbahn.local"
  char assignedPrefix[16];  // e.g. "lok_2"
  char assignedName[24];    // e.g. "Lok #2"
  char chargerUid[20];      // e.g. "04:11:A1:01"
};

using PairAcceptFn = std::function<void(const uint8_t mac[6], const String& deviceName,
                                        uint8_t modelType, uint8_t featuresMask,
                                        String& outPrefix, String& outName)>;

class EspNowPairing {
 public:
  bool begin();
  void startPairing(uint32_t durationMs, const String& ssid, const String& pass,
                    const String& hubHost, const String& chargerUid,
                    PairAcceptFn onPaired, std::function<void()> onDone = nullptr);
  void stopPairing();
  void loop();

  bool isActive() const { return active_; }
  uint16_t remainingSec() const;
  const String& lastPairedName() const { return lastPairedName_; }
  const String& lastPairedPrefix() const { return lastPairedPrefix_; }

 private:
  bool initialized_ = false;
  bool active_ = false;
  uint32_t untilMs_ = 0;
  String ssid_;
  String pass_;
  String hubHost_;
  String chargerUid_;
  String lastPairedName_;
  String lastPairedPrefix_;
  PairAcceptFn onPaired_;
  std::function<void()> onDone_;
};
