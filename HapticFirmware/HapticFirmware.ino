#include "AS5600.h"
#include "CytronMotorDriver.h"

#define ever (;;)

AS5600 as5600;   
CytronMD motor1(PWM_PWM, 5, 6);

// ====================================================================
// HARDWARE & SYSTEM ROUTING
// ====================================================================
const int MOTOR_DIRECTION = 1; 
const int BUTTON_PIN = 3;    
bool lastButtonState = HIGH;

// --- SYSTEM RUNTIME VARIABLES ---
int activeLaw = 3; // Defaults to 3rd Law as a baseline
int systemState = 0;
int32_t last_position = 0;
int Sampling_time = 10; 
uint32_t lastPrint = 0;
uint32_t lastTime = 0;

// ====================================================================
// MASTER TUNING PANEL (Adjust Motor Limits & Sensation Here)
// ====================================================================

// --- LAW 1: CONSTANT CRUISE ENGINE ---
int FIXED_CRUISE_SPEED = 70;
int L1_MAX_SPEED = 70;              // Safety limit for law 1 boundary walls
int RESOLUTION_DIVIDER = 10;
int DISTANCE_THRESHOLD = 5;
int DEADBAND_THRESHOLD = 3;
int L1_UNLOCK_FORCE_THRESHOLD = 4;
int32_t L1_UPPER_WALL = 230;
int32_t L1_LOWER_WALL = -480;

// --- LAW 2: HEAVY INERTIA ENGINE ---
double HEAVY_MASS_WEIGHT = 6;
double JITTER_KILL_FILTER = 0.97;
int L2_MAX_FORCE = 75;              // Maximum drag resistance (Old hardcoded 75 limit)
int L2_UNLOCK_FORCE_THRESHOLD = 35;
int32_t L2_UPPER_WALL = 5000;
int32_t L2_LOWER_WALL = -5000;
double ultra_smooth_velocity = 0;

// --- LAW 3: STIFF WALL/DETENT ENGINE ---
double K_STIFF_WALL = 0.55;
int L3_MAX_FORCE = 140;             // Absolute maximum wall pushing power
int L3_UNLOCK_FORCE_THRESHOLD = 8;  // Received in the W3 line but unused: a spring wall has nothing to unlock
int32_t L3_UPPER_WALL = 500;
int32_t L3_LOWER_WALL = -500;

// ====================================================================
// SAFE RANGES FOR SETTINGS RECEIVED OVER SERIAL
// Every W1/W2/W3 value is clamped to these before it is used, so a bad
// line can never make the motor push harder or run away. The app's
// Teacher panel uses the same limits (gui-src/src/utils/physics.ts).
// ====================================================================
const int     MAX_RESOLUTION_DIVIDER = 1000;
const int     MAX_THRESHOLD = 100000;   // distance, deadband and unlock thresholds
const double  MAX_MASS_WEIGHT = 100;
const double  MAX_JITTER_FILTER = 0.999; // 1 or more would stop the speed estimate from ever decaying
const double  MAX_STIFFNESS = 10;
// Cruise speed is capped at L1_MAX_SPEED.

// Incoming command line, read without blocking the control loop
const int LINE_MAX = 96;                // longest valid line is about 60 characters
char lineBuf[LINE_MAX];
int lineLen = 0;
bool lineTooLong = false;

void StatusPrompt();
void HandleCommand(String command);

long ClampLong(long v, long lo, long hi) { return v < lo ? lo : (v > hi ? hi : v); }
double ClampDouble(double v, double lo, double hi) {
  if (!(v >= lo)) return lo;            // also catches NaN ("nan" parses as NaN)
  return v > hi ? hi : v;
}

void setup(){
  while(!Serial);
  Serial.begin(115200);
  Wire.begin();
  Wire.setClock(400000); 

  pinMode(BUTTON_PIN, INPUT_PULLUP);
  
  as5600.begin();  
  as5600.setDirection(AS5600_COUNTERCLOCK_WISE);  
  as5600.setPowerMode(0);
  
  if (as5600.isConnected() < 1) {
    for ever { Serial.println("Encoder Missing!"); delay(2000); }
  }

  motor1.setSpeed(0); 
  systemState = 0;
  StatusPrompt();
}

