// Host stand-in for the Arduino core, just enough to run HapticFirmware.ino
// and its two libraries (AS5600, CytronMotorDriver) on a PC for end-to-end tests.
//
// String and Stream follow ArduinoCore-API (WString.cpp / Stream.cpp) where the
// firmware depends on them: indexOf, substring (unsigned arguments), toInt (atol),
// toFloat (atof), trim, startsWith, readStringUntil (1000 ms timeout).
#pragma once
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <ctype.h>
#include <math.h>
#include <string>

typedef bool boolean;
typedef uint8_t byte;

#define HIGH 1
#define LOW 0
#define INPUT 0
#define OUTPUT 1
#define INPUT_PULLUP 2
#ifndef PI
#define PI 3.1415926535897932384626433832795
#endif

#define constrain(amt, low, high) ((amt) < (low) ? (low) : ((amt) > (high) ? (high) : (amt)))
template <typename T> static inline T arduino_abs(T x) { return x > 0 ? x : -x; }
#define abs(x) arduino_abs(x)

unsigned long millis();
unsigned long micros();
void delay(unsigned long ms);
void delayMicroseconds(unsigned int us);
void pinMode(uint8_t pin, uint8_t mode);
void digitalWrite(uint8_t pin, uint8_t val);
int digitalRead(uint8_t pin);
void analogWrite(uint8_t pin, int val);

class String {
 public:
  String() {}
  String(const char* s) : s_(s ? s : "") {}
  String(const std::string& s) : s_(s) {}
  unsigned int length() const { return (unsigned int)s_.size(); }
  const char* c_str() const { return s_.c_str(); }
  String& operator+=(char c) { s_ += c; return *this; }
  bool operator==(const char* o) const { return s_ == o; }

  int indexOf(char ch) const { return indexOf(ch, 0); }
  int indexOf(char ch, unsigned int fromIndex) const {
    if (fromIndex >= s_.size()) return -1;
    const char* p = strchr(s_.c_str() + fromIndex, ch);
    return p ? (int)(p - s_.c_str()) : -1;
  }
  String substring(unsigned int left) const { return substring(left, length()); }
  String substring(unsigned int left, unsigned int right) const {
    if (left > right) { unsigned int t = right; right = left; left = t; }
    if (left >= s_.size()) return String();
    if (right > s_.size()) right = (unsigned int)s_.size();
    return String(s_.substr(left, right - left));
  }
  long toInt() const { return atol(s_.c_str()); }
  float toFloat() const { return (float)atof(s_.c_str()); }
  void trim() {
    size_t b = 0, e = s_.size();
    while (b < e && isspace((unsigned char)s_[b])) b++;
    while (e > b && isspace((unsigned char)s_[e - 1])) e--;
    s_ = s_.substr(b, e - b);
  }
  bool startsWith(const char* p) const { return s_.compare(0, strlen(p), p) == 0 && s_.size() >= strlen(p); }

 private:
  std::string s_;
};

class HostSerial {
 public:
  void begin(unsigned long) {}
  // true while the host (the app) holds the port open with DTR raised; the
  // harness commands #PORTCLOSE / #PORTOPEN switch it, like the app quitting
  explicit operator bool() const;
  int available();
  int read();
  String readStringUntil(char terminator);
  void setTimeout(unsigned long ms) { timeout_ = ms; }
  size_t print(const char* s);
  size_t print(const String& s) { return print(s.c_str()); }
  size_t print(int v) { return print((long)v); }
  size_t print(unsigned int v) { return print((unsigned long)v); }
  size_t print(long v);
  size_t print(unsigned long v);
  size_t print(double v);
  size_t println() { return print("\r\n"); }
  template <typename T> size_t println(T v) { size_t n = print(v); return n + println(); }

 private:
  int timedRead();
  unsigned long timeout_ = 1000;
};
extern HostSerial Serial;
