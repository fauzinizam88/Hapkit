/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export enum ActiveTab {
  NEWTON_1 = "newton1",
  NEWTON_2 = "newton2",
  NEWTON_3 = "newton3",
  HARDWARE = "hardware",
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

export interface HapticTelemetry {
  timestamp: number; // Relative ms
  rawEncoder: number; // 0 to 4095
  unwrappedPos: number; // continuous count
  velocity: number; // count/s or count/ms
  acceleration: number; // count/s^2
  calculatedForce: number; // Theoretical force (-200 to 200 equivalent)
  appliedForce: number; // Actual applied PWM force (capped at 200)
  actionForce: number; // User side
  reactionForce: number; // Wall side
  theoreticalForce: number; // Perfect physics value
}

export interface SerialPortWrapper {
  port: any | null;
  reader: any | null;
  writer: any | null;
  connected: boolean;
  portInfo: string;
}

// Global browser declaration for Web Serial API
declare global {
  interface Window {
    serial: any;
  }
}