void loop() {
  // 0. HOST WATCHDOG
  // The USB serial reports "connected" only while the app holds the port open
  // (DTR raised). If the app quits, crashes or closes the port, nobody is
  // watching the device: let go of the motor and park the law (state 0 gives
  // no force in any law) until the next W1/W2/W3 line arrives.
  if (!Serial) {
    motor1.setSpeed(0);
    systemState = 0;
    lineLen = 0; lineTooLong = false;   // drop any half-received line
    return;
  }

  // 1. HARDWARE RESET BUTTON HANDLER
  bool currentButtonState = digitalRead(BUTTON_PIN);
  bool buttonPressed = (currentButtonState == LOW && lastButtonState == HIGH);
  if(buttonPressed) delay(50); 
  lastButtonState = currentButtonState;

  if (buttonPressed) {
    motor1.setSpeed(0);
    as5600.resetPosition();
    last_position = 0;
    ultra_smooth_velocity = 0;
    // Re-arm the running law from its first state. Laws 1 and 2 start in
    // state 2 (state 1 is only handled by Law 3, so it used to park them).
    systemState = (activeLaw == 3) ? 1 : 2;
    StatusPrompt();
  }

  // 2. INCOMING SERIAL PARSER (Listens to the Dashboard Tab Sync strings)
  // Collects bytes as they arrive and handles a line once its '\n' is in.
  // (Serial.readStringUntil would wait up to 1 s for the rest of a line,
  // and the motor would keep its last command with no control loop.)
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n') {
      if (!lineTooLong) { lineBuf[lineLen] = '\0'; HandleCommand(String(lineBuf)); }
      lineLen = 0; lineTooLong = false;
    } else if (lineLen < LINE_MAX - 1) {
      lineBuf[lineLen++] = c;
    } else {
      lineTooLong = true;               // not a valid command: drop the whole line
    }
  }

  // 3. EXECUTE TARGET PHYSICS ENGINE
  if (millis() - lastTime >= (uint32_t)Sampling_time) {
    lastTime = millis();
    int motor_command = 0;

    // --- LAW 1 EXECUTION ENGINE ---
    if (activeLaw == 1) {
      int32_t current_position = as5600.getCumulativePosition() / RESOLUTION_DIVIDER;
      int32_t raw_diff = current_position - last_position;
      if (abs(raw_diff) >= DEADBAND_THRESHOLD) { last_position = current_position; }

      switch (systemState) {
        case 2:
          if (current_position >= DISTANCE_THRESHOLD) systemState = 3;
          else if (current_position <= -DISTANCE_THRESHOLD) systemState = 5;
          break;
        case 3:
          motor_command = FIXED_CRUISE_SPEED;
          if (current_position >= L1_UPPER_WALL) systemState = 4;
          break;
        case 4:
          motor_command = L1_MAX_SPEED;
          if (raw_diff < -L1_UNLOCK_FORCE_THRESHOLD) { last_position = current_position; systemState = 5; }
          break;
        case 5:
          motor_command = -FIXED_CRUISE_SPEED;
          if (current_position <= L1_LOWER_WALL) systemState = 6;
          break;
        case 6:
          motor_command = -L1_MAX_SPEED;
          if (raw_diff > L1_UNLOCK_FORCE_THRESHOLD) { last_position = current_position; systemState = 3; }
          break;
      }
    }
    
    // --- LAW 2 EXECUTION ENGINE ---
    else if (activeLaw == 2) {
      int32_t current_position = as5600.getCumulativePosition();
      int32_t raw_diff = current_position - last_position;
      last_position = current_position;
      ultra_smooth_velocity = (ultra_smooth_velocity * JITTER_KILL_FILTER) + ((double)raw_diff * (1.0 - JITTER_KILL_FILTER));

      switch (systemState) {
        case 2:
          motor_command = (int)(-1.0 * ultra_smooth_velocity * HEAVY_MASS_WEIGHT);
          motor_command = constrain(motor_command, -L2_MAX_FORCE, L2_MAX_FORCE);
          if (current_position >= L2_UPPER_WALL) systemState = 3;
          else if (current_position <= L2_LOWER_WALL) systemState = 4;
          break;
        case 3:
          motor_command = 35;
          if (raw_diff < -L2_UNLOCK_FORCE_THRESHOLD) { ultra_smooth_velocity = 0; systemState = 2; }
          break;
        case 4:
          motor_command = -35;
          if (raw_diff > L2_UNLOCK_FORCE_THRESHOLD) { ultra_smooth_velocity = 0; systemState = 2; }
          break;
      }
    }
    
    // --- LAW 3 EXECUTION ENGINE ---
    else if (activeLaw == 3) {
      int32_t current_position = as5600.getCumulativePosition();
      last_position = current_position;

      if (systemState == 1) {
        if (current_position > L3_LOWER_WALL && current_position < L3_UPPER_WALL) {
          motor_command = 0;
        } else if (current_position >= L3_UPPER_WALL) {
          int32_t penetration = current_position - L3_UPPER_WALL;
          motor_command = constrain((int)(-45.0 - ((double)penetration * K_STIFF_WALL)), -L3_MAX_FORCE, L3_MAX_FORCE);
        } else if (current_position <= L3_LOWER_WALL) {
          int32_t penetration = current_position - L3_LOWER_WALL;
          motor_command = constrain((int)(45.0 - ((double)penetration * K_STIFF_WALL)), -L3_MAX_FORCE, L3_MAX_FORCE);
        }
      }
    }

    motor1.setSpeed(MOTOR_DIRECTION * motor_command);

    // 4. LIVE TELEMETRY LOGGING FEED
    if (millis() - lastPrint >= 100) {
      lastPrint = millis();
      Serial.print("Position:");
      Serial.print(as5600.getCumulativePosition());
      Serial.print(",ActiveLaw:");
      Serial.print(activeLaw);
      Serial.print(",MotorPWM:");
      Serial.print(motor_command);
      Serial.print(",Millis:");          // firmware time, so the app can compute speed
      Serial.println(lastPrint);         // without USB/browser timing jitter
    }
  }
}

