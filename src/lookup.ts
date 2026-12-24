import { lines, needsViewCheck, type Card, type Settings } from "./filter.ts";
import { zoneGroups } from "./zones.ts";
import { fetchInfo, Refused, type Info } from "./metadata.ts";

const LIMIT = 48,
  INTERVAL = 750;
// Only share explicit, consistent badges within the current DOM snapshot.
// Recompute on slot reuse even when public lookups are disabled.
export function pageLevels(cards: Iterable<Card>) {
  const levels = new Map<string, number | undefined>();
  for (const { uid, level, kind, ad, live } of cards) {
    if (!uid || level == null || kind || ad || live) continue;
    if (!levels.has(uid)) levels.set(uid, level);
    else if (levels.get(uid) !== level) levels.set(uid, undefined);
  }
  return levels;
}

function position(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  const clip = el
    .closest("[data-overlayscrollbars-viewport]")
    ?.getBoundingClientRect();
  const top = Math.max(0, clip?.top ?? 0),
    bottom = Math.min(innerHeight, clip?.bottom ?? innerHeight);
  const left = Math.max(0, clip?.left ?? 0),
    right = Math.min(innerWidth, clip?.right ?? innerWidth);
  if (
    !r.width ||
    !r.height ||
    r.right <= left ||
    r.left >= right ||
    r.bottom <= top ||
    r.top >= bottom ||
    !el.checkVisibility({ visibilityProperty: true })
  )
    return;
  return {
    partial: Number(
      r.top < top || r.bottom > bottom || r.left < left || r.right > right,
    ),
    top: r.top,
    left: r.left,
  };
}

