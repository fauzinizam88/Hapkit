/**
 * Checks that the simulator's force laws behave like HapticFirmware.ino.
 * Run with: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { firmwareReset, stepFirmware, stepPlant, simTravelRange, LawNumber } from "./physics";

// Firmware MASTER TUNING PANEL defaults
const params = {
  newton1: { FIXED_CRUISE_SPEED: 70, UPPER_WALL: 230, LOWER_WALL: -480, RESOLUTION_DIVIDER: 10, UNLOCK_FORCE_THRESHOLD: 4, DISTANCE_THRESHOLD: 5, DEADBAND_THRESHOLD: 3 },
  newton2: { K_reaction: 6, UPPER_WALL: 5000, LOWER_WALL: -5000, JITTER_KILL_FILTER: 0.97, UNLOCK_FORCE_THRESHOLD: 35 },
  newton3: { K_STIFF_WALL: 0.55, UPPER_WALL: 500, LOWER_WALL: -500, UNLOCK_FORCE_THRESHOLD: 8 },
};
const dt = 0.01; // one firmware sample

/** A simulated knob: `hand()` moves it by hand for one sample, `free()` lets the motor move it. */
function sim(law: LawNumber) {
  const [min, max] = simTravelRange(law, params);
  const s = firmwareReset(law);
  let pos = 0, vel = 0, cmd = 0, uncapped = 0;
  return {
    s, min, max,
    get pos() { return pos; }, get vel() { return vel; }, get cmd() { return cmd; }, get uncapped() { return uncapped; },
    hand(p: number) {
      vel = (p - pos) / dt;
      pos = p;
      ({ motorCommand: cmd, uncapped } = stepFirmware(law, s, pos, params));
    },
    free(n = 1) {
      for (let i = 0; i < n; i++) {
        ({ motorCommand: cmd, uncapped } = stepFirmware(law, s, pos, params));
        ({ pos, vel } = stepPlant(pos, vel, cmd, dt, min, max));
      }
    },
  };
}

test("Law 1: rests, cruises after a push, holds at the wall, unlocks on a fast pull", () => {
  const k = sim(1);
  k.free(50);
  assert.equal(k.s.systemState, 2, "waits for a push");
  assert.equal(k.pos, 0);

  for (let p = 0; p <= 80; p += 10) k.hand(p); // 8 divided units > DISTANCE_THRESHOLD 5
  assert.equal(k.s.systemState, 3, "push starts cruise up");

  let t = 0;
  while (k.s.systemState === 3 && t < 2000) { k.free(); t++; }
  assert.equal(k.s.systemState, 4, "reaches upper wall");
  assert.ok(k.pos >= 2300);

  k.free(100);
  assert.equal(k.cmd, 70, "holds at L1_MAX_SPEED");
  assert.equal(k.pos, k.max, "rests on the end stop");

  for (let i = 0; i < 5; i++) k.hand(k.pos - 20); // 2 units per sample: inside the deadband
  assert.equal(k.s.systemState, 4, "slow pull does not unlock");

  for (let i = 0; i < 3; i++) k.hand(k.pos - 100); // 10 units per sample > UNLOCK 4
  assert.equal(k.s.systemState, 5, "fast pull starts cruise down");

  t = 0;
  while (k.s.systemState === 5 && t < 3000) { k.free(); t++; }
  assert.equal(k.s.systemState, 6, "reaches lower wall");
  assert.ok(k.pos <= -4800);
});

test("Law 2: drag is -v_filtered x mass, capped at 75, and walls hold at 35", () => {
  const k = sim(2);
  for (let i = 0; i < 50; i++) k.hand(k.pos + 15);
  const expected = Math.max(-75, Math.min(75, Math.trunc(-k.s.smoothVelocity * 6)));
  assert.equal(k.cmd, expected);
  assert.ok(k.cmd < 0, "opposes motion");

  for (let i = 0; i < 100; i++) k.hand(k.pos + 40);
  assert.equal(k.cmd, -75, "capped at L2_MAX_FORCE");
  assert.ok(k.uncapped < -75);

  k.free(300);
  assert.ok(Math.abs(k.vel) < 5, "released knob settles");
  assert.ok(Math.abs(k.cmd) <= 1);

  while (k.pos < 5000) k.hand(Math.min(k.max, k.pos + 20));
  k.free(1);
  assert.equal(k.s.systemState, 3, "past upper wall");
  assert.equal(k.cmd, 35, "holds at L2 wall push");

  k.free(100);
  for (let i = 0; i < 3; i++) k.hand(k.pos - 50); // 50 ticks per sample > UNLOCK 35
  assert.equal(k.s.systemState, 2, "fast pull back unlocks");
});

test("Law 3: no force between walls, spring force past them, capped at 140", () => {
  const k = sim(3);
  for (let p = 0; p <= 200; p += 20) k.hand(p);
  assert.equal(k.cmd, 0);

  for (let p = 200; p <= 600; p += 20) k.hand(p);
  assert.equal(k.cmd, Math.trunc(-45 - 100 * 0.55), "upper wall at 100 penetration");

  k.hand(k.max);
  assert.ok(Math.abs(k.cmd) <= 140);

  k.free(100);
  assert.ok(k.pos < 500, "released knob is pushed back inside");
  assert.equal(k.cmd, 0);

  const lo = sim(3);
  for (let p = 0; p >= -600; p -= 20) lo.hand(p);
  assert.equal(lo.cmd, Math.trunc(45 + 100 * 0.55), "lower wall pushes up");
});

test("settings out of range are clamped like the firmware does", () => {
  // Law 1: cruise above the cap runs at L1_MAX_SPEED (70), not 255
  const s1 = firmwareReset(1);
  const fast = { ...params, newton1: { ...params.newton1, FIXED_CRUISE_SPEED: 255 } };
  stepFirmware(1, s1, 100, fast); // past DISTANCE_THRESHOLD: starts cruising
  assert.equal(s1.systemState, 3);
  assert.equal(stepFirmware(1, s1, 100, fast).motorCommand, 70);

  // Law 2: a negative mass gives no force (instead of a push that speeds the knob up)
  const s2 = firmwareReset(2);
  const negative = { ...params, newton2: { ...params.newton2, K_reaction: -6 } };
  for (let p = 0; p <= 600; p += 30) assert.ok(stepFirmware(2, s2, p, negative).uncapped === 0, `no force at ${p}`); // === : -0 counts

  // Law 2: a filter of 1 or more is held at 0.999, so the speed estimate still decays
  const s2b = firmwareReset(2);
  const sticky = { ...params, newton2: { ...params.newton2, JITTER_KILL_FILTER: 1.5 } };
  stepFirmware(2, s2b, 100, sticky);
  assert.ok(Math.abs(s2b.smoothVelocity - 0.1) < 1e-9, "100 ticks x (1 - 0.999)");

  // Law 3: negative or NaN stiffness is 0: only the 45 base push at the wall
  for (const k of [-1, NaN]) {
    const s3 = firmwareReset(3);
    const r = stepFirmware(3, s3, 900, { ...params, newton3: { ...params.newton3, K_STIFF_WALL: k } });
    assert.equal(r.motorCommand, -45);
  }
});

test("Law 3 force saturates at L3_MAX_FORCE", () => {
  const s = firmwareReset(3);
  const r = stepFirmware(3, s, 500 + 400, { ...params, newton3: { ...params.newton3, K_STIFF_WALL: 1 } });
  assert.equal(r.uncapped, -445);
  assert.equal(r.motorCommand, -140);
});
