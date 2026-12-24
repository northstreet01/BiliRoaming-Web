export const defaults = {
  mode: "enhanced" as "original" | "enhanced" | "custom",
  columns: 5,
  enabled: true,
  ads: true,
  popular: false,
  related: false,
  banner: false,
  gameEntry: false,
  activity: false,
  live: false,
  vertical: false,
  article: false,
  bangumi: false,
  minViews: 0,
  lookup: false,
  verifyViews: false,
  minLevel: 0,
  minSeconds: 0,
  maxSeconds: 0,
  titlesRegex: false,
  reasonsRegex: false,
  authorsRegex: false,
  zones: "",
  channels: "",
  titles: "",
  authors: "",
  reasons: "",
  block: "",
};
export type Settings = typeof defaults;
export type Card = {
  video?: string;
  subcategory?: string;
  views?: number;
  rounded?: boolean;
  viewStep?: number;
  seconds?: number;
  level?: number;
  uid?: string;
  category?: string;
  channel?: string;
  title?: string;
  author?: string;
  reason?: string;
  ad?: boolean;
  live?: boolean;
  vertical?: boolean;
  kind?: "article" | "bangumi" | "banner" | "gameEntry" | "activity";
};
export function isEntry(c: Card) {
  return c.kind === "banner" || c.kind === "gameEntry" || c.kind === "activity";
}
export const lines = (s: string) => [
  ...new Set(
    s
      .split(/\r?\n/)
      .map((t) => t.trim())
      .filter(Boolean),
  ),
];

