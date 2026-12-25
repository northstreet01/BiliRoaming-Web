import { cardBox } from "./packing.ts";
import { lines, needsViewCheck, type Card, type Settings } from "./filter.ts";
import { zoneGroups } from "./zones.ts";
import { fetchInfo, Refused, type Info } from "./metadata.ts";

const LIMIT = 48,
  INTERVAL = 750,
  SCROLL_BATCH = 1500,
  SCROLL_IDLE = 600;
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
  const r = cardBox(el).getBoundingClientRect();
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
  // null: valid profile with no level; undefined entry: request failed.
  const levels = new Map<string, number | null | undefined>();
  const withDetails = new Map<string, string>();
  let running: { key: string; controller: AbortController } | undefined;
  let timer = 0,
    next = 0,
    spent = 0,
    requests = 0,
    failures = 0,
    consecutive = 0;
  let filtering = false;
  let stopped = "";
  let zoneRules = "";
  const needsChild = new Set<string>();
  const queue = new Set<string>();
  // Keep completed home lookups outside the projected cache. DOM updates
  // and popup polling must not expose a half-finished batch to the filter.
  const staged = new Map<string, Info>();
  const stagedLevels = new Map<string, number | null>();
  let batchTimer = 0,
    lastDown = -Infinity,
    flushAt = 0,
    immediate = false;
  // Only trusted downward input opens a window. More input keeps it active
  // without pushing the deadline back. Layout and scroll events cannot arm it.
  function down() {
    const now = performance.now();
    if (now - lastDown >= SCROLL_IDLE) {
      flushAt = now + SCROLL_BATCH;
      if (staged.size) schedule();
    }
    lastDown = now;
  }
  function endScroll() {
    lastDown = -Infinity;
  }
  function publish() {
    clearTimeout(batchTimer);
    for (const [key, info] of staged)
      if (!key.startsWith("up:")) videos.set(key, info);
    for (const [uid, level] of stagedLevels) levels.set(uid, level);
    staged.clear();
    stagedLevels.clear();
    schedule();
  }
  function pause() {
    endScroll();
    clearTimeout(batchTimer);
    filtering = false;
    queue.clear();
    withDetails.clear();
    clearTimeout(timer);
    running?.controller.abort();
    running = undefined;
  }
  function clearCache() {
    pause();
    staged.clear();
    stagedLevels.clear();
    videos.clear();
    levels.clear();
    spent = failures = consecutive = 0;
    stopped = "";
  }
  function reset() {
    clearCache();
    requests = 0;
  }
  function videoInfo(id: string, preview: boolean) {
    return (preview ? staged.get(id) : undefined) ?? videos.get(id);
  }
  function project(c: Card, preview = false): Card {
    if (c.live || c.ad || c.kind || !c.video) return c;
    // Previews already contain the committed fields. Only overlay new data.
    if (preview && !staged.has(c.video) && !(c.uid && stagedLevels.has(c.uid)))
      return c;
    const info = videoInfo(c.video, preview);
    if (info?.uid && c.uid && c.uid !== info.uid) return c;
    const uid = c.uid ?? info?.uid;
    const n = uid
      ? ((preview ? stagedLevels.get(uid) : undefined) ?? levels.get(uid))
      : undefined;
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
    if (info) {
      staged.set(key, info);
      if (key.startsWith("up:"))
        stagedLevels.set(key.slice(3), info.level ?? null);
      else if (info.uid && info.level != null)
        stagedLevels.set(info.uid, info.level);
    } else if (key.startsWith("up:")) levels.set(key.slice(3), undefined);
    else videos.set(key, undefined);
    if (info && Object.keys(info).length) consecutive = 0;
    else {
      if (!info) failures++;
      consecutive++;
      next = performance.now() + 2000 * consecutive;
      if (!stopped && consecutive >= 3) stopped = "连续未取得资料，已停止补全";
    }
    // Rebuild the visible queue before deciding it is finished: a detail
    // response may reveal a UID whose profile still needs to be checked.
    if (immediate || stopped || spent >= LIMIT) publish();
    else schedule();
  }
  function update(
    cards: Map<HTMLElement, Card>,
    s: Settings,
    menu?: string,
    list = false,
    restored?: ReadonlySet<HTMLElement>,
    decide?: (card: Card) => string,
  ) {
    clearTimeout(batchTimer);
    clearTimeout(timer);
    queue.clear();
    withDetails.clear();
    filtering = false;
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
    // Let parser-provided feed fields arrive before spending a public query.
    if (document.hidden || document.readyState === "loading" || !cards.size) {
      pause();
      return "";
    }
    if (stopped) return stopped;
    immediate = list;
    if (staged.size && (immediate || (spent >= LIMIT && !running))) {
      publish();
      filtering = true;
      return "正在应用补全结果";
    }
    const zones = !!s.zones.trim();
    if (menu && !videos.has(menu) && !staged.has(menu)) queue.add(menu);
    const pending: {
      key: string;
      uid?: string;
      partial: number;
      top: number;
      left: number;
    }[] = [];
    let stagedMatch = false;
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
      for (const [el, card] of cards) {
        const c = staged.size ? project(card, true) : card;
        if (
          !c.video ||
          c.live ||
          c.ad ||
          c.kind ||
          // A single-video exception needs no further automatic enrichment.
          restored?.has(el) ||
          el.classList.contains("brw-filtered")
        )
          continue;
        if (c !== card && decide?.(c)) {
          stagedMatch = true;
          continue;
        }
        const checked = videos.has(c.video) || staged.has(c.video);
        const needZone = zones && zoneGap(c);
        const detail =
          (needZone ||
            needsViewCheck(s, c) ||
            (uidRule && !c.uid) ||
            (timeRule && c.seconds == null) ||
            (s.vertical && c.vertical == null)) &&
          !checked;
        const needLevel =
          s.minLevel &&
          c.level == null &&
          (!c.uid ||
            (!levels.has(c.uid) &&
              !stagedLevels.has(c.uid) &&
              !ownerConflict(c, true)));
        if (!detail && !needLevel) continue;
        const pos = position(el);
        if (!pos) continue;
        if (detail || !c.uid) {
          if (checked) continue;
          if (c.uid && (!withDetails.has(c.uid) || running?.key === c.video))
            withDetails.set(c.uid, c.video);
          pending.push({ key: c.video, ...pos });
        } else pending.push({ key: `up:${c.uid}`, uid: c.uid, ...pos });
      }
    // Menu-only lookups and exhausted queues cannot keep a refill round open.
    filtering =
      pending.length > 0 &&
      (spent < LIMIT || pending.some((p) => p.key === running?.key));
    pending.sort(
      (a, b) => a.partial - b.partial || a.top - b.top || a.left - b.left,
    );
    // If another visible video already needs details, try its embedded
    // profile first. Missing levels fall back to the UID on the next pass.
    for (const { key, uid } of pending)
      if (!uid || !withDetails.has(uid)) queue.add(key);
    if (staged.size) {
      filtering ||= stagedMatch;
      const now = performance.now();
      const idleAt = lastDown + SCROLL_IDLE;
      const moving = now < idleAt;
      const finished = !queue.size && !running;
      if (moving ? now >= flushAt : finished) {
        flushAt = now + SCROLL_BATCH;
        publish();
        return "正在应用补全结果";
      }
      // Wake even if the queue drained during a gesture or fetch is slow.
      // Once stationary, only the end of the visible queue releases a batch.
      if (moving) {
        const wakeAt = finished ? Math.min(flushAt, idleAt) : flushAt;
        batchTimer = window.setTimeout(schedule, Math.ceil(wakeAt - now));
        if (finished) return "等待批量应用";
      }
    }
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
    return requestState(id);
  }
  function requestState(id: string) {
    if (staged.has(id)) return "等待批量应用";
    if (running?.key === id) return "补查中";
    if (stopped) return "已停止补全";
    if (spent >= LIMIT) return "已达上限";
    return queue.has(id) ? "排队中" : "未补查";
  }
  function ownerConflict(c: Card, preview = false) {
    const uid = c.video && videoInfo(c.video, preview)?.uid;
    return !!(uid && c.uid && c.uid !== uid);
  }
  // An enabled level rule may be waiting for the profile, for the video
  // to identify its owner, or for another visible video by that same UP.
  function levelState(c: Card, enabled: boolean) {
    if (!c.video) return "无视频 ID";
    if (!enabled) return "未开启补全";
    if (ownerConflict(c)) return "资料冲突";
    if (!c.uid) {
      if (videos.has(c.video))
        return videos.get(c.video) ? "未返回 UID" : "补查失败";
      const state = requestState(c.video);
      return state === "补查中" ? "正在查视频" : state;
    }
    if (stagedLevels.has(c.uid)) return "等待批量应用";
    if (levels.has(c.uid))
      return levels.get(c.uid) === null ? "未返回等级" : "补查失败";
    const profile = `up:${c.uid}`;
    const key =
      running?.key === profile ? profile : (withDetails.get(c.uid) ?? profile);
    const state = requestState(key);
    if (state === "补查中")
      return key === profile ? "正在查 UP 主" : "正在查视频";
    return state;
  }
  return {
    update,
    down,
    endScroll,
    project,
    reset,
    clearCache,
    pause,
    more,
    zoneGap,
    detailState,
    levelState,
    get filtering() {
      return filtering;
    },
    get requests() {
      return requests;
    },
  };
}
