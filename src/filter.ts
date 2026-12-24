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
export function compile(s: Settings) {
  const checks = groups.map((g) => {
    const terms = lines(s[g.key]);
    const patterns =
      g.regex && s[g.regex] ? terms.map((x) => new RegExp(x)) : null;
    const exact = g.field === "uid" ? new Set(terms) : null;
    return (c: Card) => {
      const v = c[g.field];
      const child = c.subcategory;
      if (g.key === "zones" && child && terms.some((t) => child.includes(t)))
        return g.label;
      return v &&
        (exact
          ? exact.has(v)
          : patterns
            ? patterns.some((r) => r.test(v))
            : terms.some((t) => v.includes(t)))
        ? g.label
        : "";
    };
  });
  return (c: Card) => {
    if (s.mode === "original") return "";
    if (s.ads && c.ad) return "推广";
    if (!s.enabled) return "";
    if (c.kind === "banner") return s.banner ? "首页轮播" : "";
    if (c.kind === "gameEntry" && s.gameEntry) return "游戏入口";
    if (c.kind === "activity" && s.activity) return "活动入口";
    if (c.live && s.live) return "直播";
    if (c.kind === "article" && s.article) return "专栏";
    if (c.kind === "bangumi" && s.bangumi) return "番剧影视";
    if (!c.live && !c.ad && !c.kind) {
      if (c.vertical && s.vertical) return "竖屏";
      if (c.views != null && c.views < s.minViews && !needsViewCheck(s, c))
        return "播放量";
      if (
        c.seconds != null &&
        (c.seconds < s.minSeconds || (s.maxSeconds && c.seconds > s.maxSeconds))
      )
        return "时长";
      if (c.level != null && c.level < s.minLevel) return "UP 主等级";
    }
    for (const check of checks) {
      const hit = check(c);
      if (hit) return hit;
    }
    return "";
  };
}
