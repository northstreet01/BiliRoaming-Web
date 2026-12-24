import { labels } from "./pages.ts";
import { pageZone } from "./zones.ts";
import { videoId, cardKind } from "./metadata.ts";
import { duration, playCount, type Card } from "./filter.ts";
export const cells =
  ".feed-card,.bili-feed-card,.bili-video-card,.bili-live-card,.floor-single-card,.recommended-swipe";
const area =
  ".recommended-container_floor-aside,.recommended-container,.bili-feed4-layout,.recommend-container,.feed2,.container";
export function outer(node: Element) {
  return (
    node.closest<HTMLElement>(".feed-card") ??
    node.closest<HTMLElement>(".bili-feed-card,.floor-single-card") ??
    node.closest<HTMLElement>(cells)
  );
}
export function discover(banner: boolean) {
  const result = new Set<HTMLElement>();
  for (const card of document.querySelectorAll<HTMLElement>(cells)) {
    if (card.matches(".recommended-swipe")) {
      if (
        banner &&
        card.closest(
          ".recommended-container_floor-aside,.recommended-container,.bili-feed4-layout,.feed2",
        )
      )
        result.add(card);
      continue;
    }
    if (card.closest(".recommended-swipe,.recommended-swipe-shim")) continue;
    const el = outer(card)!;
    if (
      el.closest(area) ||
      el.matches(".feed-card,.bili-feed-card,.bili-video-card.is-rcmd")
    )
      result.add(el);
  }
  return result;
}
export function extract(el: HTMLElement): Card {
  if (el.matches(".recommended-swipe")) return { kind: "banner" };
  const card =
    el.querySelector<HTMLElement>(".bili-video-card,.bili-live-card") ?? el;
  function attr(name: string) {
    return (
      card.getAttribute(name)?.trim() ||
      el.getAttribute(name)?.trim() ||
      undefined
    );
  }
  function field(selector: string) {
    return (
      card.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim() ||
      undefined
    );
  }
  function link(selector: string) {
    const a = card.querySelector<HTMLAnchorElement>(selector);
    if (a?.href)
      try {
        return new URL(a.href);
      } catch {
        return;
      }
  }
  const author = link(
    'a.bili-video-card__info--owner, a[href*="space.bilibili.com/"]',
  );
  const badge = card
    .querySelector(
      '.bili-video-card__info--owner [class*="level-"],.bili-video-card__info--owner [class*="level_"]',
    )
    ?.getAttribute("class")
    ?.match(/(?:^|[-_ ])level[-_]([0-6])(?:\s|$)/i)?.[1];
  const level =
    badge ||
    attr("data-up-level") ||
    attr("data-author-level") ||
    field(".bili-video-card__info--level") ||
    card
      .querySelector('[class*="info--owner"] [title^="Lv"]')
      ?.getAttribute("title");
  const lv = level?.match(/^(?:lv\.?\s*)?([0-6])$/i)?.[1];
  const play =
    attr("data-play-count") ||
    field(
      ".bili-video-card__stats--item:first-child .bili-video-card__stats--text, .bili-video-card__stats--text",
    );
  const href = link(".bili-video-card__info--tit a[href]")?.href;
  const floor =
    el.matches(".floor-single-card") ||
    !!el.querySelector(".floor-single-card");
  const entry = floor
    ? link(".floor-card .cover-container a[href],.floor-card .title a[href]")
    : undefined;
  const kind =
    entry &&
    ["game.bilibili.com", "www.biligame.com", "game.biligame.com"].includes(
      entry.hostname,
    )
      ? "gameEntry"
      : entry?.hostname === "www.bilibili.com" &&
          /^\/(?:blackboard|festival|activity)\//.test(entry.pathname)
        ? "activity"
        : cardKind(href);
  const fields = labels(card);
  return {
    video: videoId(href),
    kind,
    title:
      field(".bili-video-card__info--tit a") ||
      field(".bili-video-card__info--tit"),
    author: field(".bili-video-card__info--author"),
    uid:
      author?.hostname === "space.bilibili.com"
        ? author.pathname.match(/^\/([1-9]\d*)(?:\/|$)/)?.[1]
        : undefined,
    ...pageZone(
      attr("data-rname") ||
        attr("data-category-name") ||
        field(
          '.bili-video-card__info--category,.bili-video-card__info--zone,a[href*="/v/"][class*="category"]',
        ),
    ),
    channel: fields.channel || attr("data-tname") || attr("data-channel-name"),
    reason: fields.reason || attr("data-rcmd-reason"),
    level: lv == null ? undefined : Number(lv),
    ...playCount(play ?? ""),
    seconds: duration(field(".bili-video-card__stats__duration") ?? ""),
    live:
      el.matches(".bili-live-card") ||
      !!el.querySelector(
        '.bili-live-card,.bili-live-card__info--living,a[href*="//live.bilibili.com/"]',
      ),
    ad:
      el.matches(".ad-report,.bili-Commercial") ||
      !!el.querySelector(
        ".bili-video-card__info--ad,.ad-report,.bili-Commercial",
      ),
  };
}