// One line from the app. Values missing from the line keep their old value;
// every value is clamped to its safe range; a wall pair whose upper wall is
// not above its lower wall is ignored (the old walls stay).
void HandleCommand(String command) {
  command.trim();

  if (command.startsWith("W1")) {
    activeLaw = 1;
    systemState = 2; // Arm directly into active state
    // Expected Format: W1,ConstantVelocity,UpperWall,LowerWall,ResDiv,DistTh,Deadband,UnlockTh
    int idx1 = command.indexOf(','); int idx2 = command.indexOf(',', idx1+1);
    int idx3 = command.indexOf(',', idx2+1); int idx4 = command.indexOf(',', idx3+1);
    int idx5 = command.indexOf(',', idx4+1); int idx6 = command.indexOf(',', idx5+1);
    int idx7 = command.indexOf(',', idx6+1);
    int32_t upper = L1_UPPER_WALL, lower = L1_LOWER_WALL;

    if(idx1 != -1) FIXED_CRUISE_SPEED = ClampLong(command.substring(idx1+1, idx2).toInt(), 0, L1_MAX_SPEED);
    if(idx2 != -1) upper = command.substring(idx2+1, idx3).toInt();
    if(idx3 != -1) lower = command.substring(idx3+1, idx4).toInt();
    if(idx4 != -1) RESOLUTION_DIVIDER = ClampLong(command.substring(idx4+1, idx5).toInt(), 1, MAX_RESOLUTION_DIVIDER);
    if(idx5 != -1) DISTANCE_THRESHOLD = ClampLong(command.substring(idx5+1, idx6).toInt(), 0, MAX_THRESHOLD);
    if(idx6 != -1) DEADBAND_THRESHOLD = ClampLong(command.substring(idx6+1, idx7).toInt(), 0, MAX_THRESHOLD);
    if(idx7 != -1) L1_UNLOCK_FORCE_THRESHOLD = ClampLong(command.substring(idx7+1).toInt(), 0, MAX_THRESHOLD);
    if (upper > lower) { L1_UPPER_WALL = upper; L1_LOWER_WALL = lower; }
    as5600.resetPosition(); last_position = 0;
  }
  else if (command.startsWith("W2")) {
    activeLaw = 2;
    systemState = 2;
    // Expected Format: W2,MassWeight,JitterFilter,UpperWall,LowerWall,UnlockTh
    int idx1 = command.indexOf(','); int idx2 = command.indexOf(',', idx1+1);
    int idx3 = command.indexOf(',', idx2+1); int idx4 = command.indexOf(',', idx3+1);
    int idx5 = command.indexOf(',', idx4+1);
    int32_t upper = L2_UPPER_WALL, lower = L2_LOWER_WALL;

    // A negative mass would turn the drag into a push that speeds the knob up
    if(idx1 != -1) HEAVY_MASS_WEIGHT = ClampDouble(command.substring(idx1+1, idx2).toFloat(), 0, MAX_MASS_WEIGHT);
    if(idx2 != -1) JITTER_KILL_FILTER = ClampDouble(command.substring(idx2+1, idx3).toFloat(), 0, MAX_JITTER_FILTER);
    if(idx3 != -1) upper = command.substring(idx3+1, idx4).toInt();
    if(idx4 != -1) lower = command.substring(idx4+1, idx5).toInt();
    if(idx5 != -1) L2_UNLOCK_FORCE_THRESHOLD = ClampLong(command.substring(idx5+1).toInt(), 0, MAX_THRESHOLD);
    if (upper > lower) { L2_UPPER_WALL = upper; L2_LOWER_WALL = lower; }
    as5600.resetPosition(); last_position = 0; ultra_smooth_velocity = 0;
  }
  else if (command.startsWith("W3")) {
    activeLaw = 3;
    systemState = 1;
    // Expected Format: W3,Stiffness,UpperWall,LowerWall,UnlockTh
    int idx1 = command.indexOf(','); int idx2 = command.indexOf(',', idx1+1);
    int idx3 = command.indexOf(',', idx2+1); int idx4 = command.indexOf(',', idx3+1);
    int32_t upper = L3_UPPER_WALL, lower = L3_LOWER_WALL;

    // A negative stiffness would pull the knob into the wall
    if(idx1 != -1) K_STIFF_WALL = ClampDouble(command.substring(idx1+1, idx2).toFloat(), 0, MAX_STIFFNESS);
    if(idx2 != -1) upper = command.substring(idx2+1, idx3).toInt();
    if(idx3 != -1) lower = command.substring(idx3+1, idx4).toInt();
    if(idx4 != -1) L3_UNLOCK_FORCE_THRESHOLD = ClampLong(command.substring(idx4+1).toInt(), 0, MAX_THRESHOLD);
    if (upper > lower) { L3_UPPER_WALL = upper; L3_LOWER_WALL = lower; }
    as5600.resetPosition(); last_position = 0;
  }
  StatusPrompt();
}

void StatusPrompt() {
  Serial.print("[SYSTEM ARMED] Active Physics Law Focus Mode: ");
  Serial.println(activeLaw);
}