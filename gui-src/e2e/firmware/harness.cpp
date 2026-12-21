// Runs the real HapticFirmware.ino on a PC, with an emulated Hapkit around it:
//   - AS5600 angle sensor on I2C (0x36), reporting the knob's true angle
//   - Cytron motor driver on pins 5/6 (PWM_PWM), read back as the motor command
//   - the knob itself: moved by the motor (first-order model) or held by a "hand"
//
// stdin : bytes for the firmware's Serial, except lines starting with '#',
//         which are harness commands:
//           #HOLD <pos>   hand holds the knob at firmware position <pos>
//           #RELEASE      hand lets go
//           #STATE        print "#STATE {json}" with the firmware's variables
//           #BUTTON       press and release the reset button on pin 3
//           #RAW <text>   bytes for the firmware's Serial without a closing '\n'
//           #PORTCLOSE    the app closes the port (quits or crashes): Serial reads false
//           #PORTOPEN     the app opens the port again
//           #QUIT         exit
// stdout: the firmware's Serial output, plus "#..." harness lines.
#include <atomic>
#include <chrono>
#include <cstdio>
#include <deque>
#include <iostream>
#include <mutex>
#include <string>
#include <thread>

#include "Arduino.h"
#include "Wire.h"

#include "../../../HapticFirmware/HapticFirmware.ino"

#ifdef _WIN32
extern "C" __declspec(dllimport) unsigned int __stdcall timeBeginPeriod(unsigned int);
#endif

// ------------------------------------------------------------ time
static const auto T0 = std::chrono::steady_clock::now();
unsigned long millis() { return (unsigned long)std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - T0).count(); }
unsigned long micros() { return (unsigned long)std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - T0).count(); }
void delay(unsigned long ms) { std::this_thread::sleep_for(std::chrono::milliseconds(ms)); }
void delayMicroseconds(unsigned int us) { std::this_thread::sleep_for(std::chrono::microseconds(us)); }

// ------------------------------------------------------------ pins
static int pwmPin[64] = {0};
static bool buttonDown = false;
void pinMode(uint8_t, uint8_t) {}
void digitalWrite(uint8_t pin, uint8_t val) { if (pin < 64) pwmPin[pin] = val ? 255 : 0; }
int digitalRead(uint8_t pin) { return (pin == 3 && buttonDown) ? LOW : HIGH; } // INPUT_PULLUP
void analogWrite(uint8_t pin, int val) { if (pin < 64) pwmPin[pin] = val; }
static int motorCommand() { return pwmPin[5] > 0 ? pwmPin[5] : -pwmPin[6]; } // CytronMD PWM_PWM on pins 5, 6

// ------------------------------------------------------------ the knob
static double trueAngle = 1000.0;           // ticks, continuous (4096 per turn)
static double knobVel = 0.0;                // ticks/s
static const double STOP_LO = -7000, STOP_HI = 9000; // mechanical end stops
static bool held = false;
static double holdAt = 0.0;

static void stepKnob(double dt) {
  if (held) {
    double next = holdAt;
    if (next < STOP_LO) next = STOP_LO;
    if (next > STOP_HI) next = STOP_HI;
    knobVel = dt > 0 ? (next - trueAngle) / dt : 0;
    trueAngle = next;
    return;
  }
  const double GAIN = 25.0, TAU = 0.08; // same motor model as the app's simulator
  double k = dt / TAU; if (k > 1) k = 1;
  knobVel += (GAIN * motorCommand() - knobVel) * k;
  trueAngle += knobVel * dt;
  if (trueAngle > STOP_HI) { trueAngle = STOP_HI; if (knobVel > 0) knobVel = 0; }
  if (trueAngle < STOP_LO) { trueAngle = STOP_LO; if (knobVel < 0) knobVel = 0; }
}

// ------------------------------------------------------------ AS5600 on I2C
// The library reads ANGLE (0x0E) and, in software counter-clockwise mode,
// reports (4096 - value) & 0x0FFF. Store the negated angle so the firmware's
// cumulative position rises with trueAngle.
static uint8_t conf[2] = {0, 0};
static uint8_t i2cAddr = 0, regPtr = 0; static int txCount = 0;
static std::deque<uint8_t> i2cRx;
static uint16_t angleRegister() {
  long a = lround(trueAngle);
  return (uint16_t)(((-a) % 4096 + 4096) % 4096);
}
static uint8_t readRegister(uint8_t r) {
  uint16_t ang = angleRegister();
  switch (r) {
    case 0x0C: case 0x0E: return (uint8_t)(ang >> 8);
    case 0x0D: case 0x0F: return (uint8_t)(ang & 0xFF);
    case 0x07: return conf[0];
    case 0x08: return conf[1];
    case 0x0B: return 0x20; // STATUS: magnet detected
    default: return 0;
  }
}
void TwoWire::beginTransmission(uint8_t address) { i2cAddr = address; txCount = 0; }
size_t TwoWire::write(uint8_t b) {
  if (txCount == 0) regPtr = b;
  else if (regPtr == 0x07 || regPtr == 0x08) conf[regPtr - 0x07] = b;
  txCount++;
  return 1;
}
// HAPKIT_NO_ENCODER=1 makes the sensor absent (NACK), as with a loose I2C wire
static const bool noEncoder = getenv("HAPKIT_NO_ENCODER") != nullptr;
uint8_t TwoWire::endTransmission(bool) { return (i2cAddr == 0x36 && !noEncoder) ? 0 : 2; }
uint8_t TwoWire::requestFrom(uint8_t address, uint8_t n) {
  if (address != 0x36 || noEncoder) return 0;
  for (uint8_t i = 0; i < n; i++) i2cRx.push_back(readRegister(regPtr + i));
  return n;
}
int TwoWire::available() { return (int)i2cRx.size(); }
int TwoWire::read() { if (i2cRx.empty()) return -1; int v = i2cRx.front(); i2cRx.pop_front(); return v; }
TwoWire Wire;

