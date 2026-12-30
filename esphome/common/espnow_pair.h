#pragma once

// =============================================================================
// Smart Railway Zero-Touch Pairing Client (ESP-IDF / XIAO ESP32-C6)
// Detects the 3-pulse 5V handshake on D1 (GPIO1), broadcasts an ESP-NOW
// PairRequestPacket across Wi-Fi channels 1..13, receives the Hub's
// PairOfferPacket (Wi-Fi SSID/password, Hub URL, assigned ID, Charger NFC UID),
// saves everything to NVS, configures STA Wi-Fi, and reboots cleanly.
// =============================================================================

#include "esphome/core/hal.h"
#include "esphome/core/log.h"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

#include "driver/gpio.h"
#include "esp_now.h"
#include "esp_sleep.h"
#include "esp_system.h"
#include "esp_wifi.h"
#include "mdns.h"
#include "nvs.h"
#include "nvs_flash.h"
#include "rom/ets_sys.h"

struct __attribute__((packed)) SrPairRequestPacket {
  char magic[4];         // "SRPR"
  uint8_t version;       // 1
  uint8_t pulseCount;    // >= 3
  uint8_t modelType;     // 0=coal_steam, 1=steam, 2=express, 3=cargo, 4=diesel
  uint8_t featuresMask;  // bit0=steam, bit1=light, bit2=sound, bit3=battery
  uint8_t mac[6];
  char deviceName[24];
};

struct __attribute__((packed)) SrPairOfferPacket {
  char magic[4];            // "SRPO"
  uint8_t version;          // 1
  uint8_t wifiChannel;      // 1..13
  uint8_t reserved;
  char wifiSsid[33];
  char wifiPass[65];
  char hubHost[40];
  char assignedPrefix[16];
  char assignedName[24];
  char chargerUid[20];
};

class SrPairClient {
 public:
  static SrPairClient& instance() {
    static SrPairClient inst;
    return inst;
  }

  void loadNvs() {
    nvs_handle_t h;
    if (nvs_open("sr_pair", NVS_READONLY, &h) != ESP_OK) return;
    readNvsStr_(h, "hub", hubHost_, sizeof(hubHost_));
    readNvsStr_(h, "cuid", chargerUid_, sizeof(chargerUid_));
    readNvsStr_(h, "pref", assignedPrefix_, sizeof(assignedPrefix_));
    nvs_close(h);
    cachedHubUrl_[0] = '\0';
    hasHubResolveAttempt_ = false;
    if (hubHost_[0]) {
      ESP_LOGI("sr_pair", "Loaded paired Hub=%s charger=%s prefix=%s",
               hubHost_, chargerUid_, assignedPrefix_);
    }
  }

  const char* hubUrl(const char* fallback) const {
    return hubHost_[0] ? hubHost_ : fallback;
  }

  std::string resolvedHubUrl(const char* fallback) {
    const char* raw = hubUrl(fallback);
    if (!raw || !raw[0]) return "";
    const char* dotLocal = strstr(raw, ".local");
    if (!dotLocal) return std::string(raw);

    const uint32_t now = esphome::millis();
    if (hasHubResolveAttempt_) {
      if (cachedHubUrl_[0] && (uint32_t)(now - lastHubResolveMs_) < 300000UL) {
        return std::string(cachedHubUrl_);
      }
      if (!cachedHubUrl_[0] && (uint32_t)(now - lastHubResolveMs_) < 45000UL) {
        return "";
      }
    }

    const char* schemeEnd = strstr(raw, "://");
    const char* hostStart = schemeEnd ? (schemeEnd + 3) : raw;
    if (dotLocal <= hostStart) return "";
    const size_t hostLen = (size_t)(dotLocal - hostStart);
    char hostBuf[48];
    if (hostLen >= sizeof(hostBuf)) return "";
    memcpy(hostBuf, hostStart, hostLen);
    hostBuf[hostLen] = '\0';

    char portBuf[16] = {0};
    const char* afterLocal = dotLocal + 6;
    if (*afterLocal == ':') {
      size_t pi = 0;
      while (afterLocal[pi] && afterLocal[pi] != '/' && pi < sizeof(portBuf) - 1) {
        portBuf[pi] = afterLocal[pi];
        pi++;
      }
      portBuf[pi] = '\0';
    }

    esp_ip4_addr_t addr{};
    const esp_err_t err = mdns_query_a(hostBuf, 250, &addr);
    lastHubResolveMs_ = now;
    hasHubResolveAttempt_ = true;

    if (err == ESP_OK && addr.addr != 0) {
      snprintf(
          cachedHubUrl_, sizeof(cachedHubUrl_), "http://%u.%u.%u.%u%s",
          (unsigned)((addr.addr >> 0) & 0xFF),
          (unsigned)((addr.addr >> 8) & 0xFF),
          (unsigned)((addr.addr >> 16) & 0xFF),
          (unsigned)((addr.addr >> 24) & 0xFF),
          portBuf);
      ESP_LOGD("sr_pair", "Resolved Hub %s.local -> %s", hostBuf, cachedHubUrl_);
      return std::string(cachedHubUrl_);
    }

    cachedHubUrl_[0] = '\0';
    return "";
  }

