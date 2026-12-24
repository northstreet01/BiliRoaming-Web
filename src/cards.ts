import { duration, views, type Card } from "./filter.ts";
export const cells =
  ".feed-card,.bili-feed-card,.bili-video-card.is-rcmd,.bili-live-card,.floor-single-card";
export const feeds =
  ".recommended-container_floor-aside .container, .recommended-container .container, .bili-feed4-layout .container, .bili-feed4-layout, .recommended-container_floor-aside, .recommend-container, .feed2 .container, .container:has(> .feed-card, > .bili-video-card.is-rcmd, > .bili-feed-card)";
export function extract(el: HTMLElement): Card {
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
    return card.querySelector(selector)?.textContent?.trim() || undefined;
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
  const video = link(
    '.bili-video-card__info--tit a, a.bili-video-card__image--link, a[href*="/video/"]',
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
  return {
    title: field(".bili-video-card__info--tit a, .bili-video-card__info--tit"),
    author: field(".bili-video-card__info--author"),
    uid:
      author?.hostname === "space.bilibili.com"
        ? author.pathname.match(/^\/(\d+)(?:\/|$)/)?.[1]
        : undefined,
    id:
      video?.hostname === "www.bilibili.com"
        ? video.pathname.match(
            /^\/video\/(BV[\da-zA-Z]{10}|av\d+)(?:\/|$)/,
          )?.[1]
        : undefined,
    category:
      attr("data-rname") ||
      attr("data-category-name") ||
      field(
        '.bili-video-card__info--category,.bili-video-card__info--zone,a[href*="/v/"][class*="category"]',
      ),
    channel: attr("data-tname") || field(".bili-video-card__info--channel"),
    reason: field(
      ".bili-video-card__info--icon-text, .bili-video-card__info--reason",
    ),
    level: lv == null ? undefined : Number(lv),
    views: views(play ?? ""),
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
