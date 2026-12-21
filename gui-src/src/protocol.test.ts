/**
 * The serial lines the app sends and reads, in the exact format HapticFirmware.ino expects.
 * Run with: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { RELEASE_PACKET, lawPacket, parseTelemetryLine } from "./protocol";
import { NEWTON1_DEFAULTS, NEWTON2_DEFAULTS, NEWTON3_DEFAULTS } from "./defaults";

const defaults = { newton1: NEWTON1_DEFAULTS, newton2: NEWTON2_DEFAULTS, newton3: NEWTON3_DEFAULTS };

test("law lines carry the settings in the firmware's field order", () => {
  assert.equal(lawPacket(1, defaults), "W1,70,230,-480,10,5,3,4\n");
  assert.equal(lawPacket(2, defaults), "W2,6,0.97,5000,-5000,35\n");
  assert.equal(lawPacket(3, defaults), "W3,0.55,500,-500,8\n");
  assert.equal(lawPacket(2, { ...defaults, newton2: { ...NEWTON2_DEFAULTS, K_reaction: 0.035 } }), "W2,0.035,0.97,5000,-5000,35\n");
});

test("the release line is Law 3 with no stiffness and unreachable walls", () => {
  assert.equal(RELEASE_PACKET, "W3,0,2000000000,-2000000000,8\n");
});

test("telemetry lines are parsed; status lines are not telemetry", () => {
  assert.deepEqual(parseTelemetryLine("Position:1234,ActiveLaw:3,MotorPWM:-45,Millis:51200"),
    { position: 1234, activeLaw: 3, motorPWM: -45, millis: 51200 });
  assert.deepEqual(parseTelemetryLine("Position:-7,ActiveLaw:1,MotorPWM:70"), // older firmware: no Millis
    { position: -7, activeLaw: 1, motorPWM: 70, millis: undefined });
  assert.deepEqual(parseTelemetryLine("-250"), { position: -250 }); // oldest firmware: position only
  assert.equal(parseTelemetryLine("[SYSTEM ARMED] Active Physics Law Focus Mode: 3"), null);
  assert.equal(parseTelemetryLine("Encoder Missing!"), null);
  assert.equal(parseTelemetryLine("ActiveLaw:3,MotorPWM:0"), null); // no position
});
