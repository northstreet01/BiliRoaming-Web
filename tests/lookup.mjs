import { chromium } from "playwright-core";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const dir = resolve("dist");
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  executablePath: process.env.BRW_CHROMIUM || undefined,
  args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
});
try {
  const page = await ctx.newPage();
  await page.goto("chrome://extensions/");
  const id = await page
    .locator("extensions-item")
    .filter({ hasText: "BiliRoaming" })
    .getAttribute("id");
  const ui = await ctx.newPage();
  await ui.goto(`chrome-extension://${id}/options.html`);
  const set = (delta) =>
    ui.evaluate((values) => chrome.storage.local.set(values), delta);
  ctx.setDefaultTimeout(6000);
  const card = (i, aid, uid) =>
    `<div id="c${i}" class="feed-card"><div class="bili-video-card"><h3 class="bili-video-card__info--tit"><a href="/video/av${aid}?not=sent">样本 ${i}</a></h3><a href="https://space.bilibili.com/${uid}">作者</a></div></div>`;
  const root = "https://www.bilibili.com/";
  const api = "https://api.bilibili.com/x/web-interface/";
  const calls = [];
  await ctx.addCookies([
    { name: "fixture", value: "test", domain: ".bilibili.com", path: "/" },
  ]);
  const response = (route, data) =>
    route.fulfill({
      json: { code: 0, data },
      headers: { "Access-Control-Allow-Origin": "https://www.bilibili.com" },
    });
  const slow = new Map();
  let parserBlocked = false;
  await ctx.route("**/*", async (route) => {
    const req = route.request(),
      url = req.url();
    if (url === root + "wait.js") {
      parserBlocked = true;
      await new Promise((resolve) => setTimeout(resolve, 1400));
      return route.fulfill({ contentType: "text/javascript", body: "" });
    }
    if (url === root + "?early")
      return route.fulfill({
        contentType: "text/html;charset=utf-8",
        body: `<div class="container">${card(1, 1, 11)}${card(2, 2, 22)}</div><script src="/wait.js"></script>`,
      });
    if (url === root)
      return route.fulfill({
        contentType: "text/html;charset=utf-8",
        body: `<style>.bili-video-card{position:relative}.feed-card{height:96px;display:block}h3{padding-left:150px}</style><div class="container">${card(1, 1, 11) + card(2, 1, 11) + card(3, 2, 22)}</div>`,
      });
    const headers = await req.allHeaders();
    calls.push([url, headers.cookie, headers.referer]);
    if (!url.startsWith(api)) return route.abort();
    const params = new URL(url).searchParams;
    const aid = Number(params.get("aid"));
    if (params.get("mid") === "341") {
      await new Promise((resolve) => slow.set(341, resolve));
      return response(route, { card: { mid: 341 } });
    }
    if (params.get("mid") === "352") return route.abort();
    if (params.has("mid"))
      return response(route, {
        card: { mid: params.get("mid"), level_info: { current_level: 2 } },
      });
    if (aid === 61 || aid === 62)
      return response(route, {
        View: {
          aid,
          owner: { mid: aid * 11 },
          tid_v2: aid === 61 ? 2071 : 2084,
        },
      });
    if (aid === 21) return response(route, { View: { aid } });
    if (aid === 22) return route.abort();
    if (aid === 23)
      return response(route, {
        View: { aid, owner: { mid: 1000 }, tid_v2: 2071 },
      });
    if (aid === 3 || aid === 5)
      await new Promise((resolve) => slow.set(aid, resolve));
    return response(route, {
      View: {
        aid,
        owner: { mid: aid * 11 },
        tid_v2: aid % 2 ? 2071 : 2084,
        dimension: { width: 1920, height: 1080, rotate: 0 },
      },
      Card: {
        card: {
          mid: aid * 11,
          level_info: { current_level: aid === 2 ? 2 : 6 },
        },
      },
    });
  });
  const visible = (i, yes) =>
    page.locator("#c" + i).waitFor({ state: yes ? "visible" : "hidden" });
  const until = async (f) => {
    for (let i = 0; i < 100; i++) {
      if (f()) return;
      await page.waitForTimeout(60);
    }
    throw Error("fixture timed out: " + JSON.stringify(calls));
  };
  const clickLookup = async () => {
    await ui.getByRole("switch", { name: "公开数据补全" }).click();
    await page.bringToFront();
  };
  const insert = (html) =>
    page
      .locator(".container")
      .evaluate((e, h) => e.insertAdjacentHTML("beforeend", h), html);
  await page.goto(root);
  await page.bringToFront();
  await page.locator(".brw-bar").waitFor();
  await ui.locator(".tabs button").filter({ hasText: "分区" }).click();
  await ui.locator(".zones button").getByText("游戏", { exact: true }).click();
  await ui.locator("li span").getByText("游戏", { exact: true }).waitFor();
  await ui.screenshot({
    path: "output/playwright/zones.png",
    fullPage: true,
    timeout: 25000,
  });
  await page.bringToFront();
  await page.waitForTimeout(300);
  assert.equal(calls.length, 0);
  const menu = page.locator(".brw-menu");
  const openDiagnostic = async (n) => {
    await page.locator(`#c${n}`).hover();
    await page.locator(`#c${n} .brw-more`).click();
    await menu.locator("summary").click();
    await menu.locator(".brw-verdict").waitFor();
  };
  await openDiagnostic(1);
  await menu.getByText("暂时保留 · 部分条件未判断").waitFor();
  await menu.getByText("缺少分区，对应条件无法判断。").waitFor();
  assert.ok(!(await menu.textContent()).includes("游戏"));
  assert.equal(calls.length, 0);
  await page.keyboard.press("Escape");
  // Missing zones must not trigger extra requests for an explicitly restored video.
  const send = (message) =>
    ui.evaluate(async (m) => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      return chrome.tabs.sendMessage(tab.id, m);
    }, message);
  await set({ titles: "样本", lookup: true });
  await visible(1, false);
  const snapshot = await send({ type: "brw-inspect", view: "videos" });
  const action = {
    type: "brw-restore",
    session: snapshot.inspection.session,
    id: "av1",
    restore: true,
  };
  const restored = await send(action);
  assert.equal(restored.restored, 2);
  await visible(1, true);
  await visible(2, true);
  await send({ type: "brw-inspect", view: "rules" });
  await page.waitForTimeout(950);
  assert.deepEqual(calls, []);
  await set({ lookup: false });
  await visible(1, false);
  assert.equal((await send(action)).restored, 0);
  await set({ titles: "" });
  await visible(1, true);
  console.log(
    "PASS inspection and restoration skip automatic enrichment; stale actions ignored",
  );
  await clickLookup();
  await visible(1, false);
  await visible(2, false);
  await visible(3, true);
  await until(() => calls.length === 2);
  await page.waitForTimeout(200);
  assert.deepEqual(
    calls.map((x) => x[0]),
    [api + "view/detail?aid=1", api + "view/detail?aid=2"],
  );
  await page.getByText("临时显示", { exact: true }).click();
  await visible(1, true);
  await page.locator("#c1").evaluate((el) => (el.dataset.playCount = "12843"));
  await openDiagnostic(1);
  await menu.getByText("临时显示 · 首个命中：分区").waitFor();
  await menu.getByText("游戏 / 射击游戏 · 公开补查").waitFor();
  await menu.getByText("12,843 · 精确 · 卡片").waitFor();
  await menu.screenshot({ path: "output/playwright/diagnosis.png" });
  await set({ zones: "", minViews: 99999 });
  await menu.getByText("临时显示 · 首个命中：播放量").waitFor();
  assert.ok(!(await menu.textContent()).includes("99999"));
  await page.keyboard.press("Escape");
  await page.getByText("恢复过滤", { exact: true }).click();
  await set({ zones: "", minLevel: 4, minViews: 0 });
  await visible(1, true);
  await visible(3, false);
  await set({ minLevel: 0 });
  await visible(3, true);
  await page.locator("#c1").hover();
  await page.locator("#c1 .brw-more").click();
  await page.locator(".brw-menu").getByText("子分区", { exact: true }).click();
  await visible(1, false);
  await visible(2, false);
  await page.locator(".brw-toast button").click();
  await visible(2, true);
  assert.equal(calls.length, 2);
  await set({ zones: "射击" });
  await insert(card(4, 3, 33));
  await until(() => slow.has(3));
  await openDiagnostic(4);
  await menu.locator(".brw-field").filter({ hasText: "补查中" }).waitFor();
  await page.locator("#c4 h3 a").evaluate((a) => (a.href = "/video/av4"));
  await page
    .locator('#c4 a[href*="space."]')
    .evaluate((a) => (a.href = "https://space.bilibili.com/44"));
  await page.waitForTimeout(100);
  await menu.waitFor({ state: "detached" });
  slow.get(3)();
  await until(() => calls.some(([u]) => u.endsWith("aid=4")));
  await page.waitForTimeout(180);
  await visible(4, true);
  await insert(card(5, 5, 55));
  await until(() => slow.has(5));
  await clickLookup();
  await visible(1, true);
  slow.get(5)();
  await page.waitForTimeout(250);
  await visible(5, true);
  await set({ zones: "", minLevel: 4 });
  await page
    .locator("#c3,#c4,#c5")
    .evaluateAll((els) => els.forEach((el) => el.remove()));
  await clickLookup();
  await visible(1, false);
  await visible(2, false);
  await page.waitForTimeout(860);
  assert.equal(calls.filter(([url]) => url === api + "card?mid=11").length, 1);
  assert.ok(
    calls.every(
      ([url, cookie, referer]) => url.startsWith(api) && !cookie && !referer,
    ),
  );
  await set({
    lookup: false,
    minLevel: 0,
    bangumi: true,
    article: true,
    vertical: true,
    zones: "舞蹈",
  });
  await insert(
    card(6, 6, 66).replace("/video/av6", "/read/cv6") +
      card(7, 7, 77).replace("/video/av7", "/bangumi/play/ep7"),
  );
  await visible(6, false);
  await visible(7, false);
  await page.evaluate(() => {
    const host = document.createElement("div");
    host.id = "bewly";
    const shadow = host.attachShadow({ mode: "open" });
    document.body.append(host);
    const slot = (n, badge) =>
      `<div id="c${n}"><div class="video-card"><h3><a href="/video/av${n}">视频</a></h3>${badge}</div></div>`;
    shadow.innerHTML = `<div id="bewly-wrapper"><main><div class="home-tabs-inside"><button class="tab-activated">个性推荐</button></div><div class="grid-adaptive video-card-grid-container">${slot(8, '<a class="video-card-meta__chip" data-meta-priority="1">舞蹈</a>') + slot(9, '<a class="video-card-meta__chip" data-meta-priority="2">舞蹈</a>') + slot(10, "<div i-mingcute:cellphone-2-line></div>")}</div></main></div>`;
  });
  await visible(8, false);
  await visible(9, true);
  await visible(10, false);
  const chip = page.locator("#c9 .video-card-meta__chip");
  await chip.evaluate(
    (n) =>
      (n.outerHTML =
        '<span class="video-card-meta__chip" data-meta-priority="1">舞蹈</span>'),
  );
  await visible(9, false);
  await chip.evaluate((n) => (n.dataset.metaPriority = "2"));
  await visible(9, true);
  await page.locator("#c9").evaluate((n) => (n.dataset.rname = "舞蹈"));
  await visible(9, false);
  await page.locator("#c9").evaluate((n) => delete n.dataset.rname);
  await visible(9, true);
  await set({ zones: "射击游戏", minLevel: 4 });
  const slot = page.locator("#c9");
  await slot.evaluate((el) => {
    el.dataset.tidV2 = "1008";
    el.dataset.categoryName = "射击游戏";
  });
  await visible(9, false);
  await slot.evaluate((el) => delete el.dataset.categoryName);
  await visible(9, true);
  await slot.evaluate((el) => (el.dataset.authorLevel = "Lv0"));
  await visible(9, false);
  await slot.evaluate((el) => delete el.dataset.authorLevel);
  await visible(9, true);
  await set({
    minLevel: 0,
    live: true,
    channels: "原创频道",
    reasons: "同城推荐",
  });
  for (const [key, value] of [
    ["channelName", "原创频道"],
    ["rcmdReason", "同城推荐"],
  ]) {
    await slot.evaluate((el, [k, v]) => (el.dataset[k] = v), [key, value]);
    await visible(9, false);
    await slot.evaluate((el, k) => delete el.dataset[k], key);
    await visible(9, true);
  }
  await slot
    .locator("h3 a")
    .evaluate((a) => (a.href = "https://live.bilibili.com/99?from=home"));
  await visible(9, false);
  await slot
    .locator("h3 a")
    .evaluate((a) => (a.href = "https://live.bilibili.com/blackboard/event"));
  await visible(9, true);
  await slot.locator("h3 a").evaluate((a) => (a.href = "/video/av9"));
  await set({ zones: "知识", channels: "", reasons: "", live: false });
  await page.locator("#c9").evaluate((n) => (n.dataset.tidV2 = "2084"));
  await visible(9, false);
  await page.locator("#c9").evaluate((n) => delete n.dataset.tidV2);
  await visible(9, true);
  await page
    .locator("#c9 h3 a")
    .evaluate((a) => (a.textContent = "射击   样本"));
  await set({ titles: "射击 样本" });
  await visible(9, false);
  await page
    .locator("#c9 .video-card")
    .evaluate((el) => (el.dataset.rname = "游戏"));
  await set({ titles: "", zones: "应试教育", lookup: true, vertical: false });
  await visible(9, true);
  await page.waitForTimeout(950);
  assert.ok(!calls.some(([url]) => url.endsWith("aid=9")));
  await set({ zones: "射击游戏" });
  await visible(9, false);
  assert.equal(calls.filter(([url]) => url.endsWith("aid=9")).length, 1);
  // A visible detail can also resolve another card's UP level. Do not send
  // a redundant profile request for the first card, or query clipped cards.
  await set({ lookup: false, zones: "", minLevel: 0 });
  await page.goto(root);
  await page.locator(".brw-bar").waitFor();
  await page.locator(".container").evaluate(
    (el, html) => {
      el.innerHTML = html;
    },
    card(11, 11, 121).replace(
      'class="feed-card"',
      'class="feed-card" style="position:fixed;left:2000px"',
    ) +
      card(12, 12, 143).replace(
        'class="feed-card"',
        'class="feed-card" data-rname="游戏"',
      ) +
      card(13, 13, 143),
  );
  const start = calls.length;
  await set({ lookup: true, zones: "舞蹈", minLevel: 4 });
  await until(() => calls.length > start);
  await page.waitForTimeout(950);
  assert.deepEqual(
    calls.slice(start).map(([url]) => url),
    [api + "view/detail?aid=13"],
  );
  await set({ lookup: false, zones: "" });
  await page.locator("#c13").evaluate((el) => (el.dataset.upLevel = "2"));
  await visible(12, false);
  await visible(13, false);
  await page.locator("#c13").evaluate((el) => delete el.dataset.upLevel);
  await visible(12, true);
  assert.equal(calls.length, start + 1);
  console.log(
    "PASS clipped cards, combined detail/level query and local UID reuse",
  );
  // One tall card provisionally fills the page. When its category arrives
  // it is rejected, and the same round must resume, respecting the interval.
  await set({ minLevel: 0 });
  await page.locator(".container").evaluate(
    (el, samples) => {
      el.innerHTML = '<div class="load-more-anchor"></div>';
      const add = () =>
        el
          .querySelector(".load-more-anchor")
          .insertAdjacentHTML("beforebegin", samples.shift());
      add();
      window.batches = [];
      document.addEventListener("scroll", (e) => {
        if (e.isTrusted) return;
        window.batches.push(performance.now());
        if (samples.length) add();
      });
    },
    [
      card(14, 14, 154).replace(
        'class="feed-card"',
        'class="feed-card" data-rname="游戏"',
      ),
      ...[15, 16].map((n) =>
        card(n, n, n * 11).replace(
          'class="feed-card"',
          'class="feed-card" style="height:110vh"',
        ),
      ),
    ],
  );
  await set({ lookup: true, zones: "游戏" });
  await visible(16, true);
  await until(() => calls.some(([url]) => url.endsWith("aid=16")));
  await visible(15, false);
  await page.waitForTimeout(300);
  const batches = await page.evaluate(() => window.batches);
  assert.equal(batches.length, 2);
  assert.ok(batches[1] - batches[0] >= 1090);
  assert.deepEqual(
    calls.slice(start + 1).map(([url]) => url),
    [api + "view/detail?aid=15", api + "view/detail?aid=16"],
  );
  console.log("PASS asynchronous zone rejection resumes the same refill round");
  await set({ lookup: false, zones: "射击游戏" });
  await page.goto(root);
  await page.locator(".brw-bar").waitFor();
  await page
    .locator(".container")
    .evaluate(
      (n, h) => (n.innerHTML = h),
      card(21, 21, 231).replace(
        'class="feed-card"',
        'class="feed-card" data-rname="游戏"',
      ) +
        card(23, 23, 253) +
        card(22, 22, 242),
    );
  await page.getByText("查看详情", { exact: true }).click();
  const details = page.locator(".brw-details");
  await details.filter({ hasText: "分区信息不足：未开启补全 3" }).waitFor();
  const before = calls.length;
  await set({ lookup: true });
  for (const state of ["未返回字段 1", "资料冲突 1", "补查失败 1"])
    await details.filter({ hasText: state }).waitFor();
  await openDiagnostic(21);
  await menu.getByText("缺少子分区，对应条件无法判断。").waitFor();
  await menu.locator(".brw-field").filter({ hasText: "未返回字段" }).waitFor();
  await page.keyboard.press("Escape");
  await openDiagnostic(22);
  await menu.locator(".brw-field").filter({ hasText: "补查失败" }).waitFor();
  assert.equal(calls.length - before, 3);
  console.log(
    "PASS single-card diagnosis, zone failure, conflict, missing child and no diagnostic requests",
  );
  await page.keyboard.press("Escape");
  await set({ lookup: false, zones: "", minLevel: 4 });
  await page.goto(root);
  await page.locator(".brw-bar").waitFor();
  await page
    .locator(".container")
    .evaluate(
      (el, html) => (el.innerHTML = html),
      [31, 32]
        .map((n) =>
          card(n, n, n * 11).replace(
            'class="feed-card"',
            'class="feed-card" data-tid-v2="2071" data-play-count="15678"',
          ),
        )
        .join(""),
    );
  await page.getByText("查看详情").click();
  await details.filter({ hasText: "等级信息不足：未开启补全 2" }).waitFor();
  const profiles = calls.length;
  await set({ lookup: true });
  await until(() => slow.has(341));
  await details.filter({ hasText: "正在查 UP 主 1 · 排队中 1" }).waitFor();
  await openDiagnostic(31);
  await menu.getByText("正在查 UP 主", { exact: true }).waitFor();
  slow.get(341)();
  await menu.getByText("未返回等级", { exact: true }).waitFor();
  await details
    .filter({ hasText: "等级信息不足：未返回等级 1 · 补查失败 1" })
    .waitFor();
  await menu.screenshot({ path: "output/playwright/level.png" });
  assert.deepEqual(
    calls.slice(profiles).map(([url]) => url),
    [api + "card?mid=341", api + "card?mid=352"],
  );
  await visible(31, true);
  await visible(32, true);
  console.log(
    "PASS per-profile queue, failure, valid missing level and no diagnostic requests",
  );
  // A slow parser-blocking script after the feed must not delay local rules.
  await set({ lookup: false, minLevel: 0, zones: "", titles: "样本 1" });
  await page.goto(root + "?early", { waitUntil: "commit" });
  await until(() => parserBlocked);
  await page.locator("#c2").waitFor();
  await page.waitForTimeout(350);
  const early = await page.evaluate(() => [
    document.readyState,
    !!document.querySelector("#c1.brw-filtered"),
    document.querySelector("#c2").offsetHeight > 0,
  ]);
  console.log("parser still loading, local filtered, kept visible", early);
  await page.waitForLoadState();
  await set({ titles: "" });
  await page.goto(root);
  await page.locator(".brw-bar").waitFor();
  const sample = [41, 43, 45, 47, 49, 51];
  await page.locator(".container").evaluate(
    (grid, html) => {
      grid.style.cssText = "display:grid;grid-template-columns:repeat(3,1fr)";
      grid.innerHTML = html;
      window.steps = [];
      window.times = [];
      new MutationObserver(() => {
        const count = grid.querySelectorAll(".brw-filtered").length;
        if (count !== (window.steps.at(-1) ?? 0)) {
          window.steps.push(count);
          window.times.push(performance.now());
        }
      }).observe(grid, {
        attributes: true,
        attributeFilter: ["class"],
        subtree: true,
      });
    },
    sample.map((n) => card(n, n, n * 11)).join(""),
  );
  const offset = calls.length;
  await set({ lookup: true, zones: "游戏" });
  await until(() => calls.length >= offset + 1);
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(100);
    await send({ type: "brw-status" });
  }
  await until(() => calls.length >= offset + 3);
  await page.locator("#c41").hover();
  await page.locator("#c41 .brw-more").click();
  await menu.getByText("子分区", { exact: true }).waitFor();
  await until(() => calls.length >= offset + 4);
  assert.equal((await send({ type: "brw-status" })).hidden, 0);
  await page.keyboard.press("Escape");
  await page
    .locator(".feed-card.brw-filtered")
    .nth(5)
    .waitFor({ state: "attached" });
  const steps = await page.evaluate(() => window.steps);
  console.log(
    "six zone matches: cumulative hidden after each layout change",
    steps,
  );
  assert.equal(calls.length - offset, 6);
  assert.equal((await send({ type: "brw-status" })).hidden, 6);
  assert.deepEqual(steps, [6]);
  assert.deepEqual(early, ["loading", true, true]);
  // Stay still longer than the old deadline. Neither a single wheel nor
  // synthetic scrolling or popup polling should split a slow batch.
  slow.delete(3);
  await insert(card(53, 53, 583) + card(55, 55, 605) + card(3, 3, 33));
  await until(() => slow.has(3));
  await page.locator("#c55 h3 a").evaluate((a) => (a.href = "/video/av56"));
  await page.mouse.move(300, 120);
  await page.mouse.wheel(0, 18);
  for (let i = 0; i < 9; i++) {
    await page.waitForTimeout(240);
    await page.evaluate(() =>
      window.dispatchEvent(new WheelEvent("wheel", { deltaY: 24 })),
    );
    assert.equal((await send({ type: "brw-status" })).hidden, 6);
  }
  await visible(53, true);
  slow.get(3)();
  await visible(53, false);
  await visible(55, true);
  await visible(3, false);
  assert.equal((await send({ type: "brw-status" })).hidden, 8);
  assert.deepEqual(await page.evaluate(() => window.steps), [6, 8]);
  console.log("PASS idle slow batch; recycled slot remains visible");

  const resetGrid = async (html) => {
    await set({ lookup: false, zones: "", minLevel: 0 });
    await page.locator(".brw-filtered").first().waitFor({ state: "detached" });
    await page.locator(".container").evaluate((grid, html) => {
      grid.innerHTML = html;
      window.steps = [];
      window.times = [];
    }, html);
  };
  // The first response already blocks 61. Only 62 needs a profile after
  // its video identifies the owner. Do not release 61 in between.
  await resetGrid(
    card(61, 61, 671) +
      card(62, 62, 682).replace(/<a href="https:.*?<\/a>/, ""),
  );
  const chain = calls.length;
  await set({ lookup: true, zones: "游戏", minLevel: 4 });
  await visible(62, false);
  assert.deepEqual(
    calls.slice(chain).map(([url]) => url.slice(api.length)),
    ["view/detail?aid=61", "view/detail?aid=62", "card?mid=682"],
  );
  assert.deepEqual(await page.evaluate(() => window.steps), [2]);
  console.log("PASS detail → UID → profile stays in the same batch");

  // Use real input, starting before the first hidden card. Keep the whole
  // set in view while the document moves, then stop with work outstanding.
  const scrolling = [41, 43, 45, 47, 49, 51, 53, 55];
  await resetGrid(scrolling.map((n) => card(n, n, n * 11)).join(""));
  await page.evaluate(() => {
    document.body.style.minHeight = "200vh";
  });
  const scrolled = calls.length;
  await set({ lookup: true, zones: "游戏" });
  await until(() => calls.length > scrolled);
  const began = await page.evaluate(() => performance.now());
  for (let i = 0; i < 14; i++) {
    await page.mouse.wheel(0, 3);
    await page.waitForTimeout(230);
  }
  const during = await page.evaluate(() => ({
    steps: window.steps,
    times: window.times,
    y: scrollY,
  }));
  console.log(
    "scrolling: cumulative hidden and elapsed ms",
    during.steps,
    during.times.map((t) => Math.round(t - began)),
  );
  assert.ok(during.y > 0);
  assert.equal(during.steps.length, 2);
  assert.ok(during.steps[0] > 0 && during.steps[1] < scrolling.length);
  assert.ok(
    during.times[0] - began >= 1480 &&
      during.times[1] - during.times[0] >= 1480,
  );
  await visible(55, false);
  assert.deepEqual(await page.evaluate(() => window.steps), [
    ...during.steps,
    scrolling.length,
  ]);
  assert.equal(calls.length - scrolled, scrolling.length);
  console.log(
    "PASS continuous downward input flushes every 1.5s, then a single final batch",
  );
  // Bewly's inner viewport: flush completed work even when the remaining
  // request is slow and there are no new cards or popup polls to wake us.
  await resetGrid("");
  slow.delete(5);
  await page.evaluate(() => {
    const host = document.createElement("div");
    host.id = "bewly";
    document.body.prepend(host);
    const shadow = host.attachShadow({ mode: "open" });
    const wrap = (i) =>
      `<div id="c${i}" style="height:110px"><div class="video-card"><h3><a href="/video/av${i}">视频 ${i}</a></h3></div></div>`;
    shadow.innerHTML = `<div id="bewly-wrapper"><main data-overlayscrollbars-viewport style="height:500px;overflow:auto"><div class="home-tabs-inside"><button class="tab-activated">个性推荐</button></div><div class="grid-adaptive">${wrap(71) + wrap(5)}</div><div style="height:800px"></div></main></div>`;
    window.scrollTo(0, 0);
  });
  await set({ lookup: true, zones: "游戏" });
  await until(() => slow.has(5));
  await page.mouse.move(240, 180);
  for (let i = 0; i < 7; i++) {
    await page.mouse.wheel(0, 4);
    await page.waitForTimeout(245);
  }
  assert.ok(
    await page.locator("#bewly main").evaluate((el) => el.scrollTop > 0),
  );
  assert.equal(await page.locator("#c71").isVisible(), false);
  await visible(5, true);
  slow.get(5)();
  await visible(5, false);
  console.log(
    "PASS Bewly inner scrolling flushes pending matches while the next request is slow",
  );
  console.log(
    "PASS offline lookup: privacy, dedup, thresholds, subzone, undo, recycling, opt-out, type filters, Cat chips",
  );
} finally {
  await ctx.close();
}
