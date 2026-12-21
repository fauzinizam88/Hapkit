/**
 * Teacher panel and the device paths, against a fake Hapkit serial port:
 * open/close, settings validation and reset, simulator switch, connect,
 * telemetry moving the cart, Start sending W1, Stop releasing the motor,
 * and the "Hapkit was unplugged" card.
 */
import { test, expect } from "@playwright/test";
import { FAKE_HAPKIT, findObject, liveCard, openApp, openTeacher, start, teacherPanel } from "./helpers";

test("panel opens, closes with Esc and keeps focus", async ({ page }) => {
  await openApp(page);
  await openTeacher(page);
  expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe("Teacher panel");
  await page.keyboard.press("Escape");
  await expect(teacherPanel(page)).toHaveAttribute("data-open", "false");
});

test("settings are checked when you leave the field, and can be reset", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "3 Push back" }).click();
  await openTeacher(page);
  const panel = teacherPanel(page);
  const stiffness = page.getByLabel("Wall stiffness");
  const right = page.getByLabel("Right wall");

  await stiffness.fill("abc"); await stiffness.press("Tab");
  await expect(panel).toContainText("Enter a number.");

  await stiffness.fill("1.2"); await stiffness.press("Tab");
  await right.fill("-900"); await right.press("Tab");
  await expect(panel).toContainText("The right wall must be greater than the left wall.");

  await right.fill("400"); await right.press("Tab");
  await expect(stiffness).toHaveValue("1.2");
  await expect(right).toHaveValue("400");

  await panel.getByRole("button", { name: "Reset to firmware defaults" }).click();
  await expect(stiffness).toHaveValue("0.55");
  await expect(right).toHaveValue("500");
});

test("with the simulator off, students cannot drag on screen", async ({ page }) => {
  await openApp(page);
  // a coarser sweep than usual: the cart is ~120 px wide, so a 28 x 24 px grid still lands on it
  const xs = Array.from({ length: 10 }, (_, i) => 600 + i * 28);
  const ys = Array.from({ length: 7 }, (_, i) => 360 + i * 24);
  // control: with the simulator on, this same sweep does find the cart
  expect(await findObject(page, xs, ys)).not.toBeNull();
  await page.mouse.move(10, 890);

  await openTeacher(page);
  await teacherPanel(page).getByRole("button", { name: "Turn simulator off" }).click();
  await page.keyboard.press("Escape");
  expect(await findObject(page, xs, ys)).toBeNull();
});

test("a Hapkit without its angle sensor is reported, and the message clears once it works", async ({ page }) => {
  await page.addInitScript(FAKE_HAPKIT);
  await page.addInitScript(() => { (window as any).__noEncoder = true; });
  await openApp(page);
  await openTeacher(page);
  await teacherPanel(page).getByRole("button", { name: "Connect Hapkit" }).click();
  await expect(teacherPanel(page)).toContainText("Hapkit connected, angle sensor not found");
  await page.keyboard.press("Escape");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Hapkit can't find its angle sensor");

  await page.evaluate(() => { (window as any).__noEncoder = false; }); // sensor answers again
  await expect(alert).toHaveCount(0);
});

test("Start pressed right after a law switch sends the new law", async ({ page }) => {
  await page.addInitScript(FAKE_HAPKIT);
  await openApp(page);
  await openTeacher(page);
  await teacherPanel(page).getByRole("button", { name: "Connect Hapkit" }).click();
  await expect(teacherPanel(page)).toContainText("Hapkit connected");
  await page.keyboard.press("Escape");

  // no wait between the two clicks: the switch to Law 3 may not have landed yet
  await page.getByRole("button", { name: "3 Push back" }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  const sent = () => page.evaluate(() => (window as any).__sent as string[]);
  await expect.poll(sent).toContain("W3,0.55,500,-500,8\n");
  expect((await sent()).filter((s) => s.startsWith("W1,")), "Law 1 was not started").toEqual([]);
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
});

test("a connected Hapkit drives the cart, Start/Stop talk to it, unplugging is reported", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(FAKE_HAPKIT);
  await openApp(page);

  await openTeacher(page);
  const panel = teacherPanel(page);
  await panel.getByRole("button", { name: "Connect Hapkit" }).click();
  await expect(panel).toContainText("Hapkit connected");
  await expect(panel.getByRole("log")).toContainText("← Hapkit");
  await expect(panel.getByRole("log")).toContainText("Position:");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Teacher (Hapkit connected)" })).toBeVisible();

  const RELEASE = "W3,0,2000000000,-2000000000,8\n";
  const sent = () => page.evaluate(() => (window as any).__sent as string[]);
  // on connect: DTR raised (the firmware waits for it) and the motor released, nothing else
  expect(await page.evaluate(() => (window as any).__signals)).toEqual([{ dataTerminalReady: true, requestToSend: true }]);
  expect(await sent(), "connecting only releases the motor").toEqual([RELEASE]);
  await start(page);
  expect((await sent()).filter((s) => s.startsWith("W1,")), "Start sends the settings exactly once").toHaveLength(1);
  await expect.poll(() => liveCard(page)).toContain("Motor pushing right");

  const cruise = page.getByLabel("Cruise speed");

  // while running, a changed setting is sent straight away
  await openTeacher(page);
  await cruise.fill("60"); await cruise.press("Tab");
  await expect.poll(sent).toContain("W1,60,230,-480,10,5,3,4\n");
  await page.keyboard.press("Escape");

  // Stop releases the motor
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect.poll(sent).toContain(RELEASE);

  // while stopped, a changed setting is not sent (Start will send it)
  const beforeEdit = (await sent()).length;
  await openTeacher(page);
  await cruise.fill("50"); await cruise.press("Tab");
  await page.waitForTimeout(500);
  expect(await sent(), "nothing sent while stopped").toHaveLength(beforeEdit);
  await page.keyboard.press("Escape");

  // a law switch while running releases the motor and sends no new law
  await start(page);
  await expect.poll(sent).toContain("W1,50,230,-480,10,5,3,4\n");
  const beforeSwitch = (await sent()).length;
  await page.getByRole("button", { name: "2 Heavy things" }).click();
  await expect.poll(async () => (await sent()).slice(beforeSwitch)).toEqual([RELEASE]);
  await page.waitForTimeout(500);
  expect((await sent()).slice(beforeSwitch), "only the release line, no W2").toEqual([RELEASE]);

  await page.evaluate(() => { (window as any).__unplug = true; });
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Hapkit was unplugged");
  await alert.getByRole("button", { name: "Dismiss" }).click();
  await expect(alert).toHaveCount(0);

  expect(errors).toEqual([]);
});
