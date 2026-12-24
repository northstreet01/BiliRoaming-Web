// Opt-in live regression. Disposable, signed-out profile; no account or card text is logged. Local screenshots can include public card text.
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
const peer = process.argv[2];
const dir = [resolve("dist"), ...(peer ? [resolve(peer)] : [])].join(",");
const manifest = peer
  ? JSON.parse(await readFile(resolve(peer, "manifest.json"), "utf8"))
  : null;
if (peer) {
  assert.ok(["BewlyBewly", "BewlyCat"].includes(manifest.name));
  console.log("peer", manifest.name, manifest.version);
}
const shot = (name) =>
  "output/playwright/live-" + (peer ? manifest.name + "-" : "") + name + ".png";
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
  const report = (type = "brw-status") =>
    ui.evaluate(async (type) => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      return chrome.tabs.sendMessage(tab.id, { type });
    }, type);
  await page
    .locator(peer ? "#bewly .brw-more" : ".brw-bar")
    .first()
    .waitFor({ timeout: 15000 });
  await page.waitForTimeout(1800);
  const before = await report();
  console.log("baseline", before);
  assert.equal(before.environment, manifest?.name ?? "B 站原生");
  if (peer) {
    assert.ok(before.fields["播放量"] > 0 && before.fields["时长"] > 0);
    assert.equal(await page.locator(".brw-bar,.brw-grid").count(), 0);
  }
  const card = page
    .locator(
      peer
        ? "#bewly :is(.grid-adaptive,.grid-two-columns,.grid-one-column) > :visible:has(.brw-more)"
        : ".feed-card:visible",
    )
    .filter({ has: page.locator('a[href*="space.bilibili.com/"]') })
    .first();
  const original = await card.elementHandle();
  await card.hover();
  await card.locator(".brw-more").click();
  const menu = page.locator(".brw-menu");
  await menu.waitFor();
  await mkdir("output/playwright", { recursive: true });
  if (peer) await page.screenshot({ path: shot("home") });
  await menu.screenshot({ path: shot("menu") });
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
  await popup.locator(".popup").screenshot({ path: shot("blocked") });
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
  const undone = await report();
  assert.ok(!undone.reasons.UID);
  console.log("undo", undone.hidden);
  const number = ui.getByLabel("最低播放量");
  await number.fill("1000000000");
  await number.press("Enter");
  await page.bringToFront();
  await original.waitForElementState("hidden");
  const blocked = await report();
  assert.ok(blocked.reasons["播放量"] > 0);
  assert.equal(blocked.hidden, blocked.matched);
  console.log("play filter", blocked.scanned, blocked.hidden, blocked.reasons);
  if (!peer) await page.locator(".brw-bar").screenshot({ path: shot("bar") });
  if (peer) await report("brw-reveal");
  else await page.locator(".brw-bar button").first().click();
  await original.waitForElementState("visible");
  const shown = await report();
  assert.equal(shown.hidden, 0);
  assert.ok(shown.matched);
  console.log("reveal", shown.matched, shown.hidden);
  if (peer) await report("brw-reveal");
  else await page.locator(".brw-bar button").first().click();
  await original.waitForElementState("hidden");
  await number.fill("0");
  await number.press("Enter");
  await page.bringToFront();
  await original.waitForElementState("visible");
  if (peer) {
    // A limited play threshold should also apply to newly appended cards, without a popup poll.
    await number.fill("1000000");
    await number.press("Enter");
    await page.bringToFront();
    await page.waitForTimeout(350);
    const initial = await report();
    for (let attempt = 0; attempt < 3; attempt++) {
      await page
        .locator("#bewly .brw-more:visible")
        .last()
        .scrollIntoViewIfNeeded();
      await page.mouse.move(70, 700);
      await page.mouse.wheel(0, 1100);
      await page.waitForTimeout(1800);
      if (
        (await page.locator("#bewly .brw-more").count()) > initial.scanned &&
        (await page.locator("#bewly .brw-filtered").count()) > initial.hidden
      )
        break;
    }
    await page.screenshot({ path: shot("scroll") });
    const hiddenBeforePoll = await page
      .locator("#bewly .brw-filtered")
      .evaluateAll(
        (els) =>
          els.filter((el) => getComputedStyle(el).display === "none").length,
      );
    console.log(
      "filtered before/after scroll (no popup)",
      initial.hidden,
      hiddenBeforePoll,
    );
    assert.ok(
      hiddenBeforePoll > initial.hidden,
      "No new hidden cards after scrolling",
    );
    const scrolled = await report();
    console.log("scroll", initial.scanned, "->", scrolled.scanned);
    assert.equal(scrolled.environment, manifest.name);
    assert.ok(
      scrolled.scanned > initial.scanned,
      "No additional cards after scrolling",
    );
    assert.equal(
      await page.locator("#bewly .brw-more").count(),
      scrolled.scanned,
    );
  } else await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(2500);
  console.log("after scrolling", await report());
  await ui.setViewportSize({ width: 376, height: 620 });
  await ui.goto(`chrome-extension://${id}/popup.html`);
  await page.bringToFront();
  await ui.locator(".meter").first().waitFor();
  await ui.locator(".popup").screenshot({ path: shot("popup") });
  console.log("PASS live", ctx.browser().version());
} finally {
  await ctx.close();
}
