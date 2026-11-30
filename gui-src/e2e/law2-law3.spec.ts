/**
 * Law 2 · Heavy things: the heavy crate pushes back against a fast drag, the light one barely does.
 * Law 3 · Push back: pressed into a spring wall, your push and the wall's push are equal;
 * let go and the spring pushes the cart back out.
 */
import { test, expect } from "@playwright/test";
import { drag, findObject, liveCard, liveNumber, openApp, start } from "./helpers";

test("the heavy crate pushes back harder than the light one", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "2 Heavy things" }).click();
  await page.waitForTimeout(2000);
  await start(page);

  const crate = await findObject(page);
  expect(crate).not.toBeNull();
  await drag(page, crate!, 210, 30, { release: false });
  const heavyPush = await liveNumber(page, "Push back");
  expect(await liveCard(page)).toContain("The crate is pushing back");
  await page.mouse.up();
  expect(heavyPush).toBeGreaterThanOrEqual(15);

  // switching to Light keeps the experiment running with the new mass
  await page.getByRole("button", { name: "Light", exact: true }).click();
  await page.waitForTimeout(1500);
  await expect(page.getByRole("button", { name: "Light", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();

  const light = await findObject(page);
  expect(light).not.toBeNull();
  await drag(page, light!, 210, 30, { release: false });
  const lightPush = await liveNumber(page, "Push back");
  await page.mouse.up();
  expect(lightPush).toBeLessThan(10);
});

test("pushing into a spring wall: equal and opposite, then pushed back out", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "3 Push back" }).click();
  await page.waitForTimeout(2000);
  await start(page);

  const cart = await findObject(page);
  expect(cart).not.toBeNull();
  await drag(page, cart!, 560, 40, { release: false });
  await page.waitForTimeout(300);

  expect(await liveCard(page)).toContain("Pushing into the right wall");
  const yours = await liveNumber(page, "Your push");
  const wall = await liveNumber(page, "Wall pushes back");
  expect(yours).toBeGreaterThanOrEqual(45); // the firmware's wall push starts at 45
  expect(wall).toBe(yours);

  await page.mouse.up();
  await expect.poll(() => liveCard(page)).toContain("Free to move: nothing pushes back");
});
