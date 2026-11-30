import { Page, expect } from "@playwright/test";

/** Load the app and wait for the 3D scene to draw. */
export async function openApp(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("application")).toBeVisible();
  await page.waitForTimeout(2500);
}

/**
 * Find the draggable object on screen: the scene sets the cursor to "grab"
 * while the pointer is over it.
 */
export async function findObject(page: Page, xs = range(600, 880, 14), ys = range(360, 520, 12)) {
  for (const x of xs) {
    for (const y of ys) {
      await page.mouse.move(x, y);
      if ((await page.evaluate(() => document.body.style.cursor)) === "grab") return { x, y };
    }
  }
  return null;
}

/** Press, move in steps, optionally hold before releasing. */
export async function drag(page: Page, from: { x: number; y: number }, dx: number, steps: number, opts: { release?: boolean } = {}) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + (dx * i) / steps, from.y);
    await page.waitForTimeout(20);
  }
  if (opts.release !== false) await page.mouse.up();
}

/** The live numbers card (top right): "state | n | label | n | label". */
export async function liveCard(page: Page) {
  const t = await page.locator("aside").first().innerText();
  return t.split("\n").map((s) => s.trim()).filter(Boolean).join(" | ");
}

/** The number shown above a given label in the live card. */
export async function liveNumber(page: Page, label: string) {
  const m = (await liveCard(page)).match(new RegExp(`([\\d,]+) \\| ${label}(?: |$)`));
  return m ? Number(m[1].replace(/,/g, "")) : NaN;
}

export async function start(page: Page) {
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.waitForTimeout(400);
}

export const teacherPanel = (page: Page) => page.locator('aside[aria-label="Teacher panel"]');

export async function openTeacher(page: Page) {
  await page.getByRole("button", { name: /^Teacher/ }).click();
  await expect(teacherPanel(page)).toHaveAttribute("data-open", "true");
}

function range(a: number, b: number, step: number) {
  const out: number[] = [];
  for (let v = a; v < b; v += step) out.push(v);
  return out;
}

/**
 * A fake Web Serial port that behaves like the Hapkit firmware: it streams
 * "Position:…,ActiveLaw:1,MotorPWM:…" every 100 ms (position rising) and
 * records what the app writes in window.__sent and the control signals it
 * sets in window.__signals. Set window.__unplug = true to end the stream as if
 * the cable was pulled, or window.__noEncoder = true (before connecting) to
 * stream "Encoder Missing!" like firmware whose angle sensor does not answer.
 */
export const FAKE_HAPKIT = `
(() => {
  const sent = [];
  window.__sent = sent;
  window.__signals = [];
  window.__unplug = false;
  const enc = new TextEncoder();
  const port = {
    open: async () => {},
    close: async () => {},
    setSignals: async (s) => { window.__signals.push(s); },
    getInfo: () => ({ usbVendorId: 0x2341, usbProductId: 0x0069 }),
    readable: { getReader: () => {
      let i = 0;
      return {
        read: () => new Promise((res) => setTimeout(() => {
          if (window.__unplug) return res({ done: true });
          if (window.__noEncoder) return res({ value: enc.encode("Encoder Missing!\\r\\n"), done: false });
          const pos = i * 120; i++;
          res({ value: enc.encode("Position:" + pos + ",ActiveLaw:1,MotorPWM:" + (i > 3 ? 70 : 0) + "\\n"), done: false });
        }, 100)),
        cancel: async () => {},
        releaseLock: () => {},
      };
    } },
    writable: { getWriter: () => ({
      write: async (b) => { sent.push(new TextDecoder().decode(b)); },
      close: async () => {},
      releaseLock: () => {},
    }) },
  };
  Object.defineProperty(navigator, "serial", { value: { getPorts: async () => [port], requestPort: async () => port } });
})();
`;
