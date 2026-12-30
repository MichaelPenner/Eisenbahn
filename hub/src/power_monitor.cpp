#include "power_monitor.h"

#include <Adafruit_INA219.h>
#include <Wire.h>

#include "pin_config.h"

static Adafruit_INA219 g_ina219(INA219_I2C_ADDR);

void PowerMonitor::begin() {
  pinMode(PIN_RAIL_EN, OUTPUT);
  applyRailPin_(false);  // Safe startup: rail OFF until sensor & boot settle

  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  status_.sensorFound = g_ina219.begin(&Wire);
  if (status_.sensorFound) {
    g_ina219.setCalibration_32V_2A();
  }

  bootAtMs_ = millis();
  bootDelayDone_ = false;
  lastSampleMs_ = 0;
  overcurrentSinceMs_ = 0;
  brownoutSinceMs_ = 0;
  graceUntilMs_ = 0;
  idleSinceMs_ = 0;
  status_.fault = false;
  status_.faultReason = "";
  status_.railReason = "standby";
}

void PowerMonitor::applyRailPin_(bool on) {
  digitalWrite(PIN_RAIL_EN, on ? HIGH : LOW);
  status_.enabled = on;
}

void PowerMonitor::setRailEnabled(bool enabled) {
  if (enabled && status_.fault) {
    return;  // Require explicit resetFault() after a short-circuit trip
  }
  applyRailPin_(enabled);
  if (!enabled) {
    status_.chargingActive = false;
    overcurrentSinceMs_ = 0;
    brownoutSinceMs_ = 0;
  }
}

void PowerMonitor::requestCharging(uint32_t graceMs, const char* reason) {
  if (status_.fault) {
    return;  // Require explicit resetFault() after a short-circuit trip
  }
  graceUntilMs_ = millis() + graceMs;
  idleSinceMs_ = 0;
  status_.railReason = reason ? reason : "nfc_dock";
  applyRailPin_(true);
}

void PowerMonitor::stopCharging() {
  pairingActive_ = false;
  setRailEnabled(false);
  graceUntilMs_ = 0;
  idleSinceMs_ = 0;
  status_.railReason = status_.fault ? "fault" : "standby";
}

void PowerMonitor::startPairingPulses(uint32_t durationMs) {
  if (status_.fault) return;
  const uint32_t now = millis();
  pairingActive_ = true;
  pairingStartMs_ = now;
  pairingUntilMs_ = now + durationMs;
  graceUntilMs_ = pairingUntilMs_;
  idleSinceMs_ = 0;
  status_.railReason = "pairing";
  applyRailPin_(true);
}

void PowerMonitor::stopPairingPulses() {
  if (!pairingActive_) return;
  pairingActive_ = false;
  pairingUntilMs_ = 0;
  applyRailPin_(false);
  status_.chargingActive = false;
  status_.railReason = status_.fault ? "fault" : "standby";
}

bool PowerMonitor::resetFault() {
  status_.fault = false;
  status_.faultReason = "";
  status_.railReason = "standby";
  overcurrentSinceMs_ = 0;
  brownoutSinceMs_ = 0;
  graceUntilMs_ = 0;
  idleSinceMs_ = 0;
  applyRailPin_(false);  // Safe standby (0 V) after clearing fault
  return true;
}

