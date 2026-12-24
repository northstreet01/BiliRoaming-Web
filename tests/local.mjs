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
  let items = [],
    head = [];
  let grid = [1, 2, 3].map(card).join("");
  const counts = new Map([
    [3, 10001],
    [4, 9999],
    [5, 10001],
    [6, 0],
    [8, 1],
  ]);
  const related = `<div class="recommend-list-v1"><div class="rec-list"><div class="video-page-card-small"><div class="info"><a href="/video/av42"><p class="title">相关样本</p></a></div></div></div></div>`;
  await ctx.route("**/*", (route) => {
    const url = route.request().url();
    if (url === root)
      return route.fulfill({
        contentType: "text/html;charset=utf-8",
        body: `<script>window.__pinia={feed:{data:{recommend:{item:${JSON.stringify(items)}},head:{recommend:${JSON.stringify(head)}}}}};window.replies=[];window.addEventListener('brw-feed',e=>replies.push(e.detail));</script><main class="feed2"><div class="container">${grid}</div></main>`,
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
          View: {
            aid,
            tid_v2: 2084,
            owner: { mid },
            stat: { view: counts.get(aid) },
          },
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
  assert.equal(r.plays.exact, 3); // existing detail request also corrected the third video's abbreviation
  await popup.getByText("本地补齐 2 张 · 本页补查 1 次").waitFor();
  await mkdir("output/playwright", { recursive: true });
  await popup
    .locator(".popup")
    .screenshot({ path: "output/playwright/local.png" });

  console.log(
    "same 3 visible videos: 3 lookups without page metadata, 1 with 2 complete local rows",
  );
  await set({ lookup: false });
  await page.waitForTimeout(120);
  assert.equal((await status()).requests, 1);
  requests.length = 0;
  // Feed rows 1 and 2 only have a parent zone. The first screen supplies
  // the missing child, a level zero, and the third video's whole record.
  items = [1, 2].map((id) => ({
    goto: "av",
    id,
    owner: { mid: id * 11 },
    tid_v2: 1008,
  }));
  head = [1, 2, 3].map((aid) => ({
    goto: "av",
    aid,
    author: { mid: aid * 11, level_info: { current_level: aid === 2 ? 0 : 6 } },
    args: { rname: aid === 1 ? "射击游戏" : "单机主机类游戏" },
    stats: { view: 12000 },
  }));
  await set({ zones: "射击游戏" });
  await load();
  await set({ lookup: true });
  await waitCalls(0);
  const joined = await status();
  assert.equal(joined.fields["子分区"], 3);
  assert.equal(joined.fields["等级"], 3);
  assert.deepEqual(joined.reasons, { 分区: 1, "UP 主等级": 1 });
  assert.equal(joined.kept, 1);
  console.log(
    "PASS both feed lists: 3/3 children and levels, 2 hidden, 0 public lookups",
  );
  head = [];
  items = [];
  await set({ lookup: false });
  await load();
  const first = page.locator("#c1");
  await first.evaluate((el) => {
    el.dataset.rname = "射击游戏";
    el.dataset.tidV2 = "1010";
  });
  await page.locator(".brw-details").waitFor({ state: "attached" });
  await first.waitFor();
  await popup.getByText(/等级信息不足：未开启补全 3/).waitFor();
  await first.evaluate((el) => (el.dataset.tidV2 = "1008"));
  await first.waitFor({ state: "hidden" });
  await first.evaluate((el) => (el.dataset.tidV2 = "1010"));
  await first.waitFor();
  await first.evaluate((el) => (el.dataset.authorLevel = "Lv.0"));
  await first.waitFor({ state: "hidden" });
  await first.evaluate((el) => (el.dataset.authorLevel = "6"));
  await first.waitFor();
  assert.deepEqual(requests, []);
  await set({ zones: "游戏" });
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
  const slot = page.locator("#b1");
  await slot.evaluate((el) => {
    el.querySelector(".video-card").insertAdjacentHTML(
      "beforeend",
      `<a class="channel-name" href="https://space.bilibili.com/88" title="Lv0">Lv0<i class="vip-level-1"></i><i class="fan-medal level-1"></i><i class="badge"></i></a>`,
    );
    el.dataset.authorLevel = "Lv.0";
  });
  await slot.waitFor({ state: "hidden" });
  await slot.evaluate((el) => delete el.dataset.authorLevel);
  await slot.waitFor();
  const badge = slot.locator(".channel-name i:last-child");
  await badge.evaluate((el) => (el.className = "icon-level-2"));
  await slot.waitFor({ state: "hidden" });
  await badge.evaluate((el) => (el.className = "level_6"));
  await slot.waitFor();
  await badge.evaluate((el) => (el.title = "Lv0"));
  await slot.evaluate((el) => (el.dataset.upLevel = "0"));
  await page.waitForTimeout(100);
  assert.ok(await slot.isVisible()); // conflicting badges
  await badge.evaluate((el) => (el.className = "badge"));
  await slot.waitFor({ state: "hidden" });
  await slot.evaluate((el) => {
    delete el.dataset.upLevel;
    el.querySelector(".channel-name").remove();
  });
  await slot.waitFor();
  console.log(
    "PASS Bewly slot / badge changes, Lv0, conflicts, name and medal exclusions",
  );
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
  // A minimum just above a rounded badge must not hide it before verification.
  await set({ related: false, block: "", minViews: 10001, lookup: true });
  items = [item(1, 6, 2071, 15000)];
  grid =
    card(1) +
    card(4) +
    card(5) +
    card(6).replace("1万", "") +
    card(7).replace("1万", "3.5万") +
    card(8).replace("1万", "12345") +
    card(9);
  await load();
  await waitCalls(0);
  const before = await status();
  assert.equal(before.hidden, 3);
  assert.deepEqual(before.plays, {
    exact: 2,
    estimated: 4,
    missing: 1,
    deferred: 0,
  });
  const check = ui.getByRole("switch", { name: "核实临界和缺失播放量" });
  assert.equal(await check.getAttribute("aria-checked"), "false");
  await check.click();
  await page.bringToFront();
  await waitCalls(4);
  assert.deepEqual(
    requests,
    [4, 5, 6, 9].map((n) => api + n),
  );
  const after = await status();
  assert.deepEqual(after.plays, {
    exact: 5,
    estimated: 2,
    missing: 0,
    deferred: 1,
  });
  assert.deepEqual(after.reasons, { 播放量: 2 });
  for (const n of [4, 6]) assert.ok(await page.locator("#c" + n).isHidden());
  for (const n of [1, 5, 7, 8, 9])
    assert.ok(await page.locator("#c" + n).isVisible());
  await popup.getByText(/播放量：精确 5 · 估算 2 · 缺失 0/).waitFor();
  await popup
    .locator(".popup")
    .screenshot({ path: "output/playwright/views.png" });
  await page.getByText("查看详情").click();
  assert.match(
    await page.locator(".brw-details").innerText(),
    /播放量：精确 5 · 估算 2 · 缺失 0/,
  );
  await popup.close();
  await set({ zones: "游戏" });
  await waitCalls(6);
  assert.deepEqual(requests.slice(4), [api + "7", api + "8"]);
  assert.ok(await page.locator("#c8").isVisible()); // explicit DOM count wins over detail
  assert.equal((await status()).hidden, 3);
  console.log(
    "views: 0 extra requests by default, only 4 uncertain counts checked; missing result retained and exact DOM protected",
  );
  await set({ zones: "" });
  requests.length = 0;
  items = [];
  const replacement = card(10)
    .replace("1万", "22000")
    .replace('class="feed-card"', 'class="feed-card" style="height:1000px"');
  grid = `${card(4)}<div class="load-more-anchor"></div>
    <script>document.addEventListener("scroll", () => {
      document.querySelector(".load-more-anchor").insertAdjacentHTML("beforebegin", ${JSON.stringify(replacement)});
    }, {once:true})</script>`;
  await load();
  await page.locator("#c10").waitFor();
  const filled = await status();
  assert.equal(filled.hidden, 1);
  assert.equal(filled.kept, 1);
  assert.deepEqual(requests, [api + "4"]);
  await ui.getByRole("switch", { name: "公开数据补全" }).click();
  await check.waitFor({ state: "detached" });
  assert.equal(
    await ui.evaluate(
      async () => (await chrome.storage.local.get("verifyViews")).verifyViews,
    ),
    false,
  );
  console.log(
    "views: late exact result triggered native refill; master switch revoked opt-in",
  );
} finally {
  await ctx.close();
}
