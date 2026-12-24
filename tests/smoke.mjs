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
      card(2, 'data-rname="网络游戏"', "1万") +
      card(3, "", "9999") +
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
  await popup.locator(".popup").screenshot({ path: shot("popup") });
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
  await page.locator("#v6").evaluate((e) => e.removeAttribute("style"));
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
  await page.evaluate(() => history.pushState(null, "", "/video/av42"));
  await page.locator(".brw-bar").waitFor({ state: "detached" });
  await visible(5, true);
  await popup.getByText("当前不是 B 站首页").waitFor();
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