  const char* chargerUid(const char* fallback) const {
    return chargerUid_[0] ? chargerUid_ : fallback;
  }

  const char* deviceId(const char* fallback) const {
    return assignedPrefix_[0] ? assignedPrefix_ : fallback;
  }

  // Call every ~25 ms from ESPHome interval on D1 (GPIO1)
  void pollRailPin(int gpioNum, const char* deviceName, uint8_t modelType = 0, uint8_t featuresMask = 0x0F) {
    if (pairingInProgress_) return;
    const uint32_t now = esphome::millis();
    const bool high = gpio_get_level(static_cast<gpio_num_t>(gpioNum)) != 0;

    if (high && !lastHigh_) {
      pulseStartMs_ = now;
    } else if (!high && lastHigh_) {
      const uint32_t dur = now - pulseStartMs_;
      if (dur >= 120 && dur <= 650) {
        if (pulseCount_ == 0 || (now - lastPulseEndMs_) <= 950) {
          pulseCount_++;
        } else {
          pulseCount_ = 1;
        }
        lastPulseEndMs_ = now;
        ESP_LOGD("sr_pair", "Rail pulse #%u (%u ms)", (unsigned)pulseCount_, (unsigned)dur);
        if (pulseCount_ >= 3) {
          pulseCount_ = 0;
          lastHigh_ = high;
          runPairingHandshake_(deviceName, modelType, featuresMask);
          return;
        }
      } else {
        pulseCount_ = 0;
      }
    } else if (!high && pulseCount_ > 0 && (now - lastPulseEndMs_) > 2800) {
      pulseCount_ = 0;
    }
    lastHigh_ = high;
  }

 private:
  static void readNvsStr_(nvs_handle_t h, const char* key, char* out, size_t maxLen) {
    size_t len = maxLen;
    if (nvs_get_str(h, key, out, &len) == ESP_OK) {
      out[maxLen - 1] = '\0';
    } else {
      out[0] = '\0';
    }
  }

  static void saveOfferToNvs_(const SrPairOfferPacket& offer) {
    nvs_handle_t h;
    if (nvs_open("sr_pair", NVS_READWRITE, &h) != ESP_OK) return;
    nvs_set_str(h, "hub", offer.hubHost);
    nvs_set_str(h, "cuid", offer.chargerUid);
    nvs_set_str(h, "pref", offer.assignedPrefix);
    nvs_set_str(h, "name", offer.assignedName);
    nvs_commit(h);
    nvs_close(h);
  }

  static void onRecvCb_(const esp_now_recv_info_t* /*info*/, const uint8_t* data, int len) {
    if (!data || len != (int)sizeof(SrPairOfferPacket)) return;
    if (memcmp(data, "SRPO", 4) != 0) return;
    SrPairClient& self = instance();
    memcpy(&self.receivedOffer_, data, sizeof(SrPairOfferPacket));
    self.offerReceived_ = true;
  }

