import type { Card } from "./filter.ts";
import { duration, playCount } from "./filter.ts";
import { videoId } from "./metadata.ts";
import { pageZone } from "./zones.ts";

export const lists = {
  related: {
    name: "播放页 · 相关推荐",
    selector: ".recommend-list-v1 .rec-list > .video-page-card-small",
  },
  popular: {
    name: "热门视频",
    selector:
      ".popular-video-container :is(.card-list,.video-list) > .video-card",
  },
};
export function pageType(path: string) {
  if (path === "/" || path === "/index.html") return "home";
  if (/^\/video\/(?:BV[0-9a-zA-Z]{10}|av[1-9]\d{0,15})\/?$/.test(path))
    return "related";
  if (/^\/v\/popular(?:\/(?:all|weekly|history))?\/?$/.test(path))
    return "popular";
}
const text = (el: Element, selector: string) =>
  el.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim() ||
  undefined;
// Do not use the UP-name class `channel-name`, topic labels or video tags.
export function labels(el: HTMLElement) {
  const explicit = el.querySelector<HTMLAnchorElement>(
    'a[href*="/v/channel/"],a[href*="/channel/"]',
  );
  const linked =
    explicit &&
    explicit.origin === "https://www.bilibili.com" &&
    /^\/(?:v\/)?channel\/\d+\/?$/.test(explicit.pathname)
      ? explicit.textContent?.trim()
      : undefined;
  return {
    channel:
      el.dataset.tname?.trim() ||
      el.dataset.channelName?.trim() ||
      text(el, ".bili-video-card__info--channel,.video-card__channel") ||
      linked ||
      undefined,
    reason:
      el.dataset.rcmdReason?.trim() ||
      text(
        el,
        ".bili-video-card__info--icon-text,.bili-video-card__info--reason,.rcmd-tag,.rcmd-reason,.weekly-hint,.history-hint",
      ),
  };
}
export function readList(el: HTMLElement, type: keyof typeof lists): Card {
  const popular = type === "popular";
  const link = el.querySelector<HTMLAnchorElement>(
    popular ? ".video-card__content > a[href]" : ".info > a[href]",
  );
  const video = videoId(link?.href);
  if (!video) return {};
  const owner = el.querySelector<HTMLAnchorElement>(
    ".upname a[href], a.up-name[href], .up-name a[href]",
  );
  // There are two SVG/text pairs: plays then danmaku. Never read the second count.
  const play = el.querySelector(".playinfo");
  const count = play?.firstElementChild?.nextSibling ?? play?.firstChild;
  const value = popular
    ? text(el, ".video-stat .play-text")
    : count?.nodeType === Node.TEXT_NODE
      ? count.textContent?.trim()
      : undefined;
  return {
    video,
    title: text(el, popular ? ".video-name" : ".info .title"),
    author: text(el, popular ? ".up-name__text" : ".upname .name"),
    uid: owner?.href.match(
      /^https?:\/\/space\.bilibili\.com\/([1-9]\d*)(?:[/?#]|$)/,
    )?.[1],
    ...playCount(value ?? ""),
    seconds: duration(text(el, ".duration") ?? ""),
    level: /^[0-6]$/.test(el.dataset.upLevel ?? "")
      ? Number(el.dataset.upLevel)
      : undefined,
    ...pageZone(el.dataset.rname?.trim()),
    ...labels(el),
  };
}
