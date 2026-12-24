import { compile, defaults, type Card } from "./filter.ts";
import { load } from "./storage.ts";
import { feeds, cells, extract } from "./cards.ts";
let settings = { ...defaults },
  decide = compile(settings),
  revealed = false;
let frame = 0,
  serial = 0;
const hidden = "brw-filtered",
  grid = "brw-grid";
const cards = new Map<HTMLElement, Card>();
const dirty = new Set<HTMLElement>();
const grids = new Set<HTMLElement>();
const bar = document.createElement("div");
bar.className = "brw-bar";
function part<K extends keyof HTMLElementTagNameMap>(tag: K, text = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  bar.append(el);
  return el;
}
part("strong", "推荐筛选");
const summary = part("span"),
  coverage = part("span"),
  toggle = part("button");
const nav = part("nav");
for (const [name, path] of [
  ["热门", "/v/popular/all"],
  ["动态", "https://t.bilibili.com/"],
  ["稍后再看", "/watchlater/list"],
]) {
  const link = document.createElement("a");
  link.textContent = name;
  link.href = path;
  nav.append(link);
}
const detail = part("small");
toggle.onclick = () => {
  revealed = !revealed;
  schedule();
};
function reset() {
  for (const el of cards.keys()) el.classList.remove(hidden);
  for (const el of grids) clearGrid(el);
  bar.remove();
  cards.clear();
  grids.clear();
  dirty.clear();
  revealed = false;
}
function clearGrid(el: HTMLElement) {
  el.classList.remove(grid);
  el.style.removeProperty("--brw-cols");
}
function onHome() {
  return location.pathname === "/" && settings.mode !== "original";
}
function setText(el: HTMLElement, value: string) {
  if (el.textContent !== value) el.textContent = value;
}
function render() {
  if (!onHome()) {
    reset();
    return;
  }
  const roots = Array.from(
    document.querySelectorAll<HTMLElement>(feeds),
  ).filter((r) => r.querySelector(`:scope > :is(${cells})`));
  if (!roots.length) {
    reset();
    return;
  }
  const mounted = new Set<HTMLElement>();
  const custom = settings.mode === "custom";
  for (const root of roots) {
    for (const child of root.querySelectorAll<HTMLElement>(
      `:scope > :is(${cells})`,
    )) {
      mounted.add(child);
      if (!cards.has(child) || dirty.has(child))
        cards.set(child, extract(child));
    }
    if (custom) {
      grids.add(root);
      root.classList.add(grid);
      root.style.setProperty("--brw-cols", String(settings.columns));
    }
  }
  for (const el of grids)
    if (!custom || !roots.includes(el)) {
      clearGrid(el);
      grids.delete(el);
    }
  dirty.clear();
  let total = 0,
    levels = 0,
    zones = 0,
    plays = 0,
    count = 0;
  const reasons = new Map<string, number>();
  for (const [el, c] of cards) {
    if (!mounted.has(el)) {
      el.classList.remove(hidden);
      cards.delete(el);
      continue;
    }
    const hit = decide(c);
    if (!c.ad && !c.live) {
      total++;
      if (hit.level != null) levels++;
      if (hit.category) zones++;
      if (c.views != null) plays++;
    }
    el.classList.toggle(hidden, !!hit.reason && !revealed);
    if (hit.reason) {
      count++;
      reasons.set(hit.reason, (reasons.get(hit.reason) ?? 0) + 1);
    }
  }
  const root = roots[0];
  if (bar.nextElementSibling !== root) root.before(bar);
  bar.classList.toggle("brw-custom", custom);
  nav.hidden = !custom;
  setText(
    summary,
    !settings.enabled
      ? "过滤已暂停"
      : `${revealed ? "命中" : "已隐藏"} ${count} / ${cards.size}`,
  );
  setText(
    coverage,
    `识别：播放 ${plays}/${total} · 等级 ${levels}/${total} · 分区 ${zones}/${total}`,
  );
  toggle.hidden = !count && !revealed;
  setText(toggle, revealed ? "恢复过滤" : "暂时显示");
  const misses = [];
  if (settings.minLevel && levels < total) misses.push("等级");
  if (settings.zones.trim() && zones < total) misses.push("分区");
  const labels = Array.from(reasons, ([name, n]) => `${name} ${n}`);
  if (misses.length && settings.enabled)
    labels.push(
      `${misses.join("、")}有缺失，${settings.hideUnknown ? "按未知隐藏" : "缺失项跳过"}`,
    );
  setText(detail, labels.join("  ·  "));
  detail.hidden = !labels.length;
}
function schedule() {
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = 0;
      try {
        render();
      } catch {
        reset();
      }
    });
}
const observer = new MutationObserver((records) => {
  if (!onHome()) {
    if (bar.isConnected) schedule();
    return;
  }
  let update = false;
  for (const record of records) {
    const node =
      record.target instanceof Element
        ? record.target
        : record.target.parentElement;
    if (!node || bar.contains(node)) continue;
    const el = node.closest<HTMLElement>(cells);
    if (el) {
      dirty.add(el.closest<HTMLElement>(".feed-card,.bili-feed-card") ?? el);
      update = true;
    } else if (
      record.type === "childList" &&
      (grids.has(node as HTMLElement) ||
        node.matches(feeds) ||
        [...record.addedNodes, ...record.removedNodes].some(
          (n) =>
            n instanceof Element &&
            (n === bar ||
              n.matches(feeds) ||
              n.matches(cells) ||
              n.querySelector(feeds)),
        ))
    )
      update = true;
  }
  if (update) schedule();
});
function navigate() {
  observer.disconnect();
  reset();
  if (onHome()) {
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        "href",
        "title",
        "data-rname",
        "data-tname",
        "data-category-name",
        "data-up-level",
        "data-author-level",
        "data-play-count",
      ],
    });
    schedule();
  }
}
async function refresh() {
  const token = ++serial;
  try {
    const s = await load();
    if (token !== serial) return;
    settings = s;
    decide = compile(s);
    navigate();
  } catch {
    if (token === serial) {
      observer.disconnect();
      reset();
    }
  }
}
chrome.storage.onChanged.addListener((_, area) => {
  if (area === "local") void refresh();
});
window.addEventListener("popstate", navigate);
window.addEventListener("pageshow", navigate);
(window as Window & { navigation?: EventTarget }).navigation?.addEventListener(
  "currententrychange",
  navigate,
);
void refresh();