// ------------------------------------------------------------ Serial over stdin/stdout
static std::mutex mtx;
static std::deque<char> rx;                 // bytes for the firmware
static std::deque<std::string> commands;    // '#' lines for the harness
static std::atomic<bool> running{true};
static std::atomic<bool> hostOpen{true};    // the app holds the port open (DTR raised)

HostSerial::operator bool() const { return hostOpen; }
int HostSerial::available() { std::lock_guard<std::mutex> g(mtx); return (int)rx.size(); }
int HostSerial::read() {
  std::lock_guard<std::mutex> g(mtx);
  if (rx.empty()) return -1;
  int c = (unsigned char)rx.front(); rx.pop_front(); return c;
}
int HostSerial::timedRead() {
  unsigned long start = millis();
  do { int c = read(); if (c >= 0) return c; std::this_thread::sleep_for(std::chrono::milliseconds(1)); }
  while (millis() - start < timeout_);
  return -1;
}
String HostSerial::readStringUntil(char terminator) {
  String ret; int c = timedRead();
  while (c >= 0 && c != terminator) { ret += (char)c; c = timedRead(); }
  return ret;
}
// Flush on every print: the firmware can loop inside setup() ("Encoder Missing!"),
// where the main loop's flush never runs.
size_t HostSerial::print(const char* s) { size_t n = strlen(s); fwrite(s, 1, n, stdout); fflush(stdout); return n; }
size_t HostSerial::print(long v) { size_t n = (size_t)printf("%ld", v); fflush(stdout); return n; }
size_t HostSerial::print(unsigned long v) { size_t n = (size_t)printf("%lu", v); fflush(stdout); return n; }
size_t HostSerial::print(double v) { size_t n = (size_t)printf("%.2f", v); fflush(stdout); return n; }
HostSerial Serial;

static void readStdin() {
  std::string line;
  while (running && std::getline(std::cin, line)) {
    if (!line.empty() && line.back() == '\r') line.pop_back();
    std::lock_guard<std::mutex> g(mtx);
    if (!line.empty() && line[0] == '#') commands.push_back(line);
    else { for (char c : line) rx.push_back(c); rx.push_back('\n'); }
  }
  running = false; // stdin closed: the "USB cable" is gone
}

static void printState() {
  printf("#STATE {\"activeLaw\":%d,\"systemState\":%d,\"pos\":%ld,\"pwm\":%d,"
         "\"cruise\":%d,\"l1Upper\":%ld,\"l1Lower\":%ld,\"divider\":%d,\"distance\":%d,\"deadband\":%d,\"l1Unlock\":%d,"
         "\"mass\":%.6f,\"filter\":%.6f,\"l2Upper\":%ld,\"l2Lower\":%ld,\"l2Unlock\":%d,"
         "\"k3\":%.6f,\"l3Upper\":%ld,\"l3Lower\":%ld,\"l3Unlock\":%d,\"trueAngle\":%.1f}\n",
         activeLaw, systemState, (long)as5600.getCumulativePosition(false), motorCommand(),
         FIXED_CRUISE_SPEED, (long)L1_UPPER_WALL, (long)L1_LOWER_WALL, RESOLUTION_DIVIDER, DISTANCE_THRESHOLD, DEADBAND_THRESHOLD, L1_UNLOCK_FORCE_THRESHOLD,
         HEAVY_MASS_WEIGHT, JITTER_KILL_FILTER, (long)L2_UPPER_WALL, (long)L2_LOWER_WALL, L2_UNLOCK_FORCE_THRESHOLD,
         K_STIFF_WALL, (long)L3_UPPER_WALL, (long)L3_LOWER_WALL, L3_UNLOCK_FORCE_THRESHOLD, trueAngle);
}

static void runCommand(const std::string& c) {
  if (c.rfind("#HOLD ", 0) == 0) {
    // hold at a firmware position: convert using the current offset between the knob and the firmware's zero
    double target = atof(c.c_str() + 6);
    double offset = trueAngle - (double)as5600.getCumulativePosition(false);
    holdAt = target + offset; held = true;
  } else if (c == "#RELEASE") { held = false; }
  else if (c == "#STATE") { printState(); }
  else if (c == "#BUTTON") { buttonDown = true; loop(); buttonDown = false; }
  else if (c.rfind("#RAW ", 0) == 0) {
    std::lock_guard<std::mutex> g(mtx);
    for (char ch : c.substr(5)) rx.push_back(ch); // no '\n': half a line
  }
  else if (c == "#PORTCLOSE") { hostOpen = false; }
  else if (c == "#PORTOPEN") { hostOpen = true; }
  else if (c == "#QUIT") { running = false; }
}

int main() {
#ifdef _WIN32
  timeBeginPeriod(1);
#endif
  setvbuf(stdout, nullptr, _IOFBF, 1 << 16);
  std::thread(readStdin).detach();
  setup();
  fflush(stdout);
  auto last = std::chrono::steady_clock::now();
  while (running) {
    std::deque<std::string> todo;
    { std::lock_guard<std::mutex> g(mtx); todo.swap(commands); }
    for (auto& c : todo) runCommand(c);

    auto now = std::chrono::steady_clock::now();
    stepKnob(std::chrono::duration<double>(now - last).count());
    last = now;

    loop();
    fflush(stdout);
    std::this_thread::sleep_for(std::chrono::milliseconds(1));
  }
  return 0;
}
