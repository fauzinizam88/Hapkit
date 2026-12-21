/**
 * End to end against the REAL firmware: HapticFirmware.ino (unchanged) is
 * compiled for this PC together with the real AS5600 and CytronMotorDriver
 * libraries, and runs behind a fake Web Serial port (see e2e/firmware/).
 * The app talks to it exactly as it would to the Arduino over USB.
 *
 * Needs Zig 0.13 to build the emulator (on PATH, or $ZIG, or downloaded
 * automatically on Windows). Skipped unless HAPKIT_FIRMWARE_E2E=1.
 */
import { test, expect, Page } from "@playwright/test";
import { ChildProcess, spawn } from "node:child_process";
import { liveCard, liveNumber, openApp, openTeacher, start, teacherPanel } from "./helpers";
// @ts-ignore - plain ESM build script
import { buildFirmwareEmulator } from "./firmware/build.mjs";

// Opt-in: building the emulator downloads two libraries (and Zig, if missing) and runs a compiler.
//   PowerShell:  $env:HAPKIT_FIRMWARE_E2E=1; npm run test:e2e:firmware
const ENABLED = !!process.env.HAPKIT_FIRMWARE_E2E;
let exe: string | null = null;
let buildError = ENABLED ? "" : "set HAPKIT_FIRMWARE_E2E=1 to run (see the top of this file)";
test.beforeAll(async () => {
  if (!ENABLED) return;
  test.setTimeout(600_000); // first run downloads the libraries (and Zig) and compiles
  try { exe = await buildFirmwareEmulator(); } catch (e: any) { buildError = String(e?.message ?? e); }
});
test.beforeEach(() => { test.skip(!exe, `firmware emulator not available: ${buildError}`); });

type FwState = {
  activeLaw: number; systemState: number; pos: number; pwm: number;
  cruise: number; l1Upper: number; l1Lower: number; divider: number; distance: number; deadband: number; l1Unlock: number;
  mass: number; filter: number; l2Upper: number; l2Lower: number; l2Unlock: number;
  k3: number; l3Upper: number; l3Lower: number; l3Unlock: number;
};

/** The emulated Hapkit: one firmware process per USB connection. */
class Hapkit {
  proc: ChildProcess | null = null;
  private stateWaiters: ((s: FwState) => void)[] = [];
  telemetry: { pos: number; law: number; pwm: number }[] = [];

  constructor(private page: Page, private opts: { noEncoder?: boolean } = {}) {}

  /** Wire the page's fake serial port to the firmware. Call before page.goto. */
  async attach() {
    await this.page.exposeFunction("__fwOpen", () => this.plugIn());
    await this.page.exposeFunction("__fwWrite", (text: string) => { this.proc?.stdin?.write(text); });
    await this.page.addInitScript(() => {
      const queue: Uint8Array[] = [];
      let wake: (() => void) | null = null;
      let ended = false;
      (window as any).__fwPush = (text: string) => { queue.push(new TextEncoder().encode(text)); wake?.(); };
      (window as any).__fwEnd = () => { ended = true; wake?.(); };
      const port = {
        open: async () => { await (window as any).__fwOpen(); },
        close: async () => {},
        readable: { getReader: () => ({
          read: async () => {
            while (!queue.length && !ended) await new Promise<void>((r) => { wake = r; });
            wake = null;
            return queue.length ? { value: queue.shift(), done: false } : { done: true };
          },
          cancel: async () => { ended = true; wake?.(); },
          releaseLock: () => {},
        }) },
        writable: { getWriter: () => ({
          write: async (b: Uint8Array) => { await (window as any).__fwWrite(new TextDecoder().decode(b)); },
          close: async () => {},
          releaseLock: () => {},
        }) },
      };
      Object.defineProperty(navigator, "serial", { value: { getPorts: async () => [port], requestPort: async () => port } });
    });
  }

