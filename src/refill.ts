import { isEntry, type Card } from "./filter.ts";

export type RefillState = "idle" | "loading" | "limit" | "stalled";
export const refillLabels = {
  idle: "",
  loading: "正在补充推荐…",
  limit: "本轮补充已达上限",
  stalled: "暂未加载到更多推荐",
};
const MAX_ATTEMPTS = 6,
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
) {
  const bounds = grid.getBoundingClientRect();
  const bottom = Math.min(
    innerHeight,
    viewport?.getBoundingClientRect().bottom ?? innerHeight,
  );
  if (!bounds.width || bounds.top >= bottom || bottom <= 0) return false;
  for (const [el, c] of cards) {
    if (
      el.parentElement !== grid ||
      c.ad ||
      c.live ||
      isEntry(c) ||
      el.classList.contains("brw-filtered")
    )
      continue;
    const rect = el.getBoundingClientRect();
    if (rect.height && rect.bottom >= bottom + Math.min(100, rect.height / 3))
      return false;
  }
  return true;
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
    lastAttempt = 0,
    previous = "";
  function cleanup() {
    clearTimeout(restoreTimer);
    restore?.();
    restore = undefined;
  }
  function pause() {
    cleanup();
    clearTimeout(timer);
  }
  function reset() {
    pause();
    root = undefined;
    attempts = 0;
    state = "idle";
    previous = "";
    return state;
  }
  function update(
    cards: Map<HTMLElement, Card>,
    active: boolean,
    environment: string,
  ): RefillState {
    if (!active || !cards.size) return reset();
    let last: HTMLElement | undefined;
    for (const [el, card] of cards) if (!isEntry(card)) last = el;
    if (!last) return reset();
    const grid = last.parentElement;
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
    if (root !== grid) reset();
    if (document.hidden) {
      pause();
      return state;
    }
    if (!needsMore(grid, viewport, cards)) return reset();
    const hasLoader = !!(viewport || anchor || cat);
    if (!hasLoader && !root) return "idle";
    // A status query, skeleton mutation or a repeated scroll event must not
    // grant another round after a failure or an exhausted budget.
    if (state === "limit" || state === "stalled") return state;
    const now = performance.now();
    if (!root) {
      root = grid;
      started = now;
      state = "loading";
    }
    clearTimeout(timer);
    const deadline = started + DEADLINE;
    if (now >= deadline) return (state = "limit");
    // Virtual feeds can recycle the same number of nodes for a new batch.
    const progress = JSON.stringify([
      cards.size,
      last.dataset.index,
      cards.get(last)?.title,
    ]);
    let due = attempts ? lastAttempt + INTERVAL : started + INITIAL_DELAY;
    if (now >= due) {
      if (!hasLoader || (attempts && progress === previous)) {
        // An anchor may temporarily disappear while a batch is in flight.
        due = (attempts ? lastAttempt : started) + STALL;
        if (now >= due) return (state = "stalled");
      } else {
        if (attempts >= MAX_ATTEMPTS) return (state = "limit");
        previous = progress;
        attempts++;
        lastAttempt = now;
        due = now + INTERVAL;
        cleanup();
        restore = append(grid, viewport, anchor);
        if (restore) restoreTimer = window.setTimeout(cleanup, 300);
      }
    }
    timer = window.setTimeout(
      schedule,
      Math.max(1, Math.min(due, deadline) - now),
    );
    return state;
  }
  return { update, reset, pause };
}