  void runPairingHandshake_(const char* deviceName, uint8_t modelType, uint8_t featuresMask) {
    pairingInProgress_ = true;
    offerReceived_ = false;
    ESP_LOGI("sr_pair", "3-pulse rail handshake detected! Starting ESP-NOW pairing...");

    esp_now_deinit();
    if (esp_now_init() != ESP_OK) {
      ESP_LOGW("sr_pair", "esp_now_init failed");
      pairingInProgress_ = false;
      return;
    }
    esp_now_register_recv_cb(&SrPairClient::onRecvCb_);

    uint8_t bcastMac[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
    esp_now_peer_info_t peer{};
    memcpy(peer.peer_addr, bcastMac, 6);
    peer.channel = 0;
    peer.encrypt = false;
    esp_now_add_peer(&peer);

    SrPairRequestPacket req{};
    memcpy(req.magic, "SRPR", 4);
    req.version = 1;
    req.pulseCount = 3;
    req.modelType = modelType;
    req.featuresMask = featuresMask;
    esp_wifi_get_mac(WIFI_IF_STA, req.mac);
    snprintf(req.deviceName, sizeof(req.deviceName), "%s", deviceName ? deviceName : "");

    const uint32_t deadline = esphome::millis() + 15000UL;
    uint8_t ch = 1;
    while (!offerReceived_ && (int32_t)(esphome::millis() - deadline) < 0) {
      esp_wifi_set_channel(ch, WIFI_SECOND_CHAN_NONE);
      esp_now_send(bcastMac, (const uint8_t*)&req, sizeof(req));
      const uint32_t waitEnd = esphome::millis() + 260;
      while (!offerReceived_ && (int32_t)(esphome::millis() - waitEnd) < 0) {
        esphome::delay(10);
      }
      ch = (ch % 13) + 1;
    }

    if (offerReceived_) {
      receivedOffer_.wifiSsid[32] = '\0';
      receivedOffer_.wifiPass[64] = '\0';
      receivedOffer_.hubHost[39] = '\0';
      receivedOffer_.assignedPrefix[15] = '\0';
      receivedOffer_.assignedName[23] = '\0';
      receivedOffer_.chargerUid[19] = '\0';

      ESP_LOGI("sr_pair", "Paired! SSID=%s Hub=%s Prefix=%s Charger=%s",
               receivedOffer_.wifiSsid, receivedOffer_.hubHost,
               receivedOffer_.assignedPrefix, receivedOffer_.chargerUid);

      saveOfferToNvs_(receivedOffer_);

      if (receivedOffer_.wifiSsid[0]) {
        wifi_config_t wcfg{};
        strncpy((char*)wcfg.sta.ssid, receivedOffer_.wifiSsid, sizeof(wcfg.sta.ssid) - 1);
        strncpy((char*)wcfg.sta.password, receivedOffer_.wifiPass, sizeof(wcfg.sta.password) - 1);
        esp_wifi_set_storage(WIFI_STORAGE_FLASH);
        esp_wifi_set_config(WIFI_IF_STA, &wcfg);
      }
      esp_now_deinit();
      esphome::delay(120);
      esp_restart();
    } else {
      ESP_LOGW("sr_pair", "No Hub pairing offer received (timeout)");
      esp_now_deinit();
      pairingInProgress_ = false;
    }
  }

  bool lastHigh_ = false;
  uint8_t pulseCount_ = 0;
  uint32_t pulseStartMs_ = 0;
  uint32_t lastPulseEndMs_ = 0;
  volatile bool offerReceived_ = false;
  bool pairingInProgress_ = false;
  SrPairOfferPacket receivedOffer_{};
  char hubHost_[40] = {0};
  char chargerUid_[20] = {0};
  char assignedPrefix_[16] = {0};
  char cachedHubUrl_[64] = {0};
  uint32_t lastHubResolveMs_ = 0;
  bool hasHubResolveAttempt_ = false;
};