  private plugIn() {
    this.proc = spawn(exe!, [], {
      stdio: ["pipe", "pipe", "inherit"],
      env: { ...process.env, ...(this.opts.noEncoder ? { HAPKIT_NO_ENCODER: "1" } : {}) },
    });
    let buf = "";
    this.proc.stdout!.on("data", (chunk: Buffer) => {
      buf += chunk.toString("utf8");
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl + 1);
        buf = buf.slice(nl + 1);
        if (line.startsWith("#STATE ")) { this.stateWaiters.shift()?.(JSON.parse(line.slice(7))); continue; }
        if (line.startsWith("#")) continue;
        const m = line.match(/^Position:(-?\d+),ActiveLaw:(\d+),MotorPWM:(-?\d+)/);
        if (m) this.telemetry.push({ pos: +m[1], law: +m[2], pwm: +m[3] });
        this.page.evaluate((t) => (window as any).__fwPush(t), line).catch(() => {});
      }
    });
  }

  private cmd(c: string) { this.proc!.stdin!.write(c + "\n"); }
  state(): Promise<FwState> {
    return new Promise((res) => { this.stateWaiters.push(res); this.cmd("#STATE"); });
  }
  hold(pos: number) { this.cmd(`#HOLD ${pos}`); }
  release() { this.cmd("#RELEASE"); }
  pressResetButton() { this.cmd("#BUTTON"); }
  /** A line straight to the firmware, as if the app had sent it. */
  sendLine(line: string) { this.cmd(line); }
  /** Bytes to the firmware without the closing newline. */
  sendPartial(text: string) { this.cmd(`#RAW ${text}`); }
  /** The app closes / reopens the port (Serial reads false / true on the board). */
  closePort() { this.cmd("#PORTCLOSE"); }
  openPort() { this.cmd("#PORTOPEN"); }
  /** Move the hand from `from` to `to` in `steps`, `ms` apart. */
  async push(from: number, to: number, steps: number, ms = 20) {
    for (let i = 0; i <= steps; i++) { this.hold(from + ((to - from) * i) / steps); await this.page.waitForTimeout(ms); }
  }
  async unplug() {
    this.proc?.stdin?.end();
    this.proc?.kill();
    await this.page.evaluate(() => (window as any).__fwEnd());
  }
  stop() { try { this.proc?.kill(); } catch {} }
}

async function connect(page: Page, hapkit: Hapkit) {
  await hapkit.attach();
  await openApp(page);
  await openTeacher(page);
  await teacherPanel(page).getByRole("button", { name: "Connect Hapkit" }).click();
  await expect(teacherPanel(page)).toContainText("Hapkit connected");
  await page.keyboard.press("Escape");
}

const RELEASED = { activeLaw: 3, k3: 0, l3Upper: 2_000_000_000, l3Lower: -2_000_000_000 };

test("on connect the firmware boots, gets released, and streams telemetry the app understands", async ({ page }) => {
  const hapkit = new Hapkit(page);
  try {
    await connect(page, hapkit);
    await openTeacher(page); // connect() closes the panel; the log is only reachable while it is open
    const log = teacherPanel(page).getByRole("log");
    await expect(log).toContainText("[SYSTEM ARMED] Active Physics Law Focus Mode: 3");
    await expect(log).toContainText("motor released on connect");
    await expect(log).toContainText(/Position:-?\d+,ActiveLaw:3,MotorPWM:0/);
    await expect.poll(async () => (await hapkit.state()).l3Upper).toBe(RELEASED.l3Upper);
    expect(await hapkit.state()).toMatchObject({ ...RELEASED, pwm: 0 }); // motor off until Start
    await expect.poll(() => hapkit.telemetry.length).toBeGreaterThan(5);
  } finally { hapkit.stop(); }
});

test("a missing angle sensor is reported to the user", async ({ page }) => {
  const hapkit = new Hapkit(page, { noEncoder: true });
  try {
    await connect(page, hapkit);
    await expect(page.getByRole("alert")).toContainText("Hapkit can't find its angle sensor");
    await openTeacher(page);
    await expect(teacherPanel(page)).toContainText("angle sensor not found");
    await expect(teacherPanel(page).getByRole("log")).toContainText("Encoder Missing!");
  } finally { hapkit.stop(); }
});

