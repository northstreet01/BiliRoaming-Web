import { clearPacking, packCat } from "./packing.ts";
import { lists, pageType, readList } from "./pages.ts";
import { createLocal, readFeed } from "./local.ts";
import { createLookup } from "./lookup.ts";
import { createRefill, refillLabel } from "./refill.ts";
import { compile, defaults, type Card } from "./filter.ts";
import { bewlyHome, bewlyChanged, readBewly, styleBewly } from "./bewly.ts";
import { createReview, type Inspection } from "./review.ts";
import { load } from "./storage.ts";
import { cells, discover, extract, outer } from "./cards.ts";
import {
  attach,
  detach,
  tag,
  cleanup,
  dismiss,
  invalidate,
  isOpen,
  updateMenu,
} from "./menu.ts";
import {
  coverage,
  diagnose,
  emptyReport,
  status,
  viewSummary,
  levelSummary,
  zoneSummary,
} from "./report.ts";
let settings = { ...defaults },
  decide = compile(settings),
  report = emptyReport("loading");
let revealed = false,
  frame = 0,
  serial = 0;
const review = createReview();
const refill = createRefill(schedule);
const lookup = createLookup(schedule);
const local = createLocal();
const raw = new Map<HTMLElement, Card>();
const cards = new Map<HTMLElement, Card>();
const buttons = new Map<HTMLElement, HTMLButtonElement>();
const grids = new Set<HTMLElement>();
const dirty = new Set<HTMLElement>();
const bar = tag("div", "", "brw-bar");
const title = tag("strong", "漫游屏蔽"),
  counts = tag("span"),
  warning = tag("span", "", "brw-warn"),
  details = tag("div", "", "brw-details");
const toggle = tag("button"),
  expand = tag("button", "查看详情");
