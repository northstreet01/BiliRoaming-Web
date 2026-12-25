// Exercise the built extension with deterministic page-owned loaders and no network.
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { recycledFeed } from "./recycled.mjs";
const dir = resolve("dist");
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  executablePath: process.env.BRW_CHROMIUM || undefined,
  viewport: { width: 1200, height: 720 },
  args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
});
try {
  const page = await ctx.newPage();
  await page.goto("chrome://extensions");
  const id = await page
    .locator("extensions-item")
    .filter({ hasText: "BiliRoaming" })
    .getAttribute("id");
  const ui = await ctx.newPage();
  await ui.goto(`chrome-extension://${id}/options.html`);
  const save = (delta) =>
    ui.evaluate((v) => chrome.storage.local.set(v), delta);
  const report = (type = "brw-status", payload = {}) =>
    ui.evaluate(
      async (message) => {
        const [tab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        return chrome.tabs.sendMessage(tab.id, message);
      },
      { type, ...payload },
    );
  const url = "https://www.bilibili.com/";
  const requests = [];
  await ctx.route("**/*", (route) => {
    if (route.request().url() === url)
      return route.fulfill({
        contentType: "text/html",
        body: '<body style="margin:0"></body>',
      });
    requests.push(route.request().url());
    return route.abort();
  });
  await page.bringToFront();
  async function fixture(kind, mode = "normal") {
    await save({ minViews: 100, mode: "enhanced" });
    await page.goto(url);
    await page.evaluate(
      ({ kind, mode }) => {
        const native = kind === "native",
          cat = kind === "cat";
        const root = native
          ? document.body
          : document.body
              .appendChild(
                Object.assign(document.createElement("div"), { id: "bewly" }),
              )
              .attachShadow({ mode: "open" });
        root.innerHTML = `<style>.cards{display:grid;grid-template-columns:repeat(4,1fr)}.cards>div{height:210px}.load-more-anchor{grid-column:1/-1} .video-card-spacer{grid-column:1/-1;height:2000px!important}</style><div id="bewly-wrapper"><main ${kind === "bewly" ? 'data-overlayscrollbars-viewport style="height:720px;overflow:auto"' : ""}><div class="home-tabs-inside"><button class="tab-activated">For you</button></div><div class="cards ${native ? "container" : cat ? "video-card-grid-container" : "grid-adaptive"}">${native ? '<div class="load-more-anchor"></div>' : cat ? '<div class="video-card-spacer"></div><div class="load-more-sentinel"></div>' : ""}</div></main></div>`;
        const grid = root.querySelector(".cards");
        let serial = 0;
        function insert(views) {
          const n = ++serial;
          const el = document.createElement("div");
          el.id = "item" + n;
          el.className = native
            ? "feed-card"
            : cat
              ? "video-card-slot"
              : "wrap";
          el.innerHTML = native
            ? `<div class="bili-video-card" data-play-count="${views}"><h3 class="bili-video-card__info--tit"><a href="/video/av${n}">Video ${n}</a></h3></div>`
            : `<div class="video-card"><span class="cover-stat-view">${views}</span><h3><a href="/video/av${n}">Video ${n}</a></h3></div>`;
          grid.insertBefore(
            el,
            grid.querySelector(".load-more-anchor,.video-card-spacer"),
          );
        }
        insert(101);
        for (let i = 0; i < 20; i++) insert(mode === "full" && i > 0 ? 200 : 1);
        window.loads = 0;
        window.kept = grid.firstElementChild;
        const load = () => {
          window.loads++;
          if (mode === "stall") return;
          setTimeout(() => {
            if (mode === "duplicate") {
              const copy = grid.children[1].cloneNode(true);
              copy.querySelector(".brw-more")?.remove();
              grid.insertBefore(copy, grid.lastElementChild);
              return;
            }
            insert(20);
            if (mode === "normal") for (let j = 0; j < 8; j++) insert(200);
          }, 65);
        };
        if (cat) {
          new ResizeObserver((entries) => {
            if (entries.some((e) => e.contentRect.height === 1)) load();
          }).observe(grid.children[1]);
        } else
          (native ? document : root.querySelector("main")).addEventListener(
            "scroll",
            (e) => {
              if (!e.isTrusted) load();
            },
          );
      },
      { kind, mode },
    );
    await page.locator(".brw-more").first().waitFor({ state: "attached" });
  }
  const loads = () => page.evaluate(() => window.loads);
  // A framework may mount the whole batch in its own animation callback.
  // Inspect at the next frame boundary, before a deferred second pass.
  for (const kind of ["native", "bewly", "cat"]) {
    await fixture(kind, "full");
    const firstPaint = await page.locator("#item2").evaluate(
      (el) =>
        new Promise((resolve) => {
          requestAnimationFrame(() => {
            const nodes = Array.from({ length: 6 }, (_, i) => {
              const copy = el.cloneNode(true);
              copy.id = `fresh${i}`;
              copy.classList.remove("brw-filtered");
              copy.querySelector(".brw-more")?.remove();
              copy.querySelector("h3 a").href = `/video/av${80 + i}`;
              el.before(copy);
              return copy;
            });
            requestAnimationFrame(() =>
              resolve(nodes.filter((node) => !node.offsetHeight).length),
            );
          });
        }),
    );
    console.log("filtered at first frame boundary", kind, firstPaint);
    assert.equal(firstPaint, 6);
  }
  for (const grouped of [false, true]) {
    await page.goto(url);
    await recycledFeed(page, grouped);
    assert.equal((await report()).environment, "BewlyCat");
    await report("brw-reveal");
    assert.equal(
      await page
        .locator(".brw-collapsed,.brw-packed,.brw-spacer,.brw-empty-spacer")
        .count(),
      0,
    );
  }
  await fixture("native", "duplicate");
  await page.waitForTimeout(5100);
  assert.equal(await loads(), 1);
  assert.equal((await report()).refill, "stalled");
  for (const kind of ["native", "bewly", "cat"]) {
    await fixture(kind);
    await page.waitForFunction(() => window.loads > 0, null, { timeout: 3000 });
    await page.waitForTimeout(2200);
    const r = await report();
    assert.equal(await loads(), 2);
    assert.equal(r.hidden, 20 + (await loads()));
    assert.equal(r.kept, 17);
    assert.equal(r.scanned - r.hidden, 1 + 8 * (await loads()));
    assert.ok(
      await page.evaluate(
        () =>
          window.kept.isConnected &&
          window.kept.offsetHeight > 0 &&
          scrollY === 0,
      ),
    );
    console.log("PASS refill", kind, r.scanned, r.hidden);
    if (kind === "cat") continue;
    const ids = () =>
      page
        .locator(".cards > div:not(.brw-filtered) h3 a")
        .evaluateAll((links) => links.map((a) => a.pathname));
    const initial = await ids();
    await page.mouse.move(500, 250);
    // Still more than a row left. Fetch ahead of the user, not after a blank screen.
    await page.mouse.wheel(0, 75);
    await page.waitForFunction(() => window.loads === 3, null, {
      timeout: 2500,
    });
    await page.waitForTimeout(250);
    const added = await ids();
    assert.equal(added.length, 25);
    assert.deepEqual(added.slice(0, 17), initial);
    for (const n of [4, 5]) {
      await page.mouse.wheel(0, 5000);
      await page.waitForFunction((n) => window.loads >= n, n, {
        timeout: 3000,
      });
      await page.waitForTimeout(250);
      await page.mouse.wheel(0, -5000);
      await page.waitForTimeout(300);
      const current = await ids();
      assert.deepEqual(current.slice(0, 25), added);
      assert.equal(current.length, 1 + 8 * n);
      assert.equal(
        await page
          .locator("#item1")
          .evaluate((el) => el.getBoundingClientRect().top >= 0),
        true,
      );
    }
    console.log(
      "PASS two scroll round trips, early append and retained order",
      kind,
    );
  }
  await fixture("native", "full");
  await page.waitForTimeout(1000);
  assert.equal(await loads(), 0);
  await fixture("native");
  await report("brw-reveal");
  await page.waitForTimeout(950);
  assert.equal(await loads(), 0);
  await fixture("native");
  await save({ mode: "original" });
  await page.waitForTimeout(950);
  assert.equal(await loads(), 0);
  await fixture("bewly");
  await page
    .locator(".tab-activated")
    .evaluate((el) => (el.textContent = "Following"));
  await page.waitForTimeout(950);
  assert.equal(await loads(), 0);
  await fixture("native");
  await save({ enabled: false });
  await page.waitForTimeout(950);
  assert.equal(await loads(), 0);
  await save({ enabled: true });
  await fixture("native", "stall");
  await page.waitForTimeout(5500);
  assert.equal(await loads(), 1);
  assert.equal((await report()).refill, "stalled");
  // A late batch can arrive after the stall notice. A recycled ID isn't progress.
  await page.locator("#item2 h3 a").evaluate((a) => (a.href = "/video/av3"));
  await page.waitForTimeout(200);
  assert.equal((await report()).refill, "stalled");
  assert.equal(await loads(), 1);
  await page.locator("#item2 h3 a").evaluate((a) => (a.href = "/video/av888"));
  await page.waitForFunction(() => window.loads === 2, null, { timeout: 2000 });
  assert.equal((await report()).refill, "loading");
  console.log("PASS stalled round resumes only on a new video ID");
  await fixture("native", "reject");
  for (let i = 0; i < 15; i++) {
    await page.waitForTimeout(600);
    await report();
  }
  assert.equal(await loads(), 6);
  assert.equal((await report()).refill, "limit");
  assert.equal((await report()).inspection, undefined);
  const { inspection } = await report("brw-inspect", { view: "videos" });
  const action = { session: inspection.session, id: "av2" };
  const restored = await report("brw-restore", { ...action, restore: true });
  assert.equal(restored.kept, 2);
  assert.equal(restored.refill, "limit");
  const blocked = await report("brw-restore", { ...action, restore: false });
  assert.equal(blocked.kept, 1);
  assert.equal(blocked.refill, "limit");
  assert.equal(await loads(), 6);
  console.log("PASS restore and re-block preserve the 6-attempt refill limit");
  await ui.bringToFront();
  await page.bringToFront();
  await page.waitForTimeout(950);
  assert.equal(await loads(), 6);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("scroll"));
    document.dispatchEvent(
      new WheelEvent("wheel", { bubbles: true, deltaY: 500 }),
    );
  });
  await page.mouse.move(500, 190);
  await page.mouse.wheel(0, -300);
  await page.locator(".brw-bar").getByText("向下滚动自动继续补充").waitFor();
  assert.equal(await page.getByRole("button", { name: "继续补充" }).count(), 0);
  await page.evaluate(() => {
    const field = document.createElement("textarea");
    document.body.append(field);
    field.focus();
  });
  await page.keyboard.press("PageDown");
  await page.locator("textarea").evaluate((el) => el.remove());
  await page.waitForTimeout(900);
  assert.equal(await loads(), 6);
  await page.mouse.wheel(0, 300);
  await page.waitForFunction(() => window.loads === 7, null, { timeout: 2500 });
  await page.evaluate(() => history.pushState(null, "", "/video/av42"));
  await page.waitForTimeout(1300);
  assert.equal(await loads(), 7);
  console.log(
    "PASS native limit: a real downward wheel resumes, no button needed",
  );
  for (const kind of ["bewly", "cat"]) {
    await fixture(kind, "stall");
    await page.waitForTimeout(5000);
    assert.equal((await report()).refill, "stalled");
    assert.equal(await loads(), 1);
    await page.mouse.move(500, 190);
    if (kind === "bewly") await page.mouse.wheel(0, 300);
    else await page.keyboard.press("PageDown");
    await page.waitForFunction(() => window.loads === 2, null, {
      timeout: 2000,
    });
    await page.waitForTimeout(1200);
    assert.equal(await loads(), 2);
    console.log("PASS downward continuation after stall", kind);
  }
  assert.deepEqual(requests, []);
  console.log(
    "PASS full, reveal, original, other tab, stalled, capped, retry, navigation, zero network",
  );
} finally {
  await ctx.close();
}
