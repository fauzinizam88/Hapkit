/**
 * Law 1 · Keep moving: a small push sets the cart cruising, it presses on the
 * wall, the graph and camera work, and the arrow keys push it too.
 */
import { test, expect } from "@playwright/test";
import { drag, findObject, liveCard, openApp, start } from "./helpers";

test("a small push makes the cart cruise to the wall", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });

  await openApp(page);
  expect(await liveCard(page)).toContain("Press Start, then push the cart");

  await start(page);
  expect(await liveCard(page)).toContain("Waiting for a push");

  const cart = await findObject(page, undefined, Array.from({ length: 18 }, (_, i) => 380 + i * 10));
  expect(cart, "the cart should be under the pointer somewhere near the centre").not.toBeNull();
  await drag(page, cart!, 42, 7);

  await expect.poll(() => liveCard(page)).toContain("Rolling right by itself");
  await expect.poll(() => liveCard(page), { timeout: 15_000 }).toContain("Pressing on the right wall");
  expect(await liveCard(page)).toContain("+70");

  // graph sheet opens and closes
  const graph = page.getByRole("button", { name: "Graph" });
  await graph.click();
  await expect(graph).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator('section[aria-label="Graph"] path').first()).toBeAttached();
  await graph.click();

  // camera buttons
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("button", { name: "Reset view" }).click();

  // arrow keys push the cart the other way
  await page.getByRole("button", { name: "Start over" }).click();
  await page.waitForTimeout(400);
  await page.getByRole("application").focus();
  for (let i = 0; i < 12; i++) { await page.keyboard.down("ArrowLeft"); await page.waitForTimeout(25); }
  await page.keyboard.up("ArrowLeft");
  await expect.poll(() => liveCard(page)).toContain("Rolling left by itself");

  await page.getByRole("button", { name: "Stop", exact: true }).click();
  expect(await liveCard(page)).toContain("Press Start, then push the cart");

  expect(errors).toEqual([]);
});

test("switching laws keeps the 3D experiment", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "2 Heavy things" }).click();
  await expect(page.getByRole("heading", { name: "Heavy things are harder to get moving and to stop" })).toBeVisible();
  await page.getByRole("button", { name: "3 Push back" }).click();
  await expect(page.getByRole("heading", { name: "When you push on something, it pushes back just as hard" })).toBeVisible();
  await page.getByRole("button", { name: "1 Keep moving" }).click();
  await expect(page.getByRole("heading", { name: "Things keep moving unless something stops them" })).toBeVisible();
  await expect(page.getByRole("application")).toBeVisible();
});