// The cache belongs to the content script, not storage. Never retain a DOM
// reference across an await: a virtual slot may already show another video.
export function createLookup(schedule: () => void) {
  const videos = new Map<string, Info | undefined>();
  const levels = new Map<string, number | undefined>();
  let running: { key: string; controller: AbortController } | undefined;
  let timer = 0,
    next = 0,
    spent = 0,
    requests = 0,
    failures = 0,
    consecutive = 0;
  let stopped = "";
  let zoneRules = "";
  const needsChild = new Set<string>();
  const queue = new Set<string>();
  function pause() {
    queue.clear();
    clearTimeout(timer);
    running?.controller.abort();
    running = undefined;
  }
  function clearCache() {
    pause();
    videos.clear();
    levels.clear();
    spent = failures = consecutive = 0;
    stopped = "";
  }
  function reset() {
    clearCache();
    requests = 0;
  }
  function project(c: Card): Card {
    if (c.live || c.ad || c.kind || !c.video) return c;
    const info = videos.get(c.video);
    if (info?.uid && c.uid && c.uid !== info.uid) return c;
    const uid = c.uid ?? info?.uid;
    const n = uid ? levels.get(uid) : undefined;
    if (!info && n == null) return c;
    return {
      ...c,
      uid,
      ...(info?.views != null && (c.views == null || c.rounded)
        ? { views: info.views, rounded: false, viewStep: undefined }
        : {}),
      seconds: c.seconds ?? info?.seconds,
      vertical: c.vertical ?? info?.vertical,
      category: c.category ?? info?.category,
      subcategory:
        c.subcategory ??
        (c.category && c.category !== info?.category
          ? undefined
          : info?.subcategory),
      level: c.level ?? n ?? info?.level,
    };
  }
  async function start(key: string) {
    const controller = new AbortController();
    running = { key, controller };
    spent++;
    requests++;
    next = performance.now() + INTERVAL;
    let info: Info | undefined;
    try {
      info = await fetchInfo(
        key,
        AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]),
      );
    } catch (e) {
      if (!controller.signal.aborted && e instanceof Refused)
        stopped = "B 站拒绝访问，已停止补全";
    }
    if (controller.signal.aborted) return;
    running = undefined;
    if (key.startsWith("up:")) levels.set(key.slice(3), info?.level);
    else videos.set(key, info);
    if (info?.uid && info.level != null) levels.set(info.uid, info.level);
    if (info && Object.keys(info).length) consecutive = 0;
    else {
      if (!info) failures++;
      consecutive++;
      next = performance.now() + 2000 * consecutive;
      if (!stopped && consecutive >= 3) stopped = "连续未取得资料，已停止补全";
    }
    schedule();
  }
  function update(
    cards: Map<HTMLElement, Card>,
    s: Settings,
    menu?: string,
    list = false,
  ) {
    clearTimeout(timer);
    queue.clear();
    // A page badge may supply only the parent. Only request the missing
    // child when a keyword could match one of this parent's subzones.
    if (zoneRules !== s.zones) {
      zoneRules = s.zones;
      needsChild.clear();
      const terms = lines(zoneRules);
      for (const { name, children } of zoneGroups)
        if (
          !terms.some((term) => name.includes(term)) &&
          children.some((child) => terms.some((term) => child.includes(term)))
        )
          needsChild.add(name);
    }
    if (!s.lookup || !s.enabled || s.mode === "original") {
      clearCache();
      return "";
    }
    if (document.hidden || !cards.size) {
      pause();
      return "";
    }
    if (stopped) return stopped;
    const zones = !!s.zones.trim();
    if (menu && !videos.has(menu)) queue.add(menu);
    const pending: {
      key: string;
      uid?: string;
      partial: number;
      top: number;
      left: number;
    }[] = [];
    const withDetails = new Set<string>();
    const uidRule = list && !!s.block.trim();
    const timeRule = list && !!(s.minSeconds || s.maxSeconds);
    if (
      zones ||
      s.minLevel ||
      s.vertical ||
      uidRule ||
      timeRule ||
      (s.verifyViews && s.minViews)
    )
      for (const [el, c] of cards) {
        if (
          !c.video ||
          c.live ||
          c.ad ||
          c.kind ||
          el.classList.contains("brw-filtered")
        )
          continue;
        const needZone = zones && zoneGap(c);
        const detail =
          (needZone ||
            needsViewCheck(s, c) ||
            (uidRule && !c.uid) ||
            (timeRule && c.seconds == null) ||
            (s.vertical && c.vertical == null)) &&
          !videos.has(c.video);
        const needLevel =
          s.minLevel && c.level == null && (!c.uid || !levels.has(c.uid));
        if (!detail && !needLevel) continue;
        const pos = position(el);
        if (!pos) continue;
        if (detail || !c.uid) {
          if (videos.has(c.video)) continue;
          if (c.uid) withDetails.add(c.uid);
          pending.push({ key: c.video, ...pos });
        } else pending.push({ key: `up:${c.uid}`, uid: c.uid, ...pos });
      }
    pending.sort(
      (a, b) => a.partial - b.partial || a.top - b.top || a.left - b.left,
    );
    // If another visible video already needs details, try its embedded
    // profile first. Missing levels fall back to the UID on the next pass.
    for (const { key, uid } of pending)
      if (!uid || !withDetails.has(uid)) queue.add(key);
    // Scrolling may change priority, but should not discard a paid-for
    // response. A result is cached by ID only, never assigned to an old slot.
    if (running) {
      queue.add(running.key);
      return `正在补全 · 待查 ${queue.size}`;
    }
    const key = queue.values().next().value;
    if (!key) return failures ? `本页 ${failures} 次补全失败` : "";
    if (spent >= LIMIT) return "本轮识别已达上限";
    const delay = next - performance.now();
    if (delay > 0) timer = window.setTimeout(schedule, Math.ceil(delay));
    else void start(key);
    return `正在补全 · 待查 ${queue.size}`;
  }
  function more() {
    if (!stopped && spent >= LIMIT) spent = 0;
  }
  function zoneGap(c: Card) {
    if (!c.category) return "分区";
    if (!c.subcategory && needsChild.has(c.category)) return "子分区";
    return "";
  }
  // Inspect a single video after update(); a profile request is not a video query.
  function detailState(c: Card, enabled: boolean) {
    const id = c.video;
    if (!id) return "无视频 ID";
    if (!enabled) return "未开启补全";
    if (videos.has(id)) {
      const info = videos.get(id);
      if (!info) return "补查失败";
      if (
        (info.uid && c.uid && info.uid !== c.uid) ||
        (info.category && c.category && info.category !== c.category)
      )
        return "资料冲突";
      return "未返回字段";
    }
    if (running?.key === id) return "补查中";
    if (stopped) return "已停止补全";
    if (spent >= LIMIT) return "已达上限";
    return queue.has(id) ? "排队中" : "未补查";
  }
  return {
    update,
    project,
    reset,
    clearCache,
    pause,
    more,
    zoneGap,
    detailState,
    get requests() {
      return requests;
    },
  };
}
