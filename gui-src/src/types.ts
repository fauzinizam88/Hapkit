/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export enum ActiveTab {
  NEWTON_1 = "newton1",
  NEWTON_2 = "newton2",
  NEWTON_3 = "newton3",
}

export interface Newton1Params {
  FIXED_CRUISE_SPEED: number; // default 70
  UPPER_WALL: number; // default 230 (in divided units)
  LOWER_WALL: number; // default -480 (in divided units)
  RESOLUTION_DIVIDER: number; // default 10
  UNLOCK_FORCE_THRESHOLD: number; // default 4
  DISTANCE_THRESHOLD: number; // default 5
  DEADBAND_THRESHOLD: number; // default 3
}

export interface Newton2Params {
  K_reaction: number; // sent as firmware HEAVY_MASS_WEIGHT, default 6
  UPPER_WALL: number; // default 5000
  LOWER_WALL: number; // default -5000
  JITTER_KILL_FILTER: number; // default 0.97
  UNLOCK_FORCE_THRESHOLD: number; // default 35
}

export interface Newton3Params {
  K_STIFF_WALL: number; // default 0.55
  UPPER_WALL: number; // default 500
  LOWER_WALL: number; // default -500
  UNLOCK_FORCE_THRESHOLD: number; // default 8
}

/** One point of the graph sheet's history (one per 20 ms loop tick). */
export interface HapticTelemetry {
  timestamp: number; // Date.now() ms
  unwrappedPos: number; // encoder ticks, continuous
  velocity: number; // ticks/s
  appliedForce: number; // motor command applied, signed PWM
  reactionForce: number; // Law 3: the wall's push on the object (signed PWM); 0 in other laws
}

export interface SerialPortWrapper {
  port: any | null;
  reader: any | null;
  writer: any | null;
  connected: boolean;
}
