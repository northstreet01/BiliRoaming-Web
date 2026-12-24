import { chromium } from "playwright-core";
import { resolve } from "node:path";
import { mkdir, readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const live = process.argv.includes("--live");
const peer = process.argv.slice(2).find((x) => !x.startsWith("--"));
const dir = [resolve("dist"), ...(peer && live ? [resolve(peer)] : [])].join(
  ",",
);
const ctx = await chromium.launchPersistentContext("", {
  headless: true,
  channel: "chromium",
  executablePath: process.env.BRW_CHROMIUM || undefined,
  viewport: { width: 1440, height: 950 },
  args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
});
try {
  const page = await ctx.newPage();
  ctx.setDefaultTimeout(12000);
  await page.goto("chrome://extensions/");
  const id = await page
    .locator("extensions-item")
    .filter({ hasText: "BiliRoaming" })
    .getAttribute("id");
  const ui = await ctx.newPage();
  await ui.goto(`chrome-extension://${id}/options.html`);
  const set = (delta) => ui.evaluate((v) => chrome.storage.local.set(v), delta);
  const check = async (type = "brw-status") =>
    ui.evaluate(async (type) => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      return chrome.tabs.sendMessage(tab.id, { type });
    }, type);
  const toggle = async (name) => {
    await ui.getByRole("switch", { name, exact: true }).click();
    await page.bringToFront();
  };
  const origin = "https://www.bilibili.com";
  const home = `<div class="feed2"><div class="container"><div class="recommended-swipe">轮播</div>
 ${["https://game.bilibili.com/a", "/blackboard/activity-x.html", "https://example.org/game"].map((a, i) => `<div id="slot${i}" class="floor-single-card"><div class="floor-card"><div class="cover-container"><a href="${a}">入口</a></div></div></div>`).join("")}
 <div class="feed-card" data-rname="游戏"><h3 class="bili-video-card__info--tit"><a href="/video/av42">普通游戏投稿</a></h3></div></div></div>`;
  const popular = `<div class="popular-video-container"><div class="card-list"><div class="video-card"><div class="video-card__content"><a href="/video/av42">封面</a></div><div class="video-card__info"><p class="video-name">共享标题</p><span class="up-name__text">同名作者</span><span class="rcmd-tag">百万播放</span><div class="video-stat"><span class="play-text">5.3万</span><span class="like-text">3</span></div></div></div></div></div>`;
  const related = `<div class="recommend-list-v1"><div class="rec-list"><div class="video-page-card-small"><span class="duration">02:00</span><div class="info"><a href="/video/av32"><p class="title">共享标题</p></a><div class="upname"><a href="https://space.bilibili.com/888"><span class="name">作者</span></a></div><div class="playinfo"><svg></svg>5.1万<svg></svg>2</div><a href="/v/channel/25">科学频道</a></div></div></div></div>`;
  const calls = [];
  await ctx.route("**/*", (route) => {
    const req = route.request();
    if (live) {
      if (
        ["media", "font"].includes(req.resourceType()) ||
        req.url().includes(".m4s")
      )
        return route.abort();
      return route.continue();
    }
    if (req.isNavigationRequest() && req.url().startsWith(origin + "/"))
      return route.fulfill({
        contentType: "text/html;charset=utf-8",
        body: `<style>.video-card,.video-page-card-small{height:170px;width:500px;padding-left:100px}</style>${home}${popular}${related}<div id="bilibili-player"><div class="video-page-card-small">共享标题</div></div>`,
      });
    calls.push(req.url());
    if (req.url() === "https://api.bilibili.com/x/web-interface/card?mid=999")
      return route.fulfill({
        json: {
          code: 0,
          data: { card: { mid: "999", level_info: { current_level: 3 } } },
        },
        headers: { "Access-Control-Allow-Origin": origin },
      });
    if (
      req.url() ===
      "https://api.bilibili.com/x/web-interface/view/detail?aid=42"
    )
      return route.fulfill({
        json: {
          code: 0,
          data: {
            View: { aid: 42, duration: 80, owner: { mid: 999 }, tid_v2: 2071 },
          },
        },
        headers: { "Access-Control-Allow-Origin": origin },
      });
    return route.abort();
  });
  const challenge = page
    .getByText(/^(关闭验证|刷新验证|请在下图依次点击.*)$/)
    .first();
  const ensureNoChallenge = async () => {
    if (
      live &&
      ((await page.title()).includes("验证") || (await challenge.isVisible()))
    )
      throw Error("Verification required, stopping");
  };
  const waitForCard = async (card) => {
    if (live) {
      await card.or(challenge).first().waitFor({ state: "visible" });
      await ensureNoChallenge();
    }
    await card.locator(".brw-more").waitFor({ state: "attached" });
  };
  const goto = async (url) => {
    await ensureNoChallenge();
    await page.bringToFront();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    await ensureNoChallenge();
  };
  const pop = page.locator(".popular-video-container .video-card").first(),
    rec = page.locator(".recommend-list-v1 .video-page-card-small").first();
  const visible = (el, yes = true) =>
    el.waitFor({ state: yes ? "visible" : "hidden" });
  const menu = async (el, field) => {
    await el.hover();
    await el.locator(".brw-more").click();
    await page.locator(".brw-menu").getByText(field, { exact: true }).click();
    await visible(el, false);
    const r = await check();
    assert.ok(r.reasons[field] > 0 && r.matched === r.hidden);
    if (!live) {
      const path = new URL(page.url()).pathname;
      assert.equal(r.kept, 0);
      assert.equal(
        r.refill,
        path.startsWith("/video/")
          ? "unavailable"
          : path.endsWith("/all")
            ? "loading"
            : "fixed",
      );
    }
  };
  const waitForReason = async (label) => {
    for (let i = 0; i < 40; i++) {
      const result = await check();
      if (result.reasons[label] === 1 && result.hidden === 1) return;
      await page.waitForTimeout(100);
    }
    assert.fail(`No hidden card matching ${label}`);
  };
  const undo = async (el) => {
    await page.locator(".brw-toast button").click();
    await visible(el);
  };
  const walk = async (path) => {
    await page.evaluate((path) => history.pushState({}, "", path), path);
  };
  await goto(origin + "/v/popular/all");
  if (live) {
    await pop.or(challenge).first().waitFor();
    await ensureNoChallenge();
  }
  await visible(pop);
  await toggle("热门视频列表");
  await toggle("播放页相关推荐");
  await waitForCard(pop);
  const video = await pop
    .locator(".video-card__content > a")
    .first()
    .evaluate((a) => a.href);
  const r = await check();
  assert.ok(r.fields["播放量"] > 0);
  console.log("popular", r.scanned, r.fields);
  if (!live) {
    assert.equal(await page.locator(".brw-more").count(), 1);
    await menu(pop, "推荐原因");
    await undo(pop);
    await set({ minViews: 50000 });
    await page.waitForTimeout(200);
    await visible(pop);
    assert.deepEqual(calls, []);
    await set({ block: "999", lookup: true });
    await visible(pop, false);
    assert.equal((await check()).reasons.UID, 1);
    await set({ block: "", minSeconds: 90 });
    await waitForReason("时长");
    assert.equal(calls.length, 1);
    await set({ minSeconds: 0, zones: "射击游戏" });
    await waitForReason("分区");
    await set({ zones: "", minLevel: 5 });
    await waitForReason("UP 主等级");
    assert.equal(calls.length, 2);
    await set({ lookup: false, minLevel: 0 });
    await visible(pop);
    for (const [path, hint, list] of [
      ["weekly", "weekly-hint", "video-list"],
      ["history", "history-hint", "card-list"],
    ]) {
      await walk("/v/popular/" + path);
      await pop.evaluate(
        (el, [list, hint]) => {
          el.parentElement.className = list;
          const reason = el.querySelector(
            ".video-card__info span:last-of-type",
          );
          reason.className = hint;
          reason.textContent = hint;
        },
        [list, hint],
      );
      await waitForCard(pop);
      await menu(pop, "推荐原因");
      await undo(pop);
    }
    await menu(pop, "标题");
    await walk("/video/av42");
    await visible(rec, false);
    await visible(pop);
    assert.equal((await check()).reasons["标题"], 1);
    assert.equal(await page.locator("#bilibili-player .brw-more").count(), 0);
    await set({ titles: "" });
    await visible(rec);
    await menu(rec, "频道");
    await undo(rec);
    await set({ channels: "科学频道" });
    await visible(rec, false);
    await rec
      .locator('a[href*="channel"]')
      .evaluate((a) => (a.href = "https://example.com/channel/25"));
    await visible(rec);
    await set({ channels: "", minViews: 0 });
  } else {
    await menu(pop, "标题");
    await undo(pop);
    for (const path of ["weekly", "history"]) {
      await goto(origin + "/v/popular/" + path);
      await waitForCard(pop);
      const result = await check();
      console.log(path, result.scanned, result.fields["推荐原因"]);
      assert.ok(result.fields["播放量"] > 0);
    }
    assert.ok(video.startsWith(origin + "/video/"));
    await goto(video);
  }
  await waitForCard(rec);
  const stats = await check();
  console.log("related", stats.scanned, stats.fields);
  assert.ok(stats.fields["播放量"] && stats.fields["时长"] && stats.fields.UID);
  await menu(rec, "UID");
  await undo(rec);
  await set({ minViews: 1000000000 });
  await visible(rec, false);
  await check("brw-reveal");
  await visible(rec);
  await check("brw-reveal");
  await visible(rec, false);
  await toggle("播放页相关推荐");
  await visible(rec);
  await page
    .locator(".recommend-list-v1 .brw-more")
    .first()
    .waitFor({ state: "detached" });
  await set({ minViews: 0 });
  if (!live) {
    // Pagination is owned by the page, not the extension. The first batch
    // fails the threshold; only the second contains enough passing videos.
    await set({ related: true, minViews: 0 });
    await goto(origin + "/v/popular/all");
    await waitForCard(pop);
    await page.evaluate(() => {
      window.attempts = 0;
      window.first = document.querySelector(".card-list .video-card");
      document.addEventListener("scroll", (e) => {
        if (e.isTrusted) return;
        const n = ++window.attempts;
        for (let i = 0; i < 7; i++) {
          const card = window.first.cloneNode(true);
          card.querySelector(".brw-more")?.remove();
          card.querySelector("a").href = `/video/av${n * 100 + i}`;
          card.querySelector(".play-text").textContent = n === 1 ? "1" : "99万";
          window.first.parentElement.append(card);
        }
      });
    });
    await set({ minViews: 100000 });
    await page.waitForFunction(() => window.attempts >= 2);
    await page
      .locator(".card-list .brw-more")
      .nth(14)
      .waitFor({ state: "attached" });
    const all = await check();
    assert.deepEqual(
      [all.refill, all.scanned, all.hidden, all.kept],
      ["idle", 15, 8, 7],
    );
    assert.ok(
      await page.evaluate(
        () =>
          window.first.isConnected && scrollY === 0 && window.attempts === 2,
      ),
    );
    await walk("/v/popular/weekly");
    await set({ minViews: 10000000 });
    await visible(pop, false);
    await page.waitForTimeout(800);
    assert.equal((await check()).refill, "fixed");
    assert.equal(await page.evaluate(() => window.attempts), 2);
    await goto(origin + "/video/av42");
    await waitForCard(rec);
    await visible(rec, false);
    assert.equal((await check()).refill, "unavailable");
    await page.evaluate(() => {
      window.clicks = 0;
      const rail = document.querySelector(".recommend-list-v1");
      rail.insertAdjacentHTML(
        "beforeend",
        '<div class="rec-footer">换一换</div>',
      );
      document
        .querySelector("#bilibili-player")
        .insertAdjacentHTML(
          "beforeend",
          '<button class="rec-footer">展开更多</button>',
        );
      document.addEventListener("click", (e) => {
        if (e.target.closest(".rec-footer")) window.clicks++;
      });
      const footer = rail.querySelector(".rec-footer");
      footer.onclick = () => {
        const first = rail.querySelector(".video-page-card-small");
        for (let i = 0; i < 6; i++) {
          const el = first.cloneNode(true);
          el.querySelector(".brw-more")?.remove();
          el.querySelector("a").href = `/video/av${800 + i}`;
          el.querySelector(
            ".playinfo",
          ).firstElementChild.nextSibling.textContent = i ? "2000万" : "1";
          first.parentElement.append(el);
        }
        footer.textContent = "收起";
      };
    });
    await page.waitForTimeout(850);
    assert.equal(await page.evaluate(() => window.clicks), 0);
    const footer = page.locator(".recommend-list-v1 .rec-footer");
    await footer.evaluate((el) => (el.textContent = "展开更多"));
    await page
      .locator(".rec-list .brw-more")
      .nth(6)
      .waitFor({ state: "attached" });
    const expanded = await check();
    assert.deepEqual(
      [expanded.refill, expanded.hidden, expanded.kept],
      ["idle", 2, 5],
    );
    await set({ minViews: 1000000000 });
    await page.waitForTimeout(800);
    assert.equal((await check()).refill, "unavailable");
    assert.equal(await page.evaluate(() => window.clicks), 1);
    assert.equal(calls.length, 2);
    console.log(
      "PASS popular append, fixed list, delayed related expand, no refresh/collapse/player actions",
    );
    await set({ minViews: 0, related: false });
    await walk("/");
    await visible(page.locator(".brw-bar"));
  } else await goto(origin + "/");
  if (!peer) {
    const banner = page.locator(".recommended-swipe").first();
    await visible(banner);
    await toggle("首页轮播");
    await visible(banner, false);
    assert.equal((await check()).reasons["首页轮播"], 1);
    if (!live) {
      await banner.evaluate((el) => {
        const next = el.cloneNode(true);
        next.classList.remove("brw-filtered");
        el.replaceWith(next);
      });
      await visible(banner, false);
      assert.equal((await check()).totals["UID"], 1);
    }
    await check("brw-reveal");
    await visible(banner);
    await check("brw-reveal");
    await visible(banner, false);
    await toggle("首页轮播");
    await visible(banner);
  }
  if (!live) {
    await toggle("游戏入口");
    await visible(page.locator("#slot0"), false);
    await visible(page.locator("#slot1"));
    await toggle("活动入口");
    await visible(page.locator("#slot1"), false);
    await visible(page.locator("#slot2"));
    assert.equal((await check()).totals["标题"], 1);
    await visible(page.locator(".feed-card"));
    await set({ titles: "备份样本", zones: "游戏" });
    await ui.bringToFront();
    await ui.locator(".tabs button").filter({ hasText: "分区" }).click();
    await ui.locator("li span").getByText("游戏", { exact: true }).waitFor();
    await mkdir("output/playwright", { recursive: true });
    await ui.locator(".saved").waitFor({ state: "hidden" });
    await ui.screenshot({
      path: "output/playwright/pages.png",
      fullPage: true,
      timeout: 30000,
    });
    const [file] = await Promise.all([
      ui.waitForEvent("download"),
      ui.getByText("导出规则", { exact: true }).click(),
    ]);
    const buffer = await readFile(await file.path());
    assert.ok(!("lookup" in JSON.parse(buffer).rules));
    const upload = (buffer) =>
      ui.locator("input[type=file]").setInputFiles({
        name: "backup.json",
        mimeType: "application/json",
        buffer,
      });
    await set({ titles: "新规则", popular: false });
    await upload(Buffer.from("invalid"));
    await ui.getByText("文件不是有效的 JSON").waitFor();
    await upload(buffer);
    await ui.getByText("取消", { exact: true }).click();
    const read = () =>
      ui.evaluate(() => chrome.storage.local.get(["titles", "popular"]));
    assert.equal((await read()).titles, "新规则");
    await upload(buffer);
    await ui.getByText("确认替换", { exact: true }).click();
    await ui.getByText("已恢复屏蔽规则").waitFor();
    assert.deepEqual(await read(), { titles: "备份样本", popular: false });
    assert.equal(calls.length, 2);
  }
  console.log(
    "PASS",
    live ? "live" : "offline",
    "page scope, rules, counters, reveal, undo, cleanup",
    ctx.browser().version(),
  );
} finally {
  await ctx.close();
}
