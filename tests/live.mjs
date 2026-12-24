// Opt-in live regression. Disposable, signed-out profile; no account or card text is logged. Local screenshots can include public card text.
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const dir = resolve("dist");
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  executablePath: process.env.BRW_CHROMIUM || undefined,
  viewport: { width: 1440, height: 960 },
  args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
});
try {
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  await page.goto("chrome://extensions");
  const id = await page
    .locator("extensions-item")
    .filter({ hasText: "BiliRoaming" })
    .getAttribute("id");
  const ui = await ctx.newPage();
  await ui.goto(`chrome-extension://${id}/options.html`);
  await page.bringToFront();
  await page.goto("https://www.bilibili.com/", {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });
  if ((await page.title()).includes("验证"))
    throw Error("Validation page. Stopping.");
  const report = () =>
    ui.evaluate(async () => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      return chrome.tabs.sendMessage(tab.id, { type: "brw-status" });
    });
  await page.locator(".brw-bar").waitFor();
  await page.waitForTimeout(1800);
  const before = await report();
  console.log("baseline", before);
  const card = page
    .locator(".feed-card:visible")
    .filter({ has: page.locator('a[href*="space.bilibili.com/"]') })
    .first();
  const original = await card.elementHandle();
  await card.hover();
  await card.locator(".brw-more").click();
  const menu = page.locator(".brw-menu");
  await menu.waitFor();
  await mkdir("output/playwright", { recursive: true });
  await menu.screenshot({ path: "output/playwright/live-menu.png" });
  console.log(
    "available options",
    await menu.locator("button span").allTextContents(),
  );
  await menu.locator("button").filter({ hasText: "UID" }).click();
  await original.waitForElementState("hidden");
  const after = await report();
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 376, height: 620 });
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await page.bringToFront();
  await popup.locator(".meter").first().waitFor();
  await popup
    .locator(".popup")
    .screenshot({ path: "output/playwright/live-blocked.png" });
  await popup.close();
  await page.bringToFront();
  console.log("UID block", after.reasons, after.hidden);
  assert.ok(after.reasons.UID >= 1);
  assert.equal(
    await original.evaluate((x) => getComputedStyle(x).display),
    "none",
  );
  await page.locator(".brw-toast button").click();
  await original.waitForElementState("visible");
  console.log("undo", (await report()).hidden);
  const number = ui.getByLabel("最低播放量");
  await number.fill("1000000000");
  await number.press("Enter");
  await page.bringToFront();
  await original.waitForElementState("hidden");
  const blocked = await report();
  assert.ok(blocked.reasons["播放量"] > 0);
  assert.equal(blocked.hidden, blocked.matched);
  console.log("play filter", blocked.scanned, blocked.hidden, blocked.reasons);
  await page
    .locator(".brw-bar")
    .screenshot({ path: "output/playwright/live-bar.png" });
  await page.locator(".brw-bar button").first().click();
  await original.waitForElementState("visible");
  const shown = await report();
  assert.equal(shown.hidden, 0);
  assert.ok(shown.matched);
  console.log("reveal", shown.matched, shown.hidden);
  await page.locator(".brw-bar button").first().click();
  await original.waitForElementState("hidden");
  await number.fill("0");
  await number.press("Enter");
  await page.bringToFront();
  await original.waitForElementState("visible");
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(2500);
  console.log("after scrolling", await report());
  await ui.setViewportSize({ width: 376, height: 620 });
  await ui.goto(`chrome-extension://${id}/popup.html`);
  await page.bringToFront();
  await ui.locator(".meter").first().waitFor();
  await ui
    .locator(".popup")
    .screenshot({ path: "output/playwright/live-popup.png" });
  console.log("PASS live", ctx.browser().version());
} finally {
  await ctx.close();
}