void PowerMonitor::update() {
  const uint32_t now = millis();

  if (!bootDelayDone_) {
    if (now - bootAtMs_ >= RAIL_BOOT_DELAY_MS) {
      bootDelayDone_ = true;
      // Stay safely OFF (0 V) on boot until NFC dock or manual wake enables the rail
    }
    return;
  }

  // Non-blocking 3-pulse handshake on 5V rail during consumer train pairing:
  // 0..300 HIGH, 300..500 LOW, 500..800 HIGH, 800..1000 LOW, 1000..1300 HIGH, 1300..4000 LOW
  if (pairingActive_) {
    if (status_.fault || (int32_t)(now - pairingUntilMs_) >= 0) {
      stopPairingPulses();
    } else {
      const uint32_t pos = (now - pairingStartMs_) % 4000UL;
      const bool high = (pos < 300UL) || (pos >= 500UL && pos < 800UL) || (pos >= 1000UL && pos < 1300UL);
      if (high != status_.enabled) {
        applyRailPin_(high);
      }
      status_.railReason = "pairing";
    }
  }

  if (now - lastSampleMs_ < 100) {
    return;
  }
  lastSampleMs_ = now;

  if (!status_.sensorFound) {
    // Retry INA219 detection infrequently in case it powered up late
    static uint32_t lastRetryMs = 0;
    if (now - lastRetryMs > 5000) {
      lastRetryMs = now;
      status_.sensorFound = g_ina219.begin(&Wire);
      if (status_.sensorFound) {
        g_ina219.setCalibration_32V_2A();
      }
    }
    // Without INA219, auto-expire manual_wake after grace period (NFC docks disarm via coordinator)
    if (status_.enabled && !status_.fault && !pairingActive_ &&
        strcmp(status_.railReason, "manual_wake") == 0 &&
        (int32_t)(now - graceUntilMs_) >= 0) {
      stopCharging();
    }
    return;
  }

  const float busV = g_ina219.getBusVoltage_V();
  const float shuntMv = g_ina219.getShuntVoltage_mV();
  const float currentMa = max(0.0f, g_ina219.getCurrent_mA());

  status_.voltageV = busV + (shuntMv / 1000.0f);
  status_.currentMa = currentMa;
  status_.powerMw = g_ina219.getPower_mW();
  status_.chargingActive = status_.enabled && !status_.fault && (currentMa >= RAIL_CHARGING_THRESH_MA);

  if (!status_.enabled || status_.fault) {
    overcurrentSinceMs_ = 0;
    brownoutSinceMs_ = 0;
    idleSinceMs_ = 0;
    return;
  }

  // 1. Over-current / short-circuit trip (> 1350 mA sustained for >= 150 ms)
  if (currentMa >= RAIL_OVERCURRENT_MA) {
    if (overcurrentSinceMs_ == 0) {
      overcurrentSinceMs_ = now;
    } else if (now - overcurrentSinceMs_ >= RAIL_OVERCURRENT_HOLD_MS) {
      applyRailPin_(false);
      status_.fault = true;
      status_.chargingActive = false;
      status_.faultReason = "Überstrom (>1.35A)";
      status_.railReason = "fault";
      return;
    }
  } else {
    overcurrentSinceMs_ = 0;
  }

  // 2. Rail brownout / hard short voltage sag (< 4.10 V while rail enabled)
  if (status_.voltageV > 0.2f && status_.voltageV < RAIL_BROWNOUT_V) {
    if (brownoutSinceMs_ == 0) {
      brownoutSinceMs_ = now;
    } else if (now - brownoutSinceMs_ >= 250) {
      applyRailPin_(false);
      status_.fault = true;
      status_.chargingActive = false;
      status_.faultReason = "Kurzschluss (<4.1V)";
      status_.railReason = "fault";
      return;
    }
  } else {
    brownoutSinceMs_ = 0;
  }

  // 3. On-demand auto-shutoff (skipped while 5V pairing pulses are running)
  if (pairingActive_) {
    idleSinceMs_ = 0;
    return;
  }
  if (currentMa >= RAIL_CHARGING_THRESH_MA) {
    status_.railReason = "charging";
    idleSinceMs_ = 0;
  } else if (currentMa < RAIL_IDLE_CURR_MA && (int32_t)(now - graceUntilMs_) >= 0) {
    if (idleSinceMs_ == 0) {
      idleSinceMs_ = now;
    } else if (now - idleSinceMs_ >= RAIL_IDLE_OFF_MS) {
      stopCharging();
    }
  } else {
    idleSinceMs_ = 0;
  }
}
