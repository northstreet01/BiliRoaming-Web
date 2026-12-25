import { cardBox } from "./packing.ts";
import { isEntry, type Card } from "./filter.ts";

export type RefillState = keyof typeof refillLabels;
type Page = "home" | "popular" | "related";
export const refillLabels = {
  idle: "",
  unavailable: "未找到可用的追加入口",
  fixed: "固定榜单，仅筛选已加载的视频",
  loading: "正在补充推荐…",
  limit: "本轮补充已达上限",
  stalled: "暂未加载到更多推荐",
};
export function refillLabel(state: RefillState, home: boolean) {
  return home && (state === "limit" || state === "stalled")
    ? "向下滚动自动继续补充"
    : refillLabels[state];
}
const MAX_ATTEMPTS = 6,
  HOME_DELAY = 180,
  INITIAL_DELAY = 550,
  INTERVAL = 1100,
  STALL = 4200,
  DEADLINE = 16000;

// The feed can be much taller than the videos (native skeletons, Cat spacers).
// Only real, unfiltered cards count towards the extra fraction of a row.
function needsMore(
  grid: HTMLElement,
  viewport: HTMLElement | null,
  cards: Map<HTMLElement, Card>,
  page: Page,
  scrollingDown: boolean,
) {
  const bounds = grid.getBoundingClientRect();
  const clip = viewport?.getBoundingClientRect();
  const bottom = Math.min(innerHeight, clip?.bottom ?? innerHeight);
  const visibleHeight = bottom - Math.max(0, clip?.top ?? 0);
  if (!bounds.width || bounds.top >= bottom || visibleHeight <= 0) return false;
  // Do not expand the side rail when reading comments below the player.
  if (page === "related" && bounds.bottom < 0) return false;
  let count = 0;
  for (const [el, c] of cards) {
    if (
      el.parentElement !== grid ||
      c.ad ||
      c.live ||
      c.kind ||
      el.classList.contains("brw-filtered")
    )
      continue;
    const rect = cardBox(el).getBoundingClientRect();
    if (!rect.height || !rect.width) continue;
    if (page === "related" && ++count >= 5) return false;
    // Give the page time to load and filter another batch while the last
    // two rows are still visible. A short nested viewport needs less lead.
    const buffer = scrollingDown
      ? Math.min(visibleHeight * 0.75, rect.height * 2)
      : Math.min(100, rect.height / 3);
    if (rect.bottom >= bottom + (page === "home" ? buffer : 0)) return false;
  }
  return true;
}

// Only an explicit non-navigating expand/load control in this rail. Never
// click links, refresh, collapse, next-play, or a generic page-wide button.
function expandControl(grid: HTMLElement) {
  const rail = grid.closest(".recommend-list-v1");
  if (!rail || rail.querySelectorAll(".rec-list").length !== 1) return;
  const controls = rail.querySelectorAll<HTMLElement>(
    ":scope > .rec-footer, .rec-list > .rec-footer",
  );
  if (controls.length !== 1) return;
  const el = controls[0];
  if (
    !el.matches("div,button,span") ||
    el.closest(
      'a,form,[hidden],[inert],[disabled],[aria-disabled="true"],[aria-busy="true"],[aria-expanded="true"]',
    ) ||
    el.querySelector('a,button,input,[role="button"]') ||
    !el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ||
    !el.offsetHeight ||
    !el.offsetWidth
  )
    return;
  if (
    /^(?:展开|展开更多|加载更多|查看更多)(?:视频|推荐)?$/.test(
      el.textContent?.replace(/\s/g, "") ?? "",
    )
  )
    return el;
}

// Use only page-owned pagination. Never simulate a wheel, move the scroll
// position, click refresh, or make a request from the extension.
function append(
  grid: HTMLElement,
  viewport: HTMLElement | null,
  anchor: HTMLElement | null,
) {
  if (viewport) {
    viewport.dispatchEvent(new Event("scroll"));
  } else if (anchor) {
    // Native scroll handlers check the loader's position. Its skeleton can
    // sit well below the fold, even when there is just one actual video.
    if (!anchor.textContent?.trim() && !anchor.querySelector("a,button")) {
      const dy = Math.min(
        0,
        innerHeight * 0.4 - anchor.getBoundingClientRect().top,
      );
      if (dy < 0) anchor.style.setProperty("--brw-loader-offset", `${dy}px`);
    }
    document.dispatchEvent(new Event("scroll", { bubbles: true }));
    return () => anchor.style.removeProperty("--brw-loader-offset");
  } else {
    // Cat ignores zero-height ResizeObserver entries, so display:none alone
    // leaves full-size virtual rows. Measure just this batch of empty shells.
    const slots = grid.querySelectorAll<HTMLElement>(
      ":scope > .video-card-slot.brw-filtered",
    );
    for (const slot of slots) slot.classList.add("brw-measure");
    return () => {
      for (const slot of slots) slot.classList.remove("brw-measure");
    };
  }
}

