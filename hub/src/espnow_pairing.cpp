#include "espnow_pairing.h"

#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <string.h>

static volatile bool s_hasPendingReq = false;
static PairRequestPacket s_pendingReq;
static uint8_t s_pendingSrcMac[6] = {0};

#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0)
static void onEspNowRecv_(const esp_now_recv_info_t* info, const uint8_t* data, int len) {
  if (!info || !data || len != (int)sizeof(PairRequestPacket)) return;
  if (memcmp(data, "SRPR", 4) != 0) return;
  if (s_hasPendingReq) return;
  memcpy(&s_pendingReq, data, sizeof(PairRequestPacket));
  memcpy(s_pendingSrcMac, info->src_addr, 6);
  s_hasPendingReq = true;
}
#else
static void onEspNowRecv_(const uint8_t* mac, const uint8_t* data, int len) {
  if (!mac || !data || len != (int)sizeof(PairRequestPacket)) return;
  if (memcmp(data, "SRPR", 4) != 0) return;
  if (s_hasPendingReq) return;
  memcpy(&s_pendingReq, data, sizeof(PairRequestPacket));
  memcpy(s_pendingSrcMac, mac, 6);
  s_hasPendingReq = true;
}
#endif

bool EspNowPairing::begin() {
  if (initialized_) return true;
  if (esp_now_init() != ESP_OK) {
    Serial.println("[PAIR] esp_now_init failed");
    return false;
  }
  esp_now_register_recv_cb(onEspNowRecv_);
  initialized_ = true;
  Serial.println("[PAIR] ESP-NOW pairing listener ready");
  return true;
}

void EspNowPairing::startPairing(uint32_t durationMs, const String& ssid, const String& pass,
                                 const String& hubHost, const String& chargerUid,
                                 PairAcceptFn onPaired, std::function<void()> onDone) {
  if (!initialized_) begin();
  ssid_ = ssid;
  pass_ = pass;
  hubHost_ = hubHost;
  chargerUid_ = chargerUid;
  onPaired_ = onPaired;
  onDone_ = onDone;
  s_hasPendingReq = false;
  active_ = true;
  untilMs_ = millis() + durationMs;
  Serial.printf("[PAIR] Pairing window OPEN (%us, ch=%d, host=%s)\n",
                (unsigned)(durationMs / 1000), (int)WiFi.channel(), hubHost_.c_str());
}

void EspNowPairing::stopPairing() {
  if (!active_) return;
  active_ = false;
  untilMs_ = 0;
  s_hasPendingReq = false;
  if (onDone_) {
    auto cb = onDone_;
    onDone_ = nullptr;
    cb();
  }
  Serial.println("[PAIR] Pairing window CLOSED");
}

uint16_t EspNowPairing::remainingSec() const {
  if (!active_) return 0;
  const int32_t rem = (int32_t)(untilMs_ - millis());
  return rem > 0 ? (uint16_t)((rem + 999) / 1000) : 0;
}

void EspNowPairing::loop() {
  if (!active_) {
    s_hasPendingReq = false;
    return;
  }

  if ((int32_t)(millis() - untilMs_) >= 0) {
    stopPairing();
    return;
  }

  if (!s_hasPendingReq) return;

  PairRequestPacket req;
  uint8_t srcMac[6];
  memcpy(&req, (const void*)&s_pendingReq, sizeof(req));
  memcpy(srcMac, s_pendingSrcMac, 6);
  s_hasPendingReq = false;

  if (req.version != 1 || req.pulseCount < 3) {
    Serial.printf("[PAIR] Ignored request (ver=%u pulses=%u)\n", req.version, req.pulseCount);
    return;
  }

  // Ensure null termination on untrusted string bytes
  req.deviceName[sizeof(req.deviceName) - 1] = '\0';
  String devName(req.deviceName);
  String assignedPrefix = "lok_1";
  String assignedName = "Lok";

  if (onPaired_) {
    onPaired_(req.mac, devName, req.modelType, req.featuresMask, assignedPrefix, assignedName);
  }

  PairOfferPacket offer;
  memset(&offer, 0, sizeof(offer));
  memcpy(offer.magic, "SRPO", 4);
  offer.version = 1;
  uint8_t primaryCh = 1;
  wifi_second_chan_t secondCh = WIFI_SECOND_CHAN_NONE;
  esp_wifi_get_channel(&primaryCh, &secondCh);
  offer.wifiChannel = primaryCh;

  strlcpy(offer.wifiSsid, ssid_.c_str(), sizeof(offer.wifiSsid));
  strlcpy(offer.wifiPass, pass_.c_str(), sizeof(offer.wifiPass));
  strlcpy(offer.hubHost, hubHost_.c_str(), sizeof(offer.hubHost));
  strlcpy(offer.assignedPrefix, assignedPrefix.c_str(), sizeof(offer.assignedPrefix));
  strlcpy(offer.assignedName, assignedName.c_str(), sizeof(offer.assignedName));
  strlcpy(offer.chargerUid, chargerUid_.c_str(), sizeof(offer.chargerUid));

  esp_now_peer_info_t peer;
  memset(&peer, 0, sizeof(peer));
  memcpy(peer.peer_addr, srcMac, 6);
  peer.channel = 0;  // use current Wi-Fi channel
  peer.encrypt = false;
  if (!esp_now_is_peer_exist(srcMac)) {
    esp_now_add_peer(&peer);
  }

  // Send twice 80 ms apart for bulletproof delivery
  esp_now_send(srcMac, (const uint8_t*)&offer, sizeof(offer));
  delay(80);
  esp_now_send(srcMac, (const uint8_t*)&offer, sizeof(offer));

  if (esp_now_is_peer_exist(srcMac)) {
    esp_now_del_peer(srcMac);
  }

  lastPairedName_ = assignedName;
  lastPairedPrefix_ = assignedPrefix;
  Serial.printf("[PAIR] Paired %s (%s) -> sent offer on ch %u\n",
                assignedName.c_str(), assignedPrefix.c_str(), primaryCh);

  stopPairing();
}
