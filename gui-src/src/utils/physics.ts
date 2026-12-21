/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Newton1Params, Newton2Params, Newton3Params } from "../types";

/**
 * Browser copy of the force laws in HapticFirmware/HapticFirmware.ino.
 *
 * Each step function is a line-by-line port of one "EXECUTION ENGINE" block
 * in the firmware's loop(): same state numbers, same fixed limits, same
 * integer truncation. Keep the two in step: if the firmware changes, change
 * this file the same way.
 */

// Fixed values hard-coded in the firmware (not sent over serial)
export const SAMPLING_TIME_MS = 10; // Sampling_time
export const L1_MAX_SPEED = 70; // Law 1 push while holding at a wall
export const L2_MAX_FORCE = 75; // Law 2 drag cap
export const L2_WALL_HOLD = 35; // Law 2 push while holding at a wall
export const L3_MAX_FORCE = 140; // Law 3 wall cap
export const L3_WALL_OFFSET = 45; // Law 3 base push as soon as a wall is touched
export const CYTRON_MAX_PWM = 255; // CytronMD::setSpeed() limits its input to ±255

// Safe ranges the firmware clamps every received setting to ("SAFE RANGES" in the .ino).
// The Teacher panel uses the same limits.
export const L1_MAX_CRUISE = L1_MAX_SPEED; // cruise speed is capped at the wall push
export const MAX_RESOLUTION_DIVIDER = 1000;
export const MAX_THRESHOLD = 100000;
export const MAX_MASS_WEIGHT = 100;
export const MAX_JITTER_FILTER = 0.999;
export const MAX_STIFFNESS = 10;

export type LawNumber = 1 | 2 | 3;

/** Firmware runtime variables that persist between samples. */
export interface FirmwareState {
  systemState: number;
  lastPosition: number; // last_position
  smoothVelocity: number; // ultra_smooth_velocity, in ticks per 10 ms sample
}

export interface FirmwareStep {
  motorCommand: number; // value passed to motor1.setSpeed()
  uncapped: number; // the same value before the law's constrain() limit
}

/** State right after the firmware receives a W1/W2/W3 line (position is reset to 0). */
export function firmwareReset(law: LawNumber): FirmwareState {
  return {
    systemState: law === 3 ? 1 : 2,
    lastPosition: 0,
    smoothVelocity: 0,
  };
}

const constrain = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
// Values the firmware parses with String::toInt()
const toInt = (v: number) => Math.trunc(v);
// The firmware's ClampDouble: NaN becomes the lower limit
const clampFloat = (v: number, lo: number, hi: number) => (v >= lo ? Math.min(hi, v) : lo);

/** Law 1: constant cruise. Mutates `s`. `rawPos` is the encoder's cumulative position. */
export function stepLaw1(s: FirmwareState, rawPos: number, p: Newton1Params): FirmwareStep {
  const divider = constrain(toInt(p.RESOLUTION_DIVIDER) || 1, 1, MAX_RESOLUTION_DIVIDER);
  const cruise = constrain(toInt(p.FIXED_CRUISE_SPEED), 0, L1_MAX_CRUISE);
  const upper = toInt(p.UPPER_WALL);
  const lower = toInt(p.LOWER_WALL);
  const distance = constrain(toInt(p.DISTANCE_THRESHOLD), 0, MAX_THRESHOLD);
  const deadband = constrain(toInt(p.DEADBAND_THRESHOLD), 0, MAX_THRESHOLD);
  const unlock = constrain(toInt(p.UNLOCK_FORCE_THRESHOLD), 0, MAX_THRESHOLD);

  const current = Math.trunc(Math.round(rawPos) / divider);
  const rawDiff = current - s.lastPosition;
  if (Math.abs(rawDiff) >= deadband) s.lastPosition = current;

  let cmd = 0;
  switch (s.systemState) {
    case 2:
      if (current >= distance) s.systemState = 3;
      else if (current <= -distance) s.systemState = 5;
      break;
    case 3:
      cmd = cruise;
      if (current >= upper) s.systemState = 4;
      break;
    case 4:
      cmd = L1_MAX_SPEED;
      if (rawDiff < -unlock) { s.lastPosition = current; s.systemState = 5; }
      break;
    case 5:
      cmd = -cruise;
      if (current <= lower) s.systemState = 6;
      break;
    case 6:
      cmd = -L1_MAX_SPEED;
      if (rawDiff > unlock) { s.lastPosition = current; s.systemState = 3; }
      break;
  }
  return { motorCommand: constrain(cmd, -CYTRON_MAX_PWM, CYTRON_MAX_PWM), uncapped: cmd };
}

