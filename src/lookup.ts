import { lines, type Card, type Settings } from "./filter.ts";
import { zoneGroups } from "./zones.ts";
import { fetchInfo, Refused, type Info } from "./metadata.ts";

const LIMIT = 48,
  INTERVAL = 750;
// The cache belongs to the content script, not storage. Never retain a DOM
// reference across an await: a virtual slot may already show another video.
export function createLookup(schedule: () => void) {
  const videos = new Map<string, Info | undefined>();
  const levels = new Map<string, number | undefined>();
  let running: { key: string; controller: AbortController } | undefined;
  let timer = 0,
    next = 0,
    spent = 0,
    failures = 0,
    consecutive = 0;
  let stopped = "";
  let zoneRules = "";
  const needsChild = new Set<string>();
  function pause() {
    clearTimeout(timer);
    running?.controller.abort();
    running = undefined;
  }
  function reset() {
    pause();
    videos.clear();
    levels.clear();
    spent = failures = consecutive = 0;
    stopped = "";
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
    if (info) consecutive = 0;
    else {
      failures++;
      consecutive++;
      next = performance.now() + 2000 * consecutive;
      if (!stopped && consecutive >= 3) stopped = "连续失败，已停止补全";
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
    if (!s.lookup || !s.enabled || s.mode === "original") {
      reset();
      return "";
    }
    if (document.hidden || !cards.size) {
      pause();
      return "";
    }
    if (stopped) return stopped;
    // A page badge may supply only the parent. Only request the missing
    // child when a keyword could match one of this parent's subzones.
    if (zoneRules !== s.zones) {
      zoneRules = s.zones;
      needsChild.clear();
      const terms = lines(zoneRules);
      for (const { name, children } of zoneGroups)
        if (
          children.some((child) => terms.some((term) => child.includes(term)))
        )
          needsChild.add(name);
    }
    const zones = !!s.zones.trim();
    const queue = new Set<string>();
    if (menu && !videos.has(menu)) queue.add(menu);
    const uidRule = list && !!s.block.trim();
    const timeRule = list && !!(s.minSeconds || s.maxSeconds);
    if (zones || s.minLevel || s.vertical || uidRule || timeRule)
      for (const [el, c] of cards) {
        if (
          !c.video ||
          c.live ||
          c.ad ||
          c.kind ||
          el.classList.contains("brw-filtered")
        )
          continue;
        const needZone =
          zones &&
          (!c.category || (!c.subcategory && needsChild.has(c.category)));
        const detail =
          (needZone ||
            (uidRule && !c.uid) ||
            (timeRule && c.seconds == null) ||
            (s.vertical && c.vertical == null)) &&
          !videos.has(c.video);
        const needLevel =
          s.minLevel && c.level == null && (!c.uid || !levels.has(c.uid));
        if (!detail && !needLevel) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height || r.bottom <= 0 || r.top >= innerHeight)
          continue;
        if (detail || !c.uid) {
          if (!videos.has(c.video)) queue.add(c.video);
        } else queue.add(`up:${c.uid}`);
      }
    if (running && !queue.has(running.key)) pause();
    const key = queue.values().next().value;
    if (!key) return failures ? `本页 ${failures} 次补全失败` : "";
    if (!running) {
      if (spent >= LIMIT) return "本轮识别已达上限";
      const delay = next - performance.now();
      if (delay > 0) timer = window.setTimeout(schedule, Math.ceil(delay));
      else void start(key);
    }
    return `正在补全 · 待查 ${queue.size}`;
  }
  function more() {
    if (!stopped && spent >= LIMIT) spent = 0;
  }
  function menuHint(video: string, status: string, field: string) {
    return videos.has(video)
      ? `未取得${field}`
      : status.startsWith("正在")
        ? `正在识别${field}…`
        : status;
  }
  return { update, project, reset, pause, more, menuHint };
}
