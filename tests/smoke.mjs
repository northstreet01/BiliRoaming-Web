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
  const fill = (name, value) =>
    settings.getByLabel(name, { exact: true }).fill(value);
  const save = async () => {
    await settings.getByText("保存并应用").click();
    await settings.getByText("已保存到本机").waitFor();
  };
  await fill("最低播放量", "10000");
  await settings
    .getByLabel("UP 主最低等级")
    .selectOption({ label: "Lv4 及以上" });
  await fill("屏蔽分区", "游戏");
  await save();
  await settings.evaluate(() => window.scrollTo(0, 0));
  await settings.screenshot({ path: `${folder}/settings.png` });
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 384, height: 560 });
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.locator("input[type=number]").waitFor();
  await popup.screenshot({ path: `${folder}/popup.png` });
  function card(id, attrs, views) {
    return `<div id="${id}" class="feed-card"><div class="bili-video-card" ${attrs}><h3 class="bili-video-card__info--tit"><a href="/video/av${id.slice(1)}">示例卡 ${id}</a></h3><a class="bili-video-card__info--owner" href="https://space.bilibili.com/${id.slice(1)}">作者</a><span class="bili-video-card__stats--text">${views}</span></div></div>`;
  }
  const body = `<main class="recommended-container_floor-aside"><div class="container">${card("v1", 'data-up-level="2"', "3万")}${card("v2", 'data-rname="游戏"', "1万")}${card("v3", "", "9999")}${card("v4", "", "1.2万")}${card("v5", 'data-rname="舞蹈" data-up-level="4"', "1万")}</div></main>`;
  const requests = [];
  await ctx.route("**/*", (route) => {
    const url = route.request().url();
    if (url === "https://www.bilibili.com/")
      return route.fulfill({ contentType: "text/html; charset=utf-8", body });
    requests.push(url);
    return route.abort();
  });
  await page.goto("https://www.bilibili.com/");
  const visible = async (id, yes) =>
    page.locator("#" + id).waitFor({ state: yes ? "visible" : "hidden" });
  await page.getByText("已隐藏 3 / 5").waitFor();
  await page.getByText("识别：播放 5/5 · 等级 2/5 · 分区 2/5").waitFor();
  for (let i = 1; i <= 5; i++) await visible("v" + i, i > 3);
  await page.getByText("暂时显示").click();
  await visible("v1", true);
  await page.getByText("恢复过滤").click();
  await visible("v1", false);
  await page
    .locator("#v1 .bili-video-card")
    .evaluate((e) => e.setAttribute("data-up-level", "5"));
  await visible("v1", true);
  await page
    .locator(".container")
    .evaluate(
      (e, html) => e.insertAdjacentHTML("beforeend", html),
      card("v6", "", "1"),
    );
  await page.getByText("已隐藏 3 / 6").waitFor();
  await settings.getByText("自定义网格").click();
  await fill("UID : 等级", "4:0");
  await save();
  await page.locator(".brw-grid").waitFor();
  await visible("v4", false);
  await settings.getByText("官方原版").click();
  await save();
  await page.locator(".brw-bar").waitFor({ state: "detached" });
  assert.equal(await page.locator(".brw-filtered,.brw-grid").count(), 0);
  await settings.getByText("原版增强").click();
  await save();
  await page.getByText("已隐藏 4 / 6").waitFor();
  await settings.getByLabel("启用等级或分区规则时", { exact: false }).check();
  await save();
  await page.getByText("已隐藏 5 / 6").waitFor();
  await fill("最低播放量", "50000");
  await save();
  await page.getByText("已隐藏 6 / 6").waitFor();
  await page.getByText("暂时显示").click();
  await visible("v2", true);
  await page.getByText("恢复过滤").click();
  await visible("v2", false);
  await page.evaluate(() => history.pushState(null, "", "/video/av42"));
  await page.locator(".brw-bar").waitFor({ state: "detached" });
  await visible("v4", true);
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  console.log(
    "PASS",
    ctx.browser().version(),
    "offline Chromium MV3: storage, modes, filter, counts, SPA, reuse, no fixture network calls",
  );
} finally {
  await ctx.close();
}
