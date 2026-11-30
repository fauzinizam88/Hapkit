/**
 * Default settings for each law: the values in the firmware's MASTER TUNING PANEL
 * (HapticFirmware/HapticFirmware.ino). Used at start-up and by "Reset to firmware defaults".
 */
import { Newton1Params, Newton2Params, Newton3Params } from "./types";

export const NEWTON1_DEFAULTS: Newton1Params = {
  FIXED_CRUISE_SPEED: 70,
  UPPER_WALL: 230,
  LOWER_WALL: -480,
  RESOLUTION_DIVIDER: 10,
  UNLOCK_FORCE_THRESHOLD: 4,
  DISTANCE_THRESHOLD: 5,
  DEADBAND_THRESHOLD: 3,
};

export const NEWTON2_DEFAULTS: Newton2Params = {
  K_reaction: 6, // HEAVY_MASS_WEIGHT; Heavy is the default on boot
  UPPER_WALL: 5000,
  LOWER_WALL: -5000,
  JITTER_KILL_FILTER: 0.97,
  UNLOCK_FORCE_THRESHOLD: 35,
};

export const NEWTON3_DEFAULTS: Newton3Params = {
  K_STIFF_WALL: 0.55,
  UPPER_WALL: 500,
  LOWER_WALL: -500,
  UNLOCK_FORCE_THRESHOLD: 8,
};