export function createRefill(schedule: () => void) {
  let root: HTMLElement | undefined,
    timer = 0,
    restoreTimer = 0,
    restore: (() => void) | undefined;
  let state: RefillState = "idle",
    attempts = 0,
    started = 0,
    lastAttempt = -Infinity,
    gesture = -Infinity,
    canContinue = false,
    settled = 0;
  const seen = new Set<string>();
  function cleanup() {
    clearTimeout(restoreTimer);
    restore?.();
    restore = undefined;
  }
  // A real downward gesture grants at most one short-lived continuation.
  // Scroll notifications alone (including layout anchoring) cannot grant it.
  function down() {
    if (document.hidden) return;
    const now = performance.now();
    const fresh = now - gesture > 400;
    gesture = now;
    if (fresh) canContinue = true;
    if (fresh || (canContinue && (state === "stalled" || state === "limit")))
      schedule();
  }
  function pause() {
    gesture = -Infinity;
    canContinue = false;
    cleanup();
    clearTimeout(timer);
  }
  function reset() {
    pause();
    root = undefined;
    lastAttempt = -Infinity;
    attempts = 0;
    state = "idle";
    settled = 0;
    seen.clear();
    return state;
  }
  function update(
    cards: Map<HTMLElement, Card>,
    active: boolean,
    environment: string,
    page: Page,
    filtering = false,
    restored?: ReadonlySet<HTMLElement>,
  ): RefillState {
    if (!cards.size) return reset();
    const grids = new Set<HTMLElement>();
    for (const [el, card] of cards)
      if (!isEntry(card) && el.parentElement) grids.add(el.parentElement);
    const parents = [...grids];
    const grid =
      parents.find((el) => el.querySelector(":scope > .load-more-anchor")) ??
      parents.at(-1);
    if (!grid) return reset();
    const viewport = grid.closest<HTMLElement>(
      "[data-overlayscrollbars-viewport]",
    );
    const anchor = grid.querySelector<HTMLElement>(
      ":scope > .load-more-anchor",
    );
    const cat =
      environment === "BewlyCat" &&
      grid.querySelector(":scope > .load-more-sentinel");
    if (root && root !== grid) reset();
    if (!active && !root) return "idle";
    if (document.hidden || document.readyState === "loading") {
      pause();
      return state;
    }
    const now = performance.now();
    clearTimeout(timer);
    const scrolling = page === "home" && now - gesture <= 1200;
    if (!active || !needsMore(grid, viewport, cards, page, scrolling)) {
      // A newly added row can look full until its metadata arrives. Keep
      // the round's budget until the list has actually stayed full.
      // Temporarily restored cards can fill the screen too. Re-blocking
      // them must not manufacture a new round or bypass a previous limit.
      // Once scrolled away, old exceptions should not pin future rounds.
      const temporary =
        restored?.size &&
        (!active ||
          [...restored].some((el) => {
            if (el.parentElement !== grid) return false;
            const rect = cardBox(el).getBoundingClientRect();
            return rect.bottom > 0 && rect.top < innerHeight;
          }));
      if (root && (temporary || (active && filtering))) {
        settled = 0;
        return "idle";
      }
      if (root) {
        settled ||= now;
        if (now - settled >= STALL) return reset();
        timer = window.setTimeout(schedule, Math.ceil(STALL - (now - settled)));
      }
      return "idle";
    }
    settled = 0;
    if (page === "popular" && /\/(weekly|history)\/?$/.test(location.pathname))
      return "fixed";
    const control = page === "related" ? expandControl(grid) : undefined;
    const hasLoader =
      page === "related"
        ? !!control
        : page === "popular" || !!(viewport || anchor || cat);
    if (!hasLoader && !root) return "unavailable";
    if (
      scrolling &&
      canContinue &&
      hasLoader &&
      root &&
      (state === "limit" ||
        state === "stalled" ||
        attempts >= MAX_ATTEMPTS ||
        now >= started + DEADLINE)
    ) {
      // Keep lastAttempt: even a new round cannot send two signals too close.
      attempts = 0;
      seen.clear();
      started = now;
      state = "loading";
      canContinue = false;
    }
    if (state === "limit") return state;
    if (!root) {
      root = grid;
      started = now;
      state = "loading";
    }
    const deadline = started + DEADLINE;
    if (now >= deadline) return (state = "limit");
    // Reordering/duplicating a batch is not progress. Virtual grids can
    // legitimately reuse every slot, even for videos with identical titles.
    const delay = page === "home" ? HOME_DELAY : INITIAL_DELAY;
    let due = Math.max(lastAttempt + INTERVAL, started + delay);
    if (now >= due) {
      const batch = new Set<string>();
      for (const [el, c] of cards)
        if (el.parentElement === grid && !c.ad && !c.live && !c.kind && c.video)
          batch.add(c.video);
      const progress = [...batch].some((id) => !seen.has(id));
      // A late response may resume this round, never renew its budget.
      if (state === "stalled") {
        if (!hasLoader || !progress) return state;
        state = "loading";
      }
      if (!hasLoader || (attempts && !progress)) {
        if (page === "related" && !control && progress) return "unavailable";
        // An anchor may temporarily disappear while a batch is in flight.
        due = (attempts ? lastAttempt : started) + STALL;
        if (now >= due) return (state = "stalled");
      } else {
        if (attempts >= MAX_ATTEMPTS) return (state = "limit");
        for (const id of batch) seen.add(id);
        attempts++;
        lastAttempt = now;
        due = now + INTERVAL;
        cleanup();
        if (control) control.click();
        else if (page === "popular")
          document.dispatchEvent(new Event("scroll", { bubbles: true }));
        else restore = append(grid, viewport, anchor);
        // Synchronous page handlers run while our observers are disconnected.
        schedule();
        if (restore) restoreTimer = window.setTimeout(cleanup, 300);
      }
    }
    timer = window.setTimeout(
      schedule,
      Math.max(1, Math.min(due, deadline) - now),
    );
    return state;
  }
  return { update, reset, pause, down };
}
