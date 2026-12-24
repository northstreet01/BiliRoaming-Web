// Opt-in live regression. Disposable, signed-out profile; no account or card text is logged. Local screenshots can include public card text.
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
const peer = process.argv.slice(2).find((v) => !v.startsWith("--"));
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
async function run() {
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
  if (process.argv.includes("--refill")) {
    await mkdir("output/playwright", { recursive: true });
    // Hide all but one initial video. Never scroll or poll the popup during refill.
    const selector = peer
      ? '.video-card h3 a[href*="/video/"]'
      : '.bili-video-card__info--tit a[href*="/video/"]';
    const initial = await page.evaluate((selector) => {
      const root = document.querySelector("#bewly")?.shadowRoot ?? document;
      const videos = [...root.querySelectorAll(selector)].filter((x) =>
        x.closest(".video-card,.bili-video-card")?.querySelector(".brw-more"),
      );
      window.initialVideos = new Set(videos.map((x) => x.pathname));
      window.retained = videos[0];
      return videos.map((x) => x.textContent.trim().replace(/\s+/g, " "));
    }, selector);
    assert.ok(initial.length > 3);
    const snapshot = () =>
      page.evaluate((selector) => {
        const root = document.querySelector("#bewly")?.shadowRoot ?? document;
        const videos = [...root.querySelectorAll(selector)].filter((x) =>
          x.closest(".video-card,.bili-video-card")?.querySelector(".brw-more"),
        );
        const visible = videos.filter((x) => x.getClientRects().length);
        return {
          scanned: videos.length,
          visible: visible.length,
          onScreen: visible.filter((x) => {
            const rect = x
              .closest(".video-card,.bili-video-card")
              .getBoundingClientRect();
            return rect.top < innerHeight && rect.bottom > 0;
          }).length,
          added: visible.filter((x) => !window.initialVideos.has(x.pathname))
            .length,
          kept: visible.includes(window.retained),
          scroll:
            root.querySelector("[data-overlayscrollbars-viewport]")
              ?.scrollTop ?? scrollY,
        };
      }, selector);
    await ui.evaluate(
      (titles) => chrome.storage.local.set({ titles }),
      initial.slice(1).join("\n"),
    );
    await page.locator(".brw-filtered").first().waitFor({ state: "attached" });
    const filtered = await snapshot();
    console.log("filtered", filtered);
    await page.screenshot({ path: shot("refill-before") });
    await page.waitForTimeout(8300);
    const filled = await snapshot();
    console.log("refilled", filled);
    await page.screenshot({ path: shot("refill-after") });
    assert.ok(filtered.visible <= 3);
    assert.ok(
      filled.kept && filled.added > 0 && filled.onScreen > filtered.onScreen,
    );
    assert.equal(filled.scroll, filtered.scroll);
    console.log("PASS live refill", ctx.browser().version());
    return;
  }
  const card = page
    .locator(
      peer
        ? "#bewly :is(.grid-adaptive,.grid-two-columns,.grid-one-column) > :visible:has(.brw-more)"
        : ".feed-card:visible",
    )
    .filter({ has: page.locator('a[href*="space.bilibili.com/"]') })
    .first();
  const checking = process.argv.includes("--lookup");
  if (checking) {
    await ui.getByRole("switch", { name: "公开数据补全" }).click();
    await ui
      .locator('[aria-label="公开数据补全"][aria-checked=true]')
      .waitFor();
    await page.bringToFront();
  }
  const original = await card.elementHandle();
  await card.hover();
  await card.locator(".brw-more").click();
  const menu = page.locator(".brw-menu");
  await menu.waitFor();
  await mkdir("output/playwright", { recursive: true });
  if (checking) {
    const zone = menu.getByText("分区", { exact: true });
    try {
      await zone.waitFor();
    } catch (e) {
      console.log("lookup status", await report());
      throw e;
    }
    const recognized = await report();
    console.log("identified", recognized.fields);
    assert.ok(recognized.fields.分区 && recognized.fields.等级);
    await menu.screenshot({ path: shot("lookup") });
    await zone.click();
    await original.waitForElementState("hidden");
    const blocked = await report();
    console.log("zone filter", blocked.reasons, blocked.hidden);
    assert.ok(blocked.reasons.分区 && blocked.hidden === blocked.matched);
    await page.locator(".brw-toast button").click();
    await original.waitForElementState("visible");
    assert.ok(!(await report()).reasons.分区);
    await ui.getByLabel("UP 主最低等级").selectOption("6");
    await page.bringToFront();
    await page.waitForTimeout(4700);
    const level = await report();
    console.log(
      "level filter",
      level.fields.等级,
      level.reasons,
      level.hidden,
      level.lookup,
    );
    assert.ok(level.fields.等级 > recognized.fields.等级);
    assert.equal(level.hidden, level.matched);
    assert.ok(!level.lookup.includes("停止"));
    await ui.getByRole("switch", { name: "公开数据补全" }).click();
    console.log("PASS live lookup & undo", ctx.browser().version());
    return;
  }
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
}
try {
  await run();
} finally {
  await ctx.close();
}