test("Law 1: settings arrive intact, a push starts the cruise, Stop really releases the motor", async ({ page }) => {
  const hapkit = new Hapkit(page);
  try {
    await connect(page, hapkit);
    await start(page);
    await expect.poll(async () => (await hapkit.state()).activeLaw).toBe(1);
    expect(await hapkit.state()).toMatchObject({
      systemState: 2, cruise: 70, l1Upper: 230, l1Lower: -480, divider: 10, distance: 5, deadband: 3, l1Unlock: 4, pwm: 0,
    });

    // a small push by hand (beyond 5 divided units = 50 ticks), then let go
    await hapkit.push(0, 120, 6);
    hapkit.release();
    await expect.poll(async () => (await hapkit.state()).systemState).toBe(3);
    expect((await hapkit.state()).pwm).toBe(70);
    await expect.poll(() => liveCard(page)).toContain("Motor pushing right");

    // the motor carries the knob to the right wall (230 x 10 ticks) and holds there
    await expect.poll(async () => (await hapkit.state()).systemState, { timeout: 20_000 }).toBe(4);
    const atWall = await hapkit.state();
    expect(atWall.pos).toBeGreaterThanOrEqual(2300);
    expect(atWall.pwm).toBe(70);

    // a fast pull back unlocks it and it cruises the other way
    await hapkit.push(atWall.pos, atWall.pos - 900, 3);
    hapkit.release();
    await expect.poll(async () => (await hapkit.state()).systemState).toBe(5);
    await expect.poll(() => liveCard(page)).toContain("Motor pushing left");

    // a teacher edit while running reaches the firmware
    await openTeacher(page);
    const cruise = page.getByLabel("Cruise speed");
    await cruise.fill("60"); await cruise.press("Tab");
    await expect.poll(async () => (await hapkit.state()).cruise).toBe(60);
    await page.keyboard.press("Escape");

    // Stop: the firmware runs Law 3 with no stiffness and unreachable walls -> no force anywhere
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expect.poll(async () => (await hapkit.state()).activeLaw).toBe(3);
    expect(await hapkit.state()).toMatchObject(RELEASED);
    for (const p of [6000, -6000, 0]) {
      hapkit.hold(p);
      await page.waitForTimeout(150);
      expect((await hapkit.state()).pwm, `motor must stay off at ${p}`).toBe(0);
    }
    hapkit.release();
  } finally { hapkit.stop(); }
});

test("Law 2: switching laws releases the motor; the crate's drag opposes the hand; Light reaches the firmware", async ({ page }) => {
  const hapkit = new Hapkit(page);
  try {
    await connect(page, hapkit);
    await start(page);
    await expect.poll(async () => (await hapkit.state()).activeLaw).toBe(1);

    await page.getByRole("button", { name: "2 Heavy things" }).click();
    await expect.poll(async () => (await hapkit.state()).l3Upper).toBe(RELEASED.l3Upper);
    expect((await hapkit.state()).activeLaw).toBe(3); // released, not running Law 2 yet

    await start(page);
    await expect.poll(async () => (await hapkit.state()).activeLaw).toBe(2);
    const s = await hapkit.state();
    expect(s).toMatchObject({ systemState: 2, l2Upper: 5000, l2Lower: -5000, l2Unlock: 35 });
    expect(s.mass).toBeCloseTo(6, 5);
    expect(s.filter).toBeCloseTo(0.97, 5);

    // drag to the right quickly: the motor must push left (negative), within the ±75 cap
    const pwms: number[] = [];
    for (let i = 0; i <= 30; i++) {
      hapkit.hold(i * 60);
      await page.waitForTimeout(20);
      if (i % 5 === 0) pwms.push((await hapkit.state()).pwm);
    }
    expect(Math.min(...pwms)).toBeLessThan(-10);
    expect(Math.min(...pwms)).toBeGreaterThanOrEqual(-75);
    expect(Math.max(...pwms)).toBeLessThanOrEqual(0);
    await expect.poll(() => liveCard(page)).toContain("The crate is pushing back");
    hapkit.release();

    await page.getByRole("button", { name: "Light", exact: true }).click();
    await expect.poll(async () => (await hapkit.state()).mass).toBeCloseTo(0.035, 5);
  } finally { hapkit.stop(); }
});