/** Law 2: velocity drag ("heavy mass"). Mutates `s`. */
export function stepLaw2(s: FirmwareState, rawPos: number, p: Newton2Params): FirmwareStep {
  const mass = clampFloat(p.K_reaction, 0, MAX_MASS_WEIGHT); // sent as HEAVY_MASS_WEIGHT
  const filter = clampFloat(p.JITTER_KILL_FILTER, 0, MAX_JITTER_FILTER);
  const upper = toInt(p.UPPER_WALL);
  const lower = toInt(p.LOWER_WALL);
  const unlock = constrain(toInt(p.UNLOCK_FORCE_THRESHOLD), 0, MAX_THRESHOLD);

  const current = Math.round(rawPos);
  const rawDiff = current - s.lastPosition;
  s.lastPosition = current;
  s.smoothVelocity = s.smoothVelocity * filter + rawDiff * (1.0 - filter);

  let cmd = 0;
  let uncapped = 0;
  switch (s.systemState) {
    case 2:
      uncapped = Math.trunc(-1.0 * s.smoothVelocity * mass);
      cmd = constrain(uncapped, -L2_MAX_FORCE, L2_MAX_FORCE);
      if (current >= upper) s.systemState = 3;
      else if (current <= lower) s.systemState = 4;
      break;
    case 3:
      cmd = uncapped = L2_WALL_HOLD;
      if (rawDiff < -unlock) { s.smoothVelocity = 0; s.systemState = 2; }
      break;
    case 4:
      cmd = uncapped = -L2_WALL_HOLD;
      if (rawDiff > unlock) { s.smoothVelocity = 0; s.systemState = 2; }
      break;
  }
  return { motorCommand: cmd, uncapped };
}

/** Law 3: stiff walls. Mutates `s`. */
export function stepLaw3(s: FirmwareState, rawPos: number, p: Newton3Params): FirmwareStep {
  const k = clampFloat(p.K_STIFF_WALL, 0, MAX_STIFFNESS);
  const upper = toInt(p.UPPER_WALL);
  const lower = toInt(p.LOWER_WALL);
  // UNLOCK_FORCE_THRESHOLD is sent in the W3 line but unused: a spring wall has nothing to unlock

  const current = Math.round(rawPos);
  s.lastPosition = current;

  let cmd = 0;
  let uncapped = 0;
  if (s.systemState === 1) {
    if (current > lower && current < upper) {
      cmd = 0;
    } else if (current >= upper) {
      const penetration = current - upper;
      uncapped = Math.trunc(-L3_WALL_OFFSET - penetration * k);
      cmd = constrain(uncapped, -L3_MAX_FORCE, L3_MAX_FORCE);
    } else if (current <= lower) {
      const penetration = current - lower;
      uncapped = Math.trunc(L3_WALL_OFFSET - penetration * k);
      cmd = constrain(uncapped, -L3_MAX_FORCE, L3_MAX_FORCE);
    }
  }
  return { motorCommand: cmd, uncapped };
}

export function stepFirmware(
  law: LawNumber,
  s: FirmwareState,
  rawPos: number,
  params: { newton1: Newton1Params; newton2: Newton2Params; newton3: Newton3Params }
): FirmwareStep {
  if (law === 1) return stepLaw1(s, rawPos, params.newton1);
  if (law === 2) return stepLaw2(s, rawPos, params.newton2);
  return stepLaw3(s, rawPos, params.newton3);
}

/**
 * Simulated motor + knob, used only when no hardware is connected.
 * Not part of the firmware: a first-order model where the knob's speed
 * settles toward PLANT_GAIN × motor command. With MOTOR_DIRECTION = 1 a
 * positive command moves the position up (Law 3's negative push at the
 * upper wall is what pushes the knob back inside).
 * The knob stops at mechanical end stops at `min` and `max`.
 */
export const PLANT_GAIN = 25; // ticks per second per PWM unit
export const PLANT_TAU = 0.08; // seconds

export function stepPlant(
  pos: number,
  vel: number,
  motorCommand: number,
  dt: number,
  min: number,
  max: number
): { pos: number; vel: number } {
  const targetVel = PLANT_GAIN * motorCommand;
  let nextVel = vel + (targetVel - vel) * Math.min(1, dt / PLANT_TAU);
  let nextPos = pos + nextVel * dt;
  if (nextPos >= max) { nextPos = max; nextVel = Math.min(0, nextVel); }
  if (nextPos <= min) { nextPos = min; nextVel = Math.max(0, nextVel); }
  return { pos: nextPos, vel: nextVel };
}

/** Knob travel the simulator allows: the law's walls plus 15% on each side. */
export function simTravelRange(
  law: LawNumber | null,
  params: { newton1: Newton1Params; newton2: Newton2Params; newton3: Newton3Params }
): [number, number] {
  let lo: number;
  let hi: number;
  if (law === 1) {
    const d = toInt(params.newton1.RESOLUTION_DIVIDER) || 1;
    lo = params.newton1.LOWER_WALL * d;
    hi = params.newton1.UPPER_WALL * d;
  } else if (law === 2) {
    lo = params.newton2.LOWER_WALL;
    hi = params.newton2.UPPER_WALL;
  } else if (law === 3) {
    lo = params.newton3.LOWER_WALL;
    hi = params.newton3.UPPER_WALL;
  } else {
    return [-4096, 4096];
  }
  if (lo > hi) [lo, hi] = [hi, lo];
  const margin = Math.max(50, (hi - lo) * 0.15);
  return [Math.round(Math.min(lo, 0) - margin), Math.round(Math.max(hi, 0) + margin)];
}

/**
 * Handle wrapping of 12-bit magnetic encoder values (0-4095)
 * Returns the delta in continuous ticks.
 */
export function getPositionDelta(rawNow: number, rawPrev: number): number {
  let delta = rawNow - rawPrev;
  if (delta > 2048) delta -= 4096;
  else if (delta < -2048) delta += 4096;
  return delta;
}