const scales: Record<string, number> = {
  万: 1e4,
  萬: 1e4,
  千万: 1e7,
  千萬: 1e7,
  亿: 1e8,
  億: 1e8,
  K: 1e3,
  M: 1e6,
  B: 1e9,
};
export function playCount(text: string) {
  const match = text
    .trim()
    .match(
      /^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(千[万萬]|[万萬亿億KMB]?)(?:次?播放)?$/,
    );
  if (!match || (match[2] && !match[3])) return {};
  const n = Math.round(
    Number(match[1].replaceAll(",", "") + (match[2] ?? "")) *
      (scales[match[3]] ?? 1),
  );
  if (!Number.isSafeInteger(n)) return {};
  if (!match[3]) return { views: n, rounded: false };
  const decimals = match[2] ? match[2].length - 1 : 0;
  return {
    views: n,
    rounded: true,
    viewStep: Math.max(1, scales[match[3]] / 10 ** decimals),
  };
}
// A displayed unit may be rounded to nearest or truncated. Only ask for a
// count when those plausible integer values straddle the inclusive minimum.
export function needsViewCheck(s: Settings, c: Card) {
  if (!s.enabled || !s.lookup || !s.verifyViews || !s.minViews) return false;
  if (c.views == null) return true;
  if (!c.rounded) return false;
  const step = c.viewStep ?? 1;
  return (
    s.minViews > c.views - Math.floor(step / 2) && s.minViews < c.views + step
  );
}
export function views(text: string) {
  return playCount(text).views;
}
export function duration(text: string) {
  if (!/^\d+:[0-5]\d(?::[0-5]\d)?$/.test(text)) return;
  const n = text.split(":").reduce((a, b) => 60 * a + Number(b), 0);
  return Number.isSafeInteger(n) ? n : undefined;
}
export function validate(s: Settings) {
  if (!["original", "enhanced", "custom"].includes(s.mode))
    return "无效的首页模式";
  for (const [k, d] of Object.entries(defaults)) {
    const v = s[k as keyof Settings];
    if (
      typeof v !== typeof d ||
      (typeof v === "number" && (!Number.isSafeInteger(v) || v < 0))
    )
      return "请填写非负整数，0 表示不限";
    if (typeof v === "string" && v.length > 30000)
      return "单个列表不能超过 30000 字符";
  }
  if (s.minLevel > 6 || s.columns < 3 || s.columns > 7)
    return "等级为 0–6，列数为 3–7";
  if (s.maxSeconds && s.maxSeconds < s.minSeconds)
    return "最长时长不能小于最短时长";
  if (lines(s.block).some((v) => !/^[1-9]\d*$/.test(v)))
    return "UID 只能填写正整数";
  for (const g of groups)
    if (g.regex && s[g.regex]) {
      try {
        for (const term of lines(s[g.key])) new RegExp(term);
      } catch {
        return `${g.label}的正则表达式无效`;
      }
    }
  return "";
}
export const groups = [
  { key: "titles", field: "title", label: "标题", regex: "titlesRegex" },
  { key: "reasons", field: "reason", label: "推荐原因", regex: "reasonsRegex" },
  { key: "block", field: "uid", label: "UID", regex: null },
  { key: "authors", field: "author", label: "UP 主", regex: "authorsRegex" },
  { key: "zones", field: "category", label: "分区", regex: null },
  { key: "channels", field: "channel", label: "频道", regex: null },
] as const;
export type Group = (typeof groups)[number];
export function literal(s: Settings, g: Group, value: string) {
  return g.regex && s[g.regex]
    ? value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    : value;
}
export type RuleHit = { label: string; text: string; count: number };
export function compile(s: Settings) {
  // Both paths walk the same ordered checks. Rendering exits on the first hit;
  // only the extension popup requests the rest, including zero-count rules.
  const rules: RuleHit[] = [];
  type Check = (c: Card) => number;
  const checks: Check[] = [];
  function add(label: string, text: string, test: (c: Card) => unknown) {
    const index = rules.push({ label, text, count: 0 }) - 1;
    checks.push((c) => (test(c) ? index : -1));
  }
  const video = (c: Card) => !c.live && !c.ad && !c.kind;
  if (s.mode !== "original" && s.ads) add("推广", "去除推广", (c) => c.ad);
  if (s.mode !== "original" && s.enabled) {
    if (s.banner) add("首页轮播", "屏蔽首页轮播", (c) => c.kind === "banner");
    if (s.gameEntry)
      add("游戏入口", "屏蔽游戏入口", (c) => c.kind === "gameEntry");
    if (s.activity)
      add("活动入口", "屏蔽活动入口", (c) => c.kind === "activity");
    if (s.live) add("直播", "屏蔽直播", (c) => c.live && c.kind !== "banner");
    if (s.article) add("专栏", "屏蔽专栏", (c) => c.kind === "article");
    if (s.bangumi) add("番剧影视", "屏蔽番剧影视", (c) => c.kind === "bangumi");
    if (s.vertical) add("竖屏", "屏蔽竖屏视频", (c) => video(c) && c.vertical);
    if (s.minViews)
      add(
        "播放量",
        `低于 ${s.minViews.toLocaleString("zh-CN")} 次`,
        (c) =>
          video(c) &&
          c.views != null &&
          c.views < s.minViews &&
          !needsViewCheck(s, c),
      );
    if (s.minSeconds)
      add(
        "时长",
        `短于 ${s.minSeconds} 秒`,
        (c) => video(c) && c.seconds != null && c.seconds < s.minSeconds,
      );
    if (s.maxSeconds)
      add(
        "时长",
        `长于 ${s.maxSeconds} 秒`,
        (c) => video(c) && c.seconds != null && c.seconds > s.maxSeconds,
      );
    if (s.minLevel)
      add(
        "UP 主等级",
        `低于 Lv${s.minLevel}`,
        (c) => video(c) && c.level != null && c.level < s.minLevel,
      );
    for (const g of groups) {
      const terms = lines(s[g.key]);
      if (!terms.length) continue;
      if (g.field === "uid") {
        const ids = new Map<string, number>();
        for (const text of terms)
          ids.set(text, rules.push({ label: g.label, text, count: 0 }) - 1);
        checks.push((c) =>
          c.kind !== "banner" && c.uid ? (ids.get(c.uid) ?? -1) : -1,
        );
        continue;
      }
      for (const text of terms) {
        const pattern = g.regex && s[g.regex] ? new RegExp(text) : null;
        add(g.label, text, (c) => {
          if (c.kind === "banner") return false;
          const value = c[g.field];
          return (
            (g.key === "zones" && c.subcategory?.includes(text)) ||
            (value && (pattern ? pattern.test(value) : value.includes(text)))
          );
        });
      }
    }
  }
  function decide(c: Card) {
    for (const check of checks) {
      const i = check(c);
      if (i >= 0) return rules[i].label;
    }
    return "";
  }
  function countHits(cards: Iterable<Card>) {
    const rows = rules.map((rule) => ({ ...rule }));
    for (const c of cards)
      for (const check of checks) {
        const i = check(c);
        if (i >= 0) rows[i].count++;
      }
    return rows;
  }
  return Object.assign(decide, { countHits });
}
