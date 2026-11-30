// Host stand-in for the Arduino Wire (I2C) library. The harness answers as an
// AS5600 magnetic angle sensor at address 0x36 (see harness.cpp).
#pragma once
#include "Arduino.h"

class TwoWire {
 public:
  void begin() {}
  void setClock(uint32_t) {}
  void beginTransmission(uint8_t address);
  size_t write(uint8_t b);
  uint8_t endTransmission(bool stop = true);
  uint8_t requestFrom(uint8_t address, uint8_t quantity);
  int available();
  int read();
};
extern TwoWire Wire;
