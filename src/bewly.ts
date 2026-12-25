import { labels } from "./pages.ts";
import { authorLevel, cardZone } from "./fields.ts";
import { videoId, cardKind } from "./metadata.ts";
import { duration, playCount, type Card } from "./filter.ts";

// The two extensions share a host ID. A top bar alone is not a replacement homepage.
const grid =
  ":is(.grid-adaptive,.grid-two-columns,.grid-one-column,.video-card-grid-container)";
const slot = `${grid} > *`;
const titleLink =
  'h3 a:is([href*="/video/"],[href*="/bangumi/play/"],[href*="/read/cv"],[href^="https://live.bilibili.com/"],[href^="//live.bilibili.com/"])';
const tabs = ".home-tabs-inside";
export function bewlyHome(root: ShadowRoot | null) {
  if (!root) return;
  const section =
    root.querySelector("#bewly-wrapper .home-page main") ??
    root.querySelector(`#bewly-wrapper ${tabs}`)?.closest("main") ??
    root.querySelector(`#bewly-wrapper main main ${grid}`)?.closest("main");
  if (!section) return;
  const active = section
    .querySelector(`${tabs} :is(.tab-activated,[data-active="true"])`)
    ?.textContent?.trim();
  const recommended =
    !active || /^(个性推荐|為你推薦|估你心水|For you)$/i.test(active);
  const name =
    root.host.classList.contains("bewly-viewport-host") ||
    section.querySelector(".video-card-grid-container,.home-tab-button")
      ? "BewlyCat"
      : "BewlyBewly";
  const mounted = new Set<HTMLElement>();
  if (recommended) {
    for (const el of section.querySelectorAll<HTMLElement>(slot)) {
      if (
        el.closest('[hidden],[aria-hidden="true"],aside,dialog') ||
        el.classList.contains("video-card-spacer")
      )
        continue;
      const link = el.querySelector<HTMLAnchorElement>(
        `.video-card ${titleLink}`,
      );
      if (
        link &&
        (!link.href.startsWith("https://live.bilibili.com/") ||
          liveRoom(link.href))
      )
        mounted.add(el);
    }
  }
  return { name, recommended, mounted };
}