test("Law 3: pressing into the wall gives the firmware's spring force, shown as equal and opposite", async ({ page }) => {
  const hapkit = new Hapkit(page);
  try {
    await connect(page, hapkit);
    await page.getByRole("button", { name: "3 Push back" }).click();
    await start(page);
    await expect.poll(async () => (await hapkit.state()).k3).toBeCloseTo(0.55, 5);
    expect(await hapkit.state()).toMatchObject({ activeLaw: 3, systemState: 1, l3Upper: 500, l3Lower: -500, l3Unlock: 8 });

    await hapkit.push(0, 600, 10);
    await expect.poll(async () => (await hapkit.state()).pwm).toBe(Math.trunc(-45 - 100 * 0.55)); // -100
    await expect.poll(() => liveNumber(page, "Your push")).toBe(100);
    expect(await liveNumber(page, "Wall pushes back")).toBe(100);

    hapkit.release(); // the wall pushes the knob back inside, then lets go
    await expect.poll(async () => (await hapkit.state()).pwm).toBe(0);
    expect((await hapkit.state()).pos).toBeLessThan(500);
    await expect.poll(() => liveCard(page)).toContain("Free to move");
  } finally { hapkit.stop(); }
});

test("the reset button re-zeroes the knob and re-arms the running law", async ({ page }) => {
  const hapkit = new Hapkit(page);
  try {
    await connect(page, hapkit);
    await start(page);
    await expect.poll(async () => (await hapkit.state()).activeLaw).toBe(1);
    await hapkit.push(0, 120, 6); hapkit.release();
    await expect.poll(async () => (await hapkit.state()).systemState).toBe(3); // cruising

    hapkit.hold((await hapkit.state()).pos); // hold the knob still, then press the button
    hapkit.pressResetButton();
    await expect.poll(async () => (await hapkit.state()).systemState).toBe(2); // Law 1 waits for a push again
    expect(Math.abs((await hapkit.state()).pos)).toBeLessThan(20);

    await hapkit.push(0, 120, 6); hapkit.release(); // and a push still works afterwards
    await expect.poll(async () => (await hapkit.state()).pwm).toBe(70);
  } finally { hapkit.stop(); }
});

test("the speed number is steady while the cart cruises", async ({ page }) => {
  const hapkit = new Hapkit(page);
  try {
    await connect(page, hapkit);
    // a longer runway so the cruise lasts a few seconds (sent with Start)
    await openTeacher(page);
    const right = page.getByLabel("Right wall");
    await right.fill("760"); await right.press("Tab"); // 7600 ticks; the emulated end stop is ~8000
    await page.keyboard.press("Escape");
    await start(page);
    await expect.poll(async () => (await hapkit.state()).l1Upper).toBe(760);

    await hapkit.push(0, 120, 6); hapkit.release();
    await expect.poll(async () => (await hapkit.state()).systemState).toBe(3);
    await page.waitForTimeout(600); // let the motor reach cruising speed

    // sample the on-screen number while the firmware's own telemetry says it is still cruising
    const cruising = () => { const t = hapkit.telemetry[hapkit.telemetry.length - 1]; return t.pwm === 70 && t.pos < 7200; };
    // read the number straight from the DOM: locator round trips are slow under software WebGL
    const readSpeed = () => page.evaluate(() => {
      const label = [...document.querySelectorAll("aside div")].find((d) => d.textContent === "Speed");
      return Number((label?.previousElementSibling?.textContent ?? "NaN").replace(/,/g, ""));
    });
    const speeds: number[] = [];
    while (speeds.length < 20 && cruising()) { speeds.push(await readSpeed()); await page.waitForTimeout(60); }
    console.log("speed samples:", speeds.join(", "));
    expect(speeds.length, "enough samples during the cruise").toBeGreaterThanOrEqual(5);

    const TRUE_SPEED = 25 * 70; // emulator motor: 25 ticks/s per PWM unit, cruise at 70
    const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length;
    // before the fix this read 1157-4132 for a true 1750; with firmware timestamps it is within ~2%
    expect(mean).toBeGreaterThan(TRUE_SPEED * 0.95);
    expect(mean).toBeLessThan(TRUE_SPEED * 1.05);
    expect(Math.min(...speeds), "no dips").toBeGreaterThan(TRUE_SPEED * 0.92);
    expect(Math.max(...speeds), "no spikes").toBeLessThan(TRUE_SPEED * 1.08);
  } finally { hapkit.stop(); }
});

