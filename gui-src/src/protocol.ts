/**
 * The serial protocol between the app and HapticFirmware/HapticFirmware.ino.
 * Keep it in step with the firmware's HandleCommand() and its telemetry print.
 *
 * App -> Hapkit: one line per law, which loads its settings and re-zeroes the position.
 *   W1,ConstantVelocity,UpperWall,LowerWall,ResDiv,DistTh,Deadband,UnlockTh
 *   W2,MassWeight,JitterFilter,UpperWall,LowerWall,UnlockTh
 *   W3,Stiffness,UpperWall,LowerWall,UnlockTh
 * Hapkit -> App, every 100 ms:
 *   Position:1234,ActiveLaw:3,MotorPWM:-45,Millis:51200
 */
import { Newton1Params, Newton2Params, Newton3Params } from "./types";

export type LawParams = { newton1: Newton1Params; newton2: Newton2Params; newton3: Newton3Params };

/**
 * The firmware has no stop command. To let go of the motor, send Law 3 with zero
 * stiffness and walls far beyond any reachable position: the firmware then
 * commands 0 everywhere. Uses only the existing W3 line.
 */
export const RELEASE_PACKET = "W3,0,2000000000,-2000000000,8\n";

/** The line that loads one law's settings into the firmware (ends in "\n"). */
export function lawPacket(law: 1 | 2 | 3, p: LawParams): string {
  if (law === 1) {
    const n = p.newton1;
    return `W1,${n.FIXED_CRUISE_SPEED},${n.UPPER_WALL},${n.LOWER_WALL},${n.RESOLUTION_DIVIDER},${n.DISTANCE_THRESHOLD},${n.DEADBAND_THRESHOLD},${n.UNLOCK_FORCE_THRESHOLD}\n`;
  }
  if (law === 2) {
    const n = p.newton2;
    return `W2,${n.K_reaction},${n.JITTER_KILL_FILTER},${n.UPPER_WALL},${n.LOWER_WALL},${n.UNLOCK_FORCE_THRESHOLD}\n`;
  }
  const n = p.newton3;
  return `W3,${n.K_STIFF_WALL},${n.UPPER_WALL},${n.LOWER_WALL},${n.UNLOCK_FORCE_THRESHOLD}\n`;
}

export type TelemetryFields = { position: number; activeLaw?: number; motorPWM?: number; millis?: number };

/**
 * Parse one line of firmware telemetry.
 * (Millis, the firmware's clock, was added later; older firmware omits it.)
 * A bare integer line is also accepted as a position, for older firmware.
 * Returns null for non-telemetry lines such as "[SYSTEM ARMED] ..." or "Encoder Missing!".
 */
export function parseTelemetryLine(line: string): TelemetryFields | null {
  if (/^-?\d+$/.test(line)) {
    return { position: parseInt(line, 10) };
  }
  let position: number | undefined;
  let activeLaw: number | undefined;
  let motorPWM: number | undefined;
  let millis: number | undefined;
  for (const part of line.split(",")) {
    const sep = part.indexOf(":");
    if (sep === -1) continue;
    const key = part.slice(0, sep).trim().toLowerCase();
    const val = parseInt(part.slice(sep + 1).trim(), 10);
    if (isNaN(val)) continue;
    if (key === "position") position = val;
    else if (key === "activelaw") activeLaw = val;
    else if (key === "motorpwm") motorPWM = val;
    else if (key === "millis") millis = val;
  }
  if (position === undefined) return null;
  return { position, activeLaw, motorPWM, millis };
}