const liveRoom = (href?: string) =>
  !!href &&
  /^https:\/\/live\.bilibili\.com\/[1-9]\d{0,15}\/?(?:[?#]|$)/.test(href);

export function readBewly(el: HTMLElement): Card {
  const card = el.querySelector<HTMLElement>(".video-card")!;
  const author = card.querySelector<HTMLAnchorElement>("a.channel-name");
  const space = author?.href
    ? author
    : card.querySelector<HTMLAnchorElement>('a[href*="//space.bilibili.com/"]');
  const uid = space?.href.match(
    /^https?:\/\/space\.bilibili\.com\/([1-9]\d*)(?:[/?#]|$)/,
  )?.[1];
  const text = (selector: string) =>
    card.querySelector(selector)?.textContent?.trim() || undefined;
  // Do not interpret the danmaku, like count, date or recommendation badges as views.
  let count = card.dataset.playCount?.trim() || text(".cover-stat-view");
  if (!count) {
    for (const n of card.querySelectorAll('[class~="group/desc"] span')) {
      if (
        n.childElementCount ||
        n.closest(".channel-name,h3,.video-card-meta__chip")
      )
        continue;
      const raw = n.textContent?.trim() ?? "";
      if (/(?:次(?:播放)?|\s+views?)$/i.test(raw)) {
        count = raw.replace(/(?:次(?:播放)?|\s+views?)$/i, "");
        break;
      }
    }
  }
  const time =
    text(".video-card-cover-stats__item--duration") ??
    text('[class~="group/cover"] > [pos~="bottom-0"][pos~="right-0"]');
  const fields = labels(card);
  const href = card.querySelector<HTMLAnchorElement>(titleLink)?.href;
  return {
    video: videoId(href),
    live: liveRoom(href),
    kind:
      cardKind(href) ??
      (card.querySelector("[i-mingcute\\:movie-line]") ? "bangumi" : undefined),
    vertical: card.querySelector("[i-mingcute\\:cellphone-2-line]")
      ? true
      : undefined,
    // Cat priority 1 is args.rname. Priority 2 mixes tags with recommendation
    // text, so only read the distinct legacy BewlyBewly reason badge.
    ...cardZone(
      card,
      el,
      text('.video-card-meta__chip[data-meta-priority="1"]'),
    ),
    reason:
      fields.reason ||
      el.dataset.rcmdReason?.trim() ||
      text(
        '[mt-2] > span[bg="$bew-theme-color-20"]:not(.video-card-meta__chip):not([data-meta-priority])',
      ),
    channel:
      fields.channel ||
      el.dataset.tname?.trim() ||
      el.dataset.channelName?.trim() ||
      undefined,
    level: authorLevel(card, el, "a.channel-name"),
    title: text(titleLink)?.replace(/\s+/g, " "),
    author: author?.textContent?.trim() || undefined,
    uid,
    ...playCount(count ?? ""),
    seconds: duration(time ?? ""),
  };
}

// Document styles and MutationObservers do not cross the shadow boundary.
// Only add our own sheet, without replacing Bewly's dynamically updated sheets.
const sheet = new CSSStyleSheet();
sheet.replaceSync(`
  .brw-filtered {display:none!important}
  .video-card-slot.brw-packed {
    height:var(--brw-height)!important;min-height:0!important;overflow:visible!important;
    margin-bottom:var(--brw-reserve)!important;grid-column-start:var(--brw-column,auto)!important
  }
  .video-card-spacer.brw-spacer {height:var(--brw-height)!important}
  .video-card-spacer.brw-empty-spacer {display:none!important}
  .video-card-slot.brw-filtered.brw-collapsed {top:-2px;left:0}
  .video-card-slot.brw-filtered:is(.brw-measure,.brw-collapsed) {
    display:block!important;visibility:hidden!important;position:absolute!important;
    height:1px!important;width:1px!important;overflow:hidden!important;pointer-events:none!important
  }
  .video-card-slot.brw-filtered:is(.brw-measure,.brw-collapsed) > * { display:none!important }
  .video-card.brw-host {position:relative}
  .brw-host > .brw-more {position:absolute;top:8px;left:8px;z-index:20;opacity:0;pointer-events:none;
    background:#171a30bc;color:white;border:1px solid #ffffff40;border-radius:8px;
    font:600 13px/26px system-ui,sans-serif;padding:0 8px;cursor:pointer;transition:opacity .15s}
  .brw-host:hover > .brw-more,.brw-more:is(:focus-visible,.brw-hit) {opacity:1;pointer-events:auto}
  .brw-host > .brw-more:is(:hover,:focus-visible,.brw-hit){background:var(--bew-theme-color,#dc426e)}
  .brw-more:not(.brw-hit):is(:hover,:focus-visible)::after {content:' 漫游屏蔽'}
`);
export function styleBewly(root: ShadowRoot, active: boolean) {
  const sheets = root.adoptedStyleSheets;
  const i = sheets.indexOf(sheet);
  if (active && i < 0) sheets.push(sheet);
  if (!active && i >= 0) sheets.splice(i, 1);
}

export function bewlyChanged(
  records: MutationRecord[],
  dirty: Set<HTMLElement>,
) {
  let update = false;
  for (const r of records) {
    const node =
      r.target instanceof Element ? r.target : r.target.parentElement;
    if (
      !node ||
      (r.attributeName === "style" && !node.matches(".video-card-spacer")) ||
      node.closest(".brw-more")
    )
      continue;
    const el = node.closest<HTMLElement>(slot);
    if (el) {
      if (
        r.attributeName === "class" &&
        node !== el &&
        !node.closest('a.channel-name,a[href*="//space.bilibili.com/"]') &&
        !node.hasAttribute("data-meta-priority") &&
        !node.matches(
          ".video-card,.channel-name,.cover-stat-view,.video-card-cover-stats__item--duration",
        )
      )
        continue;
      dirty.add(el);
      update = true;
    } else if (
      node.closest(tabs) ||
      (r.attributeName && node.querySelector(grid)) ||
      node.matches(grid) ||
      [...r.addedNodes, ...r.removedNodes].some(
        (n) =>
          n instanceof Element &&
          (n.matches(`${tabs},${grid},.home-page`) ||
            n.querySelector(`${tabs},${grid},.home-page`)),
      )
    )
      update = true;
  }
  return update;
}
