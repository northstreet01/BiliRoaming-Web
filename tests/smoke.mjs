import { chromium } from "playwright-core";
import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
const dir = resolve("dist"),
  folder = "output/playwright";
await mkdir(folder, { recursive: true });
const ctx = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  executablePath: process.env.BRW_CHROMIUM || undefined,
  args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
});
try {
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  ctx.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("chrome://extensions/");
  const id = await page
    .locator("extensions-item")
    .filter({ hasText: "BiliRoaming" })
    .getAttribute("id");
  const settings = await ctx.newPage();
  settings.setDefaultTimeout(5000);
  await settings.goto(`chrome-extension://${id}/options.html`);
  const shot = (name) => `${folder}/${name}.png`;
  const popup = await ctx.newPage();
  popup.setDefaultTimeout(5500);
  await popup.setViewportSize({ width: 376, height: 620 });
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.getByText("未连接到当前标签页").waitFor();
  const requests = [];
  function card(n, attrs = "", views = "3万", title = "城市漫游 · 山海之间") {
    return `<div id="v${n}" class="feed-card"><div class="bili-feed-card"><div class="bili-video-card is-rcmd" ${attrs}><div class="cover"><span class="bili-video-card__stats--text">${views}</span><span class="bili-video-card__stats__duration">12:40</span></div><h3 class="bili-video-card__info--tit"><a href="/video/av${n}">${title}</a></h3><a class="bili-video-card__info--owner" href="https://space.bilibili.com/${1000 + n}"><span class="bili-video-card__info--author">山海记录员 ${n}</span></a></div></div></div>`;
  }
  const body = `<style>body{background:#f6f8fc;color:#303750;font:14px system-ui;margin:40px}.container>div:empty,.recommended-swipe{display:none}.container{display:grid;grid-template-columns:repeat(4,1fr);gap:20px}.bili-video-card{position:relative}.cover{display:flex;justify-content:space-between;align-items:end;padding:16px;height:160px;background:linear-gradient(150deg,#b8dcf7,#abb0e8 57%,#757cb9);color:white;border-radius:14px}h3{margin:10px 0 6px}a{color:inherit;text-decoration:none}.bili-video-card__info--owner{color:#747c92}</style><main class="recommended-container_floor-aside"><div class="container is-version8"><div class="recommended-swipe"><div class="feed-card">${card(99)}</div></div><div class="floor-single-card"></div><div class="bili-video-card"></div></div></main>`;
  await ctx.route("**/*", (route) => {
    const url = route.request().url();
    if (url === "https://www.bilibili.com/")
      return route.fulfill({ contentType: "text/html; charset=utf-8", body });
    requests.push(url);
    return route.abort();
  });
  await page.goto("https://www.bilibili.com/");
  await page.bringToFront();
  await popup.getByText("未识别到推荐卡片").waitFor();
  const insert = async (html) =>
    page
      .locator(".container")
      .evaluate((el, html) => el.insertAdjacentHTML("beforeend", html), html);
  await insert(
    card(1, 'data-up-level="2"') +
      card(2, 'data-rname="网络游戏"', "1万", "新手也能看懂的战术复盘") +
      card(3, "", "9999", "在山顶等一场日出") +
      card(4, "", "1.2万") +
      card(
        5,
        'data-rname="舞蹈" data-tname="街舞" data-up-level="4"',
        "1万",
        "雨天的街角 [V.1]",
      ),
  );
  const counts = (n, hit, hidden = hit) =>
    page.getByText(`扫描 ${n} 命中 ${hit} 已隐藏 ${hidden}`).waitFor();
  await counts(5, 0);
  assert.equal(await page.locator(".brw-more").count(), 5);
  const visible = async (n, yes) =>
    page.locator("#v" + n).waitFor({ state: yes ? "visible" : "hidden" });
  const number = async (name, v) => {
    const box = settings.getByLabel(name, { exact: true });
    await box.fill(v);
    await box.press("Enter");
  };
  await number("最低播放量", "10000");
  await counts(5, 1);
  await settings.getByLabel("UP 主最低等级").selectOption("4");
  await counts(5, 2);
  const choose = async (name) =>
    settings.locator(".tabs button").filter({ hasText: name }).click();
  const add = async (text) => {
    await settings.locator("form input").fill(text);
    await settings.locator("form input").press("Enter");
    await settings
      .locator("li span")
      .getByText(text, { exact: true })
      .waitFor();
  };
  await choose("分区");
  await add("游戏");
  await counts(5, 3);
  for (let i = 1; i <= 5; i++) await visible(i, i > 3);
  await choose("标题");
  for (const term of ["预告片", "抽奖合集", "直播回放"]) await add(term);
  await settings.getByRole("status").waitFor({ state: "hidden" });
  await settings.mouse.click(5, 5);
  await settings.screenshot({ path: shot("settings"), fullPage: true });
  await page.bringToFront();
  await popup.getByText("部分规则缺少数据").waitFor();
  await popup.getByText("分区信息不足：未开启补全 3").waitFor();
  await popup.locator(".popup").screenshot({ path: shot("popup") });
  const tab = (name) =>
    popup.locator(".views").getByRole("button", { name, exact: true }).click();
  const snapshot = () =>
    settings.evaluate(() => chrome.storage.local.get(null));
  const previous = await snapshot();
  await tab("命中规则");
  const rule = (text) =>
    popup.locator(".rule-hit").filter({ hasText: text }).locator("b");
  await rule("游戏").waitFor();
  assert.equal(await rule("游戏").innerText(), "1 张");
  assert.equal(await rule("预告片").innerText(), "0 张");
  await popup.getByText("刷新统计").click();
  assert.equal(await rule("低于 Lv4").innerText(), "1 张");
  assert.ok(!(await page.content()).includes("抽奖合集"));
  await popup.locator(".popup").screenshot({ path: shot("rules") });
  await tab("屏蔽视频");
  const video = (name) => popup.locator(".video-hit").filter({ hasText: name });
  const single = (name) => video(name).getByText("单独恢复").click();
  await single("山海记录员 2");
  await counts(5, 3, 2);
  await visible(2, true);
  await popup.getByText("已单独恢复 1 张").waitFor();
  assert.equal(await popup.locator(".stats b").last().innerText(), "3");
  await popup.locator(".popup").screenshot({ path: shot("analysis") });
  await page.locator(".brw-bar").getByText("临时显示").click();
  await counts(5, 3, 0);
  await page.locator(".brw-bar").getByText("恢复过滤").click();
  await counts(5, 3, 2);
  await visible(2, true);
  await insert(
    card(2, 'data-rname="网络游戏"', "1万").replace(
      'id="v2"',
      'id="duplicate"',
    ),
  );
  await counts(6, 4, 2);
  await video("山海记录员 2").getByText(/2 张/).waitFor();
  await video("山海记录员 2").getByText("重新屏蔽").click();
  await counts(6, 4);
  await visible(2, false);
  await page.locator("#duplicate").evaluate((el) => el.remove());
  await counts(5, 3);
  await single("山海记录员 3");
  await visible(3, true);
  await popup.getByText("取消全部恢复").click();
  await visible(3, false);
  assert.deepEqual(await snapshot(), previous);
  await tab("概览");
  console.log(
    "PASS popup: per-rule counts, duplicate IDs, restore/re-block, reveal, no storage writes",
  );
  await popup.getByText("临时显示").click();
  await counts(5, 3, 0);
  await visible(1, true);
  await page.locator(".brw-bar").getByText("恢复过滤").click();
  await visible(1, false);
  const open = async (n) => {
    const el = page.locator(`#v${n}`);
    await el.hover();
    await el.locator(".brw-more").click();
  };
  await page.locator("#v4 .brw-more").evaluate((el) => el.click());
  assert.equal(await page.locator(".brw-menu").count(), 0);
  await open(4);
  assert.deepEqual(
    await page.locator(".brw-menu button span").allTextContents(),
    ["标题", "UID", "UP 主"],
  );
  await page.keyboard.press("Escape");
  await open(5);
  const menu = page.locator(".brw-menu");
  await menu.waitFor();
  assert.deepEqual(await menu.locator("button span").allTextContents(), [
    "标题",
    "UID",
    "UP 主",
    "分区",
    "频道",
  ]);
  await menu.getByText("UID").hover();
  await menu.screenshot({ path: shot("menu") });
  await menu.getByText("UID").click();
  await visible(5, false);
  await counts(5, 4);
  await choose("UID");
  await settings.getByText("1005", { exact: true }).waitFor();
  await page.locator(".brw-toast button").click();
  await visible(5, true);
  await counts(5, 3);
  await choose("标题");
  await settings.getByRole("switch", { name: "正则模式" }).click();
  await open(5);
  await menu.getByText("标题", { exact: true }).click();
  await visible(5, false);
  await settings.getByText("雨天的街角 \\[V\\.1\\]").waitFor();
  await settings.locator("li").last().getByText("编辑").click();
  await add("^其他");
  await visible(5, true);
  await settings.locator("li").last().getByText("删除").click();
  await settings.getByText("^其他").waitFor({ state: "detached" });
  await page
    .locator("#v1 .bili-video-card")
    .evaluate((e) => e.setAttribute("data-up-level", "5"));
  await visible(1, true);
  await insert(`<section>${card(6, "", "1")}</section>`);
  await counts(6, 3);
  await page
    .locator("#v6")
    .evaluate((e) => e.style.setProperty("display", "block", "important"));
  await visible(6, true);
  await popup.getByText("有命中未隐藏").waitFor();
  await counts(6, 3, 2);
  await tab("屏蔽视频");
  await video("山海记录员 6")
    .getByText(/未隐藏/)
    .waitFor();
  await page.locator("#v6").evaluate((e) => e.removeAttribute("style"));
  await video("山海记录员 6")
    .getByText(/已隐藏/)
    .waitFor();
  await tab("概览");
  await settings.getByText("自定义网格").click();
  await page.locator(".brw-grid").waitFor();
  await settings.getByText("官方原版").click();
  await page.locator(".brw-bar").waitFor({ state: "detached" });
  assert.equal(
    await page.locator(".brw-more,.brw-filtered,.brw-grid").count(),
    0,
  );
  await settings.getByText("原版增强", { exact: true }).click();
  await counts(6, 3);
  await number("最低播放量", "50000");
  await counts(6, 6);
  // A late Bewly host may initially be just a top bar; a full home must replace, not duplicate, native scanning.
  await page.evaluate(() => {
    const host = document.createElement("div");
    host.id = "bewly";
    document.body.append(host);
  });
  await page.waitForTimeout(100);
  await page.locator("#bewly").evaluate((host) => {
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML =
      '<div id="bewly-wrapper"><aside><div class="video-card"><h3><a href="/video/BVother">旁栏</a></h3></div></aside></div>';
  });
  await counts(6, 6);
  const grid =
    '<div class="home-tabs-inside"><button class="tab-activated">个性推荐</button></div><div class="grid-adaptive"><div id="slot"><div class="video-card"><div class="group/cover"><div pos="absolute bottom-0 right-0">12:34</div></div><div class="group/desc"><h3><a href="/video/BV123">测试视频</a></h3><a class="channel-name" href="https://space.bilibili.com/776">测试作者</a><span id="stat">4.9 万次</span></div></div></div></div>';
  await page
    .locator("#bewly-wrapper")
    .evaluate(
      (x, h) => x.insertAdjacentHTML("beforeend", "<main>" + h + "</main>"),
      grid,
    );
  const slot = page.locator("#slot");
  await page.locator("#slot.brw-filtered").waitFor({ state: "attached" });
  assert.equal(await slot.isVisible(), false);
  assert.equal(await page.locator(".brw-more").count(), 1);
  assert.equal(await page.locator(".brw-bar,.brw-grid").count(), 0);
  await popup.getByText(/当前标签页.*BewlyBewly/).waitFor();
  await popup.getByText("临时显示", { exact: true }).click();
  await slot.waitFor();
  await popup.getByText("恢复过滤", { exact: true }).click();
  await slot.waitFor({ state: "hidden" });
  await tab("屏蔽视频");
  await popup.getByText(/缺少有效 ID/).waitFor();
  await slot.locator("h3 a").evaluate((a) => (a.href = "/video/av331"));
  await single("测试作者");
  await slot.waitFor();
  await slot.locator("h3 a").evaluate((a) => (a.href = "/video/av332"));
  await slot.waitFor({ state: "hidden" });
  await tab("概览");
  await page.locator("#stat").evaluate((n) => (n.textContent = "1.7 千万次"));
  await slot.waitFor();
  await slot.hover();
  await slot.locator(".brw-more").click();
  await menu.getByText("776", { exact: true }).waitFor();
  await menu.locator("summary").click();
  await menu.getByText("缺少等级、分区，对应条件无法判断。").waitFor();
  await slot.evaluate((n) => (n.dataset.categoryName = "应试教育"));
  await menu.getByText("知识 / 应试教育 · 卡片").waitFor();
  await slot.evaluate((n) => (n.dataset.categoryName = "射击游戏"));
  await slot.waitFor({ state: "hidden" });
  await menu.waitFor({ state: "detached" });
  await slot.evaluate((n) => delete n.dataset.categoryName);
  await slot.waitFor();
  await slot.hover();
  await slot.locator(".brw-more").click();
  await menu.locator("summary").waitFor();
  assert.equal(await menu.locator("details[open]").count(), 0);
  await slot
    .locator(".channel-name")
    .evaluate((n) => (n.href = "https://space.bilibili.com/777"));
  await menu.waitFor({ state: "detached" });
  await page.locator("#bewly-wrapper main").evaluate((el, h) => {
    el.innerHTML = h;
    el.querySelector(".grid-adaptive").classList.add(
      "video-card-grid-container",
    );
    el.querySelector("#stat").replaceWith(document.createTextNode(""));
    el.querySelector(".video-card").insertAdjacentHTML(
      "afterbegin",
      '<span class="cover-stat-danmaku">10</span><span class="video-card-cover-stats__item--duration">01:05</span>',
    );
  }, grid);
  await popup.getByText(/当前标签页.*BewlyCat/).waitFor();
  await slot.waitFor(); // no view count, do not filter by danmaku
  await slot
    .locator(".video-card")
    .evaluate((n) =>
      n.insertAdjacentHTML(
        "beforeend",
        '<span class="cover-stat-view">1.1 万</span>',
      ),
    );
  await slot.waitFor({ state: "hidden" });
  await slot.locator("h3 a").evaluate((a) => (a.href = "/video/av333"));
  await tab("屏蔽视频");
  await single("测试作者");
  await slot.waitFor();
  await page
    .locator(".tab-activated")
    .evaluate((n) => (n.textContent = "正在关注"));
  await slot.waitFor();
  await popup.getByText("当前不是个性推荐").waitFor();
  await page
    .locator(".tab-activated")
    .evaluate((n) => (n.textContent = "个性推荐"));
  await slot.waitFor({ state: "hidden" });
  await settings.getByText("自定义网格", { exact: true }).click();
  await slot.waitFor({ state: "hidden" });
  assert.equal(await page.locator(".brw-grid,.brw-bar").count(), 0);
  await settings.getByText("官方原版", { exact: true }).click();
  await slot.waitFor();
  assert.equal(await page.locator(".brw-more,.brw-filtered").count(), 0);
  assert.equal(
    await page
      .locator("#bewly")
      .evaluate((h) => h.shadowRoot.adoptedStyleSheets.length),
    0,
  );
  await settings.getByText("原版增强", { exact: true }).click();
  await slot.waitFor({ state: "hidden" });
  await page.locator("#bewly").evaluate((h) => h.remove());
  await counts(6, 6);
  console.log(
    "PASS Bewly adapters: delayed shadow, menu, reuse, tab scope, mode cleanup, native fallback",
  );
  await page.evaluate(() => history.pushState(null, "", "/video/av42"));
  await page.locator(".brw-bar").waitFor({ state: "detached" });
  await visible(5, true);
  await popup.getByText("当前页面未开启联动").waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  console.log(
    "PASS",
    ctx.browser().version(),
    "offline MV3: live counters, menu, undo, edit, regex, migration-safe updates, modes, SPA, CSS override, zero fixture network calls",
  );
} finally {
  await ctx.close();
}
