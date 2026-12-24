import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";
import { resolve } from "node:path";

import assert from "node:assert/strict";
const dir = resolve("dist");
const ctx = await chromium.launchPersistentContext("", {
  headless: true,
  channel: "chromium",
  executablePath: process.env.BRW_CHROMIUM || undefined,
  args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
});
try {
  ctx.setDefaultTimeout(7000);
  const page = await ctx.newPage();
  await page.goto("chrome://extensions/");
  const id = await page
    .locator("extensions-item")
    .filter({ hasText: "BiliRoaming" })
    .getAttribute("id");
  const ui = await ctx.newPage();
  await ui.goto(`chrome-extension://${id}/options.html`);
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 376, height: 620 });
  await popup.goto(`chrome-extension://${id}/popup.html`);
  const set = (delta) => ui.evaluate((v) => chrome.storage.local.set(v), delta);
  const status = () =>
    ui.evaluate(async () => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      return chrome.tabs.sendMessage(tab.id, { type: "brw-status" });
    });
  const api = "https://api.bilibili.com/x/web-interface/view/detail?aid=";
  const requests = [];
  const root = "https://www.bilibili.com/";
  const item = (id, level = 6, tid_v2 = 2084, view = 10050) => ({
    goto: "av",
    id,
    tid_v2,
    owner: { mid: id * 11, level_info: { current_level: level } },
    stat: { view },
    duration: 95,
    track_id: "not-forwarded",
  });
  const card = (id) =>
    `<div class="feed-card" id="c${id}"><div class="bili-video-card"><h3 class="bili-video-card__info--tit"><a href="/video/av${id}">样本 ${id}</a></h3><a href="https://space.bilibili.com/${id * 11}">作者</a><span class="bili-video-card__stats--text">1万</span></div></div>`;
  let items = [];
  const related = `<div class="recommend-list-v1"><div class="rec-list"><div class="video-page-card-small"><div class="info"><a href="/video/av42"><p class="title">相关样本</p></a></div></div></div></div>`;
  await ctx.route("**/*", (route) => {
    const url = route.request().url();
    if (url === root)
      return route.fulfill({
        contentType: "text/html;charset=utf-8",
        body: `<script>window.__pinia={feed:{data:{recommend:{item:${JSON.stringify(items)}}}}};window.replies=[];window.addEventListener('brw-feed',e=>replies.push(e.detail));</script><main class="feed2"><div class="container">${[1, 2, 3].map(card).join("")}</div></main>`,
      });
    if (url === root + "video/av99")
      return route.fulfill({
        contentType: "text/html;charset=utf-8",
        body: `<script>window.__INITIAL_STATE__={aid:99,related:[{aid:42,owner:{mid:10},stat:{view:9998},duration:91}]}</script>${related}`,
      });
    requests.push(url);
    if (!url.startsWith(api)) return route.abort();
    const aid = Number(url.slice(api.length)),
      mid = aid * 11;
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: {
        code: 0,
        data: {
          View: { aid, tid_v2: 2084, owner: { mid } },
          Card: { card: { mid, level_info: { current_level: 6 } } },
        },
      },
    });
  });
  const load = async () => {
    await page.goto(root);
    await page.bringToFront();
    await page.locator(".brw-bar").waitFor();
  };
  const waitCalls = async (n) => {
    for (let i = 0; i < 80 && requests.length < n; i++)
      await page.waitForTimeout(60);
    await page.waitForTimeout(850);
    assert.equal(requests.length, n);
  };
  await set({ lookup: true, minLevel: 4, minViews: 10000, zones: "游戏" });
  await load();
  await waitCalls(3);
  assert.deepEqual(requests, [api + "1", api + "2", api + "3"]);
  assert.equal((await status()).requests, 3);
  requests.length = 0;
  items = [item(1), item(2)];
  await load();
  await waitCalls(1);
  assert.deepEqual(requests, [api + "3"]);
  const r = await status();
  assert.equal(r.requests, 1);
  assert.equal(r.reused, 2);
  assert.equal(r.kept, 3);
  await popup.getByText("本地补齐 2 张 · 本页补查 1 次").waitFor();
  await mkdir("output/playwright", { recursive: true });
  await popup
    .locator(".popup")
    .screenshot({ path: "output/playwright/local.png" });
  await popup.close();
  console.log(
    "same 3 visible videos: 3 lookups without page metadata, 1 with 2 complete local rows",
  );
  await set({ lookup: false });
  await page.waitForTimeout(120);
  assert.equal((await status()).requests, 1);
  requests.length = 0;
  items = [item(1, 6, 2071), item(2, 0), item(3, 6, 2084, 9999)];
  await load();
  const result = await status();
  assert.equal(result.hidden, 3);
  assert.equal(result.reused, 3);
  assert.deepEqual(result.reasons, { 分区: 1, "UP 主等级": 1, 播放量: 1 });
  assert.equal(
    await page.evaluate(() => replies.some((x) => x.includes("not-forwarded"))),
    false,
  );
  await set({ lookup: true });
  await page.waitForTimeout(900);
  assert.deepEqual(requests, []);
  await set({ lookup: false });
  await page.evaluate(() => {
    const host = document.createElement("div");
    host.id = "bewly";
    document.body.append(host);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<div id="bewly-wrapper"><main><div class="home-tabs-inside"><button class="tab-activated">For you</button></div><div class="grid-adaptive">${[1, 2, 3, 4].map((n) => `<div id="b${n}"><div class="video-card"><h3><a href="/video/av${n}">视频</a></h3><div class="group/desc"><span>${n === 4 ? "9.9K views" : "10K views"}</span></div></div></div>`).join("")}</div></main></div>`;
  });
  await page.locator("#b4.brw-filtered").waitFor({ state: "attached" });
  const b = await status();
  assert.equal(b.environment, "BewlyBewly");
  assert.equal(b.hidden, 4);
  assert.equal(b.reused, 3);
  await page.locator("#b1 a").evaluate((a) => (a.href = "/video/av55"));
  await page.locator("#b1").waitFor({ state: "visible" });
  await page.locator(".grid-adaptive").evaluate((grid) => {
    window.__pinia.feed.data.recommend.item = [
      { id: 55, goto: "av", tid_v2: 2071, owner: { mid: 88 } },
    ];
    grid.classList.add("video-card-grid-container");
    grid.querySelector("h3 a").textContent = "新卡片";
  });
  await page.locator("#b1").waitFor({ state: "hidden" });
  const cat = await status();
  assert.equal(cat.environment, "BewlyCat");
  assert.equal(cat.hidden, 4);
  assert.equal(cat.reused, 3);
  await page.evaluate(() => (window.__pinia.feed.data.recommend.item = []));
  await set({ enabled: false });
  await page.locator("#b1").waitFor({ state: "visible" });
  await set({ enabled: true });
  await page.locator("#b4.brw-filtered").waitFor({ state: "attached" });
  assert.equal((await status()).reused, 0);
  await set({
    related: true,
    block: "10",
    minViews: 0,
    zones: "",
    minLevel: 0,
    lookup: true,
  });
  await page.goto(root + "video/av99");
  await page
    .locator(".video-page-card-small.brw-filtered")
    .waitFor({ state: "attached" });
  const rel = await status();
  assert.equal(rel.reused, 1);
  assert.equal(rel.fields["时长"], 1);
  assert.equal(rel.fields["播放量"], 1);
  await set({ lookup: false });
  await page.waitForTimeout(120);
  assert.deepEqual(requests, []);
  await page.evaluate(() => history.pushState(null, "", "/video/av98"));
  await page.locator(".video-page-card-small").waitFor({ state: "visible" });
  assert.equal((await status()).reused, 0);
  console.log(
    "local rules, Bewly shadow grids, slot reuse, later batches, disable/reset and related SPA passed",
  );
} finally {
  await ctx.close();
}