/** Connect, run Law 3 and press the knob into the right wall: the motor pushes back with -100. */
async function pressIntoLaw3Wall(page: Page, hapkit: Hapkit) {
  await connect(page, hapkit);
  await page.getByRole("button", { name: "3 Push back" }).click();
  await start(page);
  await expect.poll(async () => (await hapkit.state()).k3).toBeCloseTo(0.55, 5);
  await hapkit.push(0, 600, 10);
  await expect.poll(async () => (await hapkit.state()).pwm).toBe(-100);
}

test("safety: the motor lets go when the app closes the port, and stays off until a new law arrives", async ({ page }) => {
  const hapkit = new Hapkit(page);
  try {
    await pressIntoLaw3Wall(page, hapkit);

    hapkit.closePort(); // the app quit or crashed
    await expect.poll(async () => (await hapkit.state()).pwm).toBe(0);
    expect((await hapkit.state()).systemState).toBe(0);
    hapkit.hold(700); // deeper into the wall: still nothing
    await page.waitForTimeout(150);
    expect((await hapkit.state()).pwm).toBe(0);

    hapkit.openPort(); // reopening alone does not restart the law
    await page.waitForTimeout(150);
    expect((await hapkit.state()).pwm).toBe(0);

    hapkit.sendLine("W3,0.55,500,-500,8"); // a new law line arms it again (position re-zeroed)
    await expect.poll(async () => (await hapkit.state()).systemState).toBe(1);
    await hapkit.push(0, 600, 10);
    await expect.poll(async () => (await hapkit.state()).pwm).toBe(-100);
    hapkit.release();
  } finally { hapkit.stop(); }
});

test("safety: half a line does not freeze the control loop", async ({ page }) => {
  const hapkit = new Hapkit(page);
  try {
    await pressIntoLaw3Wall(page, hapkit);
    hapkit.sendPartial("W3,0.55"); // the rest never comes
    hapkit.hold(0); // back between the walls: the push must stop at once
    // (with Serial.readStringUntil the loop waited 1 s for the newline)
    await expect.poll(async () => (await hapkit.state()).pwm, { timeout: 400, intervals: [50] }).toBe(0);
    hapkit.release();
  } finally { hapkit.stop(); }
});

test("safety: out-of-range settings are clamped, and walls in the wrong order are ignored", async ({ page }) => {
  const hapkit = new Hapkit(page);
  try {
    await connect(page, hapkit);

    hapkit.sendLine("W1,255,230,-480,0,-5,-3,-4");
    await expect.poll(async () => (await hapkit.state()).activeLaw).toBe(1);
    expect(await hapkit.state()).toMatchObject({ cruise: 70, divider: 1, distance: 0, deadband: 0, l1Unlock: 0, l1Upper: 230, l1Lower: -480 });

    hapkit.sendLine("W2,-6,1.5,100,200,-1"); // negative mass, filter of 1.5, upper wall below lower wall
    await expect.poll(async () => (await hapkit.state()).activeLaw).toBe(2);
    const s2 = await hapkit.state();
    expect(s2.mass).toBe(0);
    expect(s2.filter).toBeCloseTo(0.999, 5);
    expect(s2).toMatchObject({ l2Upper: 5000, l2Lower: -5000, l2Unlock: 0 });

    hapkit.sendLine("W3,-1,-500,500,8"); // negative stiffness, walls swapped
    await expect.poll(async () => (await hapkit.state()).activeLaw).toBe(3);
    expect(await hapkit.state()).toMatchObject({ k3: 0, l3Upper: RELEASED.l3Upper, l3Lower: RELEASED.l3Lower });

    hapkit.sendLine("W3,nan,500,-500,8");
    await expect.poll(async () => (await hapkit.state()).l3Upper).toBe(500);
    expect((await hapkit.state()).k3).toBe(0);
  } finally { hapkit.stop(); }
});

test("pulling the cable shows the unplugged card", async ({ page }) => {
  const hapkit = new Hapkit(page);
  try {
    await connect(page, hapkit);
    await expect.poll(() => hapkit.telemetry.length).toBeGreaterThan(2);
    await hapkit.unplug();
    await expect(page.getByRole("alert")).toContainText("Hapkit was unplugged");
  } finally { hapkit.stop(); }
});