const nav = tag("nav");
for (const [name, path] of [
  ["热门", "/v/popular/all"],
  ["动态", "https://t.bilibili.com/"],
  ["稍后再看", "/watchlater/list"],
]) {
  const link = tag("a", name);
  link.href = path;
  nav.append(link);
}
bar.append(title, counts, warning, nav, toggle, expand, details);
details.hidden = true;
expand.onclick = () => {
  details.hidden = !details.hidden;
  expand.textContent = details.hidden ? "查看详情" : "收起详情";
};
toggle.onclick = () => {
  revealed = !revealed;
  refill.reset();
  schedule();
};
function clearGrid(el: HTMLElement) {
  el.classList.remove("brw-grid");
  el.style.removeProperty("--brw-cols");
  grids.delete(el);
}
function clearCard(el: HTMLElement) {
  el.classList.remove("brw-filtered", "brw-measure");
  const btn = buttons.get(el);
  if (btn) detach(btn);
  buttons.delete(el);
  cards.delete(el);
  raw.delete(el);
}
let shadow: ShadowRoot | null = null;
let retry = 0;
function setShadow(next: ShadowRoot | null) {
  if (shadow === next) return;
  revealed = false;
  review.reset();
  if (shadow) {
    styleBewly(shadow, false);
    shadow.removeEventListener("scroll", afterScroll, true);
    shadow.removeEventListener("scroll", dismiss, true);
  }
  shadow = next;
  shadow?.addEventListener("scroll", afterScroll, true);
  shadow?.addEventListener("scroll", dismiss, true);
}
function reset() {
  clearPacking();
  cancelAnimationFrame(eagerFrame);
  eagerFrame = 0;
  review.reset();
  lookup.reset();
  local.reset();
  clearTimeout(scrollTimer);
  scrollTimer = 0;
  refill.reset();
  shadowObserver.disconnect();
  clearTimeout(retry);
  setShadow(null);
  for (const el of cards.keys()) clearCard(el);
  for (const el of grids) clearGrid(el);
  bar.remove();
  cleanup();
  dirty.clear();
  revealed = false;
}
function scope() {
  const type = pageType(location.pathname);
  return type && (type === "home" || settings[type]) ? type : undefined;
}
function setText(el: HTMLElement, value: string) {
  if (el.textContent !== value) el.textContent = value;
}
function render() {
  const type = scope();
  if (!type || settings.mode === "original") return;
  const list = type !== "home";
  const host = list ? null : document.getElementById("bewly");
  setShadow(host?.shadowRoot ?? null);
  clearTimeout(retry);
  // attachShadow itself does not emit a light DOM mutation.
  if (host && !shadow) retry = window.setTimeout(schedule, 1000);
  const bewly = bewlyHome(shadow);
  if (shadow) styleBewly(shadow, !!bewly?.recommended);
  if (bewly) bar.remove();
  if (bewly && !bewly.recommended) revealed = false;
  const mounted = list
      ? new Set(document.querySelectorAll<HTMLElement>(lists[type].selector))
      : (bewly?.mounted ?? discover(settings.banner && settings.enabled)),
    roots = new Set<HTMLElement>();
  for (const el of cards.keys()) if (!mounted.has(el)) clearCard(el);
  for (const el of mounted) {
    if (!cards.has(el) || dirty.has(el)) {
      const c = list ? readList(el, type) : bewly ? readBewly(el) : extract(el);
      // Skip skeletons, blank floor slots and recycled placeholders.
      if (!c.title && !c.author && !c.ad && !c.live && !c.kind) {
        if (cards.has(el)) clearCard(el);
        continue;
      }
      const old = raw.get(el),
        btn = buttons.get(el);
      if (
        btn &&
        old &&
        (old.video !== c.video ||
          old.uid !== c.uid ||
          old.title !== c.title ||
          old.author !== c.author)
      )
        invalidate(btn);
      raw.set(el, c);
    }
    if (el.parentElement) roots.add(el.parentElement);
  }
  if (!settings.enabled || !raw.size) local.reset();
  const projected =
    settings.enabled && raw.size
      ? local.project(raw, type === "popular" ? [] : readFeed())
      : raw;
  let reused = 0;
  for (const [el, c] of projected) {
    if (c !== raw.get(el)) reused++;
    cards.set(el, settings.lookup && settings.enabled ? lookup.project(c) : c);
  }
  dirty.clear();
  const custom = !list && !bewly && settings.mode === "custom";
  for (const el of grids) if (!custom || !roots.has(el)) clearGrid(el);
  if (custom)
    for (const root of roots) {
      if (
        !root.matches(
          ".container,.bili-feed4-layout,.recommend-container,.recommended-container",
        ) &&
        root.querySelectorAll(`:scope > :is(${cells})`).length < 2
      )
        continue;
      grids.add(root);
      root.classList.add("brw-grid");
      root.style.setProperty("--brw-cols", String(settings.columns));
    }
  const environment = list ? lists[type].name : (bewly?.name ?? "B 站原生");
  if (
    environment !== report.environment ||
    (bewly && !bewly.recommended && report.state !== "otherTab")
  )
    review.reset();
  review.begin();
  if (!cards.size) {
    clearPacking();
    review.finish();
    lookup.pause();
    if (bewly && !bewly.recommended) refill.reset();
    else refill.pause();
    report = emptyReport(bewly && !bewly.recommended ? "otherTab" : "empty");
    report.environment = environment;
    bar.remove();
    return;
  }
  const result = emptyReport("ready");
  result.environment = environment;
  result.home = !list;
  result.scanned = cards.size;
  result.revealed = revealed;
  const { matches, hidden } = review;
  const restoredCards = new Set<HTMLElement>();
  let opened:
    | { btn: HTMLElement; card: Card; el: HTMLElement; reason: string }
    | undefined;
  for (const [el, c] of cards) {
    const reason = decide(c);
    const restored = !!reason && review.record(el, c, reason);
    const filtered = !!reason && !revealed && !restored;
    el.classList.toggle("brw-filtered", filtered);
    if (restored) restoredCards.add(el);
    if (reason) {
      result.reasons[reason] = (result.reasons[reason] ?? 0) + 1;
    }
    let btn = buttons.get(el);
    if (!settings.enabled || (!c.title && !c.uid && !c.author)) {
      if (btn) {
        detach(btn);
        buttons.delete(el);
      }
      continue;
    }
    if (!btn || !el.contains(btn)) {
      if (btn) detach(btn);
      btn = attach(el, () => cards.get(el), schedule);
      buttons.set(el, btn);
    }
    if (isOpen(btn)) {
      if (filtered) dismiss();
      else opened = { btn, card: c, el, reason };
    }
    if (!btn.parentElement?.classList.contains("brw-host"))
      btn.parentElement?.classList.add("brw-host");
    const mark = !filtered && reason;
    btn.classList.toggle("brw-hit", !!mark);
    setText(btn, mark ? `命中 · ${mark}` : "•••");
  }
  review.finish();
  if (environment === "BewlyCat" && settings.enabled && !revealed)
    packCat(roots);
  else if (environment === "BewlyCat" || report.environment === "BewlyCat")
    clearPacking();
  result.matched = matches.size;
  result.restored = restoredCards.size;
  // Read after all writes. A site's !important style can override the extension.
  for (const el of matches.keys()) {
    if (!el.classList.contains("brw-filtered")) continue;
    const style = getComputedStyle(el);
    if (
      style.display === "none" ||
      (el.matches(".brw-measure,.brw-collapsed") &&
        style.visibility === "hidden")
    )
      hidden.add(el);
  }
  result.hidden = hidden.size;
  for (const [el, c] of cards)
    if (!c.kind && !c.ad && !c.live && !hidden.has(el)) result.kept++;
  const target = opened?.card;
  const menuVideo =
    target &&
    (!target.subcategory || (list && !target.uid)) &&
    !target.ad &&
    !target.live &&
    !target.kind
      ? target.video
      : undefined;
  const zoneField = target?.subcategory
    ? "UID"
    : target?.category
      ? "子分区"
      : "分区";
  result.lookup = lookup.update(
    cards,
    settings,
    menuVideo,
    list,
    restoredCards,
    decide,
  );
  result.reused = reused;
  result.requests = lookup.requests;
  if (opened)
    updateMenu(
      opened.btn,
      // Quick-add can use the requested fields without filtering half a page.
      lookup.project(opened.card, true),
      !menuVideo
        ? ""
        : `${zoneField}：${lookup.detailState(opened.card, settings.lookup)}`,
      diagnose(
        settings,
        opened.card,
        raw.get(opened.el)!,
        projected.get(opened.el)!,
        opened.reason,
        lookup,
      ),
    );
  coverage(result, settings, [...cards.values()], lookup);
  result.refill = refill.update(
    cards,
    settings.enabled && result.hidden > 0,
    result.environment,
    type,
    lookup.filtering,
    restoredCards,
  );
  report = result;
  if (bewly || list) return;
  const root = roots.values().next().value!;
  if (bar.nextElementSibling !== root) root.before(bar);
  nav.hidden = !custom;
  setText(
    title,
    settings.enabled ? "漫游屏蔽" : settings.ads ? "仅去推广" : "过滤已暂停",
  );
  setText(
    counts,
    `扫描 ${result.scanned}　命中 ${result.matched}　已隐藏 ${result.hidden}${result.restored ? `　单独恢复 ${result.restored}` : ""}`,
  );
  const miss = result.missing.length
    ? `字段识别不足：${result.missing.join("、")}`
    : "";
  setText(
    warning,
    revealed || result.hidden + result.restored < result.matched
      ? status(result)
      : refillLabel(result.refill, result.home) || result.lookup || miss,
  );
  warning.hidden = !warning.textContent;
  toggle.hidden = !revealed && !result.matched;
  setText(toggle, revealed ? "恢复过滤" : "临时显示");
  const reasons = Object.entries(result.reasons)
    .map(([k, n]) => `${k} ${n}`)
    .join(" · ");
  const fields = Object.entries(result.fields)
    .map(([k, n]) => `${k} ${n}/${result.totals[k]}`)
    .join("　");
  const gaps = [zoneSummary(result), levelSummary(result)]
    .filter(Boolean)
    .join("\n");
  setText(
    details,
    `${reasons ? "命中原因：" + reasons : "尚未命中规则"}\n字段识别：${fields}\n${viewSummary(result)}${gaps ? "\n" + gaps : ""}\n本地补齐 ${result.reused} 张 · 本页补查 ${result.requests} 次\n缺失字段跳过对应条件。鼠标移到封面左上角，点 ••• 添加屏蔽。`,
  );
}
function run() {
  observer.disconnect();
  shadowObserver.disconnect();
  try {
    render();
  } catch {
    reset();
    report = emptyReport("error");
  } finally {
    watch();
  }
}
function schedule() {
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = 0;
      run();
    });
}
// A feed can insert cards *inside* its animation callback. Deferring that
// mutation to another animation frame paints unfiltered cards once. Process
// one insertion batch in the current microtask checkpoint; coalesce further
// mutations until the next frame, including changes from the other observer.
let eagerFrame = 0;
function cardsChanged(records: MutationRecord[]) {
  if (
    eagerFrame ||
    scope() !== "home" ||
    document.hidden ||
    !records.some((r) => r.addedNodes.length || r.attributeName === "href")
  ) {
    schedule();
    return;
  }
  eagerFrame = requestAnimationFrame(() => {
    eagerFrame = 0;
  });
  queueMicrotask(() => {
    if (!eagerFrame || !scope() || settings.mode === "original") return;
    cancelAnimationFrame(frame);
    frame = 0;
    run();
  });
}
const shadowObserver = new MutationObserver((records) => {
  if (bewlyChanged(records, dirty)) cardsChanged(records);
});
const observer = new MutationObserver((records) => {
  let update = false;
  const type = scope();
  if (!type) return;
  const list = type !== "home";
  const candidates = list ? lists[type].selector : cells + ",#bewly";
  const changed = list
    ? type === "related"
      ? ".video-page-card-small,.rec-footer"
      : ".video-card"
    : candidates + ",.load-more-anchor";
  for (const r of records) {
    const node =
      r.target instanceof Element ? r.target : r.target.parentElement;
    if (!node || node.closest(".brw-bar,.brw-menu,.brw-toast,.brw-more"))
      continue;
    // Never rescan recommendations on each playback tick, danmaku or comment.
    if (!list && node.parentElement?.closest(".recommended-swipe")) continue;
    if (
      !list &&
      node.matches(".recommended-swipe") &&
      r.attributeName !== "class"
    )
      continue;
    if (
      list &&
      node.closest("#bilibili-player,.bpx-player-container,bili-comments")
    )
      continue;
    const el = list ? node.closest<HTMLElement>(candidates) : outer(node);
    if (el) {
      dirty.add(el);
      update = true;
    } else if (
      (type === "related" && node.closest(".recommend-list-v1 .rec-footer")) ||
      (!list && (node.id === "bewly" || node.matches(".load-more-anchor"))) ||
      cards.has(node as HTMLElement) ||
      (r.attributeName === "class" && node.querySelector(candidates)) ||
      [...r.addedNodes, ...r.removedNodes].some(
        (n) =>
          n instanceof Element &&
          (n === bar || n.matches(changed) || n.querySelector(changed)),
      )
    )
      update = true;
  }
  if (update) cardsChanged(records);
});
function watch() {
  if (scope() && settings.mode !== "original") {
    if (shadow)
      shadowObserver.observe(shadow, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: [
          "class",
          "href",
          "data-active",
          "data-index",
          "style",
          "data-meta-priority",
          "data-tid-v2",
          "data-play-count",
          "data-category-name",
          "i-mingcute:cellphone-2-line",
          "i-mingcute:movie-line",
          "data-rname",
          "data-tname",
          "data-channel-name",
          "data-rcmd-reason",
          "data-up-level",
          "data-author-level",
          "title",
          "hidden",
          "aria-hidden",
        ],
      });
    // At document_start the parser may not have created <body> yet.
    observer.observe(document.body ?? document, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        "class",
        "href",
        "title",
        "data-rname",
        "data-tname",
        "data-channel-name",
        "data-rcmd-reason",
        "data-category-name",
        "data-up-level",
        "data-author-level",
        "data-tid-v2",
        "data-play-count",
        ...(scope() === "related"
          ? [
              "hidden",
              "disabled",
              "aria-disabled",
              "aria-busy",
              "aria-expanded",
            ]
          : []),
      ],
    });
  }
}
function navigate() {
  observer.disconnect();
  cancelAnimationFrame(frame);
  frame = 0;
  reset();
  report = emptyReport(
    !scope()
      ? pageType(location.pathname)
        ? "disabled"
        : "away"
      : settings.mode === "original"
        ? "original"
        : "loading",
  );
  if (report.state === "loading") {
    watch();
    schedule();
  }
}
async function refresh() {
  const token = ++serial;
  try {
    const next = await load();
    if (token !== serial) return;
    const previousScope = scope();
    const modeChanged = settings.mode !== next.mode;
    clearPacking();
    refill.reset();
    if (!next.lookup || !next.enabled) lookup.clearCache();
    else if (settings.verifyViews && !next.verifyViews) lookup.pause();
    review.reset();
    settings = next;
    decide = compile(settings);
    if (modeChanged || previousScope !== scope() || report.state !== "ready")
      navigate();
    else schedule();
  } catch {
    if (token === serial) {
      observer.disconnect();
      cancelAnimationFrame(frame);
      frame = 0;
      reset();
      report = emptyReport("error");
    }
  }
}
chrome.runtime.onMessage.addListener((m, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  const inspect = m?.type === "brw-inspect" || m?.type === "brw-restore";
  if (
    !inspect &&
    !["brw-status", "brw-reveal", "brw-refill", "brw-lookup"].includes(m?.type)
  )
    return;
  if (
    report.state === "ready" ||
    report.state === "empty" ||
    report.state === "otherTab"
  ) {
    if (m.type === "brw-lookup") lookup.more();
    if (m.type === "brw-refill" && !report.home) refill.reset();
    if (m.type === "brw-reveal" && report.state === "ready") {
      revealed = !revealed;
      refill.reset();
    }
    run();
  }
  if (!inspect) return respond(report);
  // Use the same fresh slot and CSS measurements as brw-status. Only accept
  // commands for a still-matching video in this page and configuration.
  if (
    m.type === "brw-restore" &&
    report.state === "ready" &&
    review.change(m.session, m.id, m.restore)
  )
    run();
  const inspection: Inspection = { session: review.session };
  if (report.state === "ready") {
    if (m.view === "rules")
      inspection.rules = decide.countHits(
        [...review.matches.values()].map(({ card }) => card),
      );
    else inspection.videos = review.videos();
  }
  respond({ ...report, inspection });
});
chrome.storage.onChanged.addListener((_, area) => {
  if (area === "local") void refresh();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    refill.pause();
    lookup.pause();
  } else if (scope() && settings.mode !== "original") schedule();
});
let scrollTimer = 0;
function afterScroll(event: Event) {
  if (
    !event.isTrusted ||
    (!report.hidden && !settings.lookup) ||
    !settings.enabled
  )
    return;
  // Throttle rather than waiting for a continuous scroll to stop.
  if (!scrollTimer)
    scrollTimer = window.setTimeout(() => {
      scrollTimer = 0;
      schedule();
    }, 120);
}
// A short or completely filtered grid can have no scroll range. Observe
// intent without consuming input or moving the document/Bewly viewport.
function downward(event: Event, allowRefill = true) {
  if (
    !event.isTrusted ||
    event.defaultPrevented ||
    document.hidden ||
    !settings.enabled ||
    !report.home ||
    (!report.hidden && !settings.lookup) ||
    revealed
  )
    return;
  for (const el of event.composedPath()) {
    if (el === document.body || el === document.documentElement) break;
    if (!(el instanceof HTMLElement)) continue;
    if (el.matches("[data-overlayscrollbars-viewport]")) break;
    if (
      el.isContentEditable ||
      el.matches(
        "input,textarea,select,dialog,[role=textbox],[role=dialog],.brw-menu,.brw-toast",
      )
    )
      return;
    if (event instanceof KeyboardEvent && el.matches("button,[role=button]"))
      return;
    if (
      el.scrollHeight > el.clientHeight &&
      /^(auto|scroll)$/.test(getComputedStyle(el).overflowY) &&
      !el.matches("main,#bewly-wrapper,#bewly")
    )
      return;
  }
  // There may be zero hidden cards until the first batch is committed.
  if (settings.lookup) lookup.down();
  if (allowRefill && report.hidden) refill.down();
}
window.addEventListener(
  "wheel",
  (e) => {
    if (e.isTrusted && e.deltaY < -Math.abs(e.deltaX)) lookup.endScroll();
    if (
      !e.ctrlKey &&
      !e.shiftKey &&
      !e.altKey &&
      !e.metaKey &&
      e.deltaY > Math.abs(e.deltaX)
    )
      downward(e);
  },
  { passive: true },
);
window.addEventListener("keydown", (e) => {
  if (
    !e.isComposing &&
    !e.ctrlKey &&
    !e.shiftKey &&
    !e.altKey &&
    !e.metaKey &&
    ["PageDown", "End", "ArrowDown", " "].includes(e.key)
  )
    downward(e, !e.repeat);
  else if (e.isTrusted && ["PageUp", "ArrowUp", "Home"].includes(e.key))
    lookup.endScroll();
});
let touchY: number | undefined,
  firstMove = true;
window.addEventListener(
  "touchstart",
  (e) => {
    firstMove = true;
    touchY =
      e.isTrusted && e.touches.length === 1 ? e.touches[0].clientY : undefined;
  },
  { passive: true },
);
window.addEventListener(
  "touchmove",
  (e) => {
    if (e.touches.length !== 1) touchY = undefined;
    if (!e.isTrusted || touchY === undefined) return;
    const delta = touchY - e.touches[0].clientY;
    if (Math.abs(delta) <= 12) return;
    touchY = e.touches[0].clientY;
    if (delta < 0) return lookup.endScroll();
    downward(e, firstMove);
    firstMove = false;
  },
  { passive: true },
);
window.addEventListener("scroll", afterScroll);
window.addEventListener("resize", afterScroll);
// Page-owned feed metadata may be installed after the first DOM scan.
window.addEventListener(
  "DOMContentLoaded",
  () => {
    if (scope() && settings.mode !== "original") schedule();
  },
  { once: true },
);
window.addEventListener("popstate", navigate);
window.addEventListener("pagehide", () => {
  review.reset();
  lookup.reset();
  local.reset();
});
window.addEventListener("pageshow", (e) => {
  if (e.persisted) void refresh();
});
(window as Window & { navigation?: EventTarget }).navigation?.addEventListener(
  "currententrychange",
  navigate,
);
void refresh();
