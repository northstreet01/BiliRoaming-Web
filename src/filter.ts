export const defaults = {
  mode: "enhanced" as "original" | "enhanced" | "custom",
  columns: 5,
  enabled: true,
  ads: true,
  live: false,
  minViews: 0,
  maxViews: 0,
  minLevel: 0,
  minSeconds: 0,
  maxSeconds: 0,
  hideUnknown: false,
  zones: "",
  channels: "",
  titles: "",
  authors: "",
  reasons: "",
  block: "",
  allow: "",
  levels: "",
  categories: "",
};
export type Settings = typeof defaults;
export type Card = {
  views?: number;
  seconds?: number;
  level?: number;
  uid?: string;
  id?: string;
  category?: string;
  channel?: string;
  title?: string;
  author?: string;
  reason?: string;
  ad?: boolean;
  live?: boolean;
};
export const lines = (s: string) => [
  ...new Set(
    s
      .split(/\r?\n/)
      .map((t) => t.trim())
      .filter(Boolean),
  ),
];
const words = (s: string) => lines(s.toLowerCase());
export function views(text: string) {
  const match = text
    .trim()
    .match(/^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*([万亿]?)(?:次?播放)?$/);
  if (!match || (match[2] && !match[3])) return;
  const n = Math.round(
    Number(match[1].replaceAll(",", "") + (match[2] ?? "")) *
      (match[3] === "亿" ? 1e8 : match[3] === "万" ? 1e4 : 1),
  );
  return Number.isSafeInteger(n) ? n : undefined;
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
  if (s.maxViews && s.maxViews < s.minViews)
    return "最高播放量不能小于最低播放量";
  if (s.maxSeconds && s.maxSeconds < s.minSeconds)
    return "最长时长不能小于最短时长";
  if (lines(s.block + "\n" + s.allow).some((v) => !/^[1-9]\d*$/.test(v)))
    return "UP 主名单每行只填一个数字 UID";
  if (lines(s.levels).some((v) => !/^[1-9]\d*\s*[:：]\s*[0-6]$/.test(v)))
    return "等级补充格式：数字 UID:等级（0–6）";
  if (
    lines(s.categories).some(
      (v) => !/^(BV[\da-zA-Z]{10}|av[1-9]\d*)\s*[:：]\s*[^\s:：].*$/.test(v),
    )
  )
    return "分区补充格式：视频 BV 号或 av 号:分区名";
  return "";
}
function pairs(s: string) {
  return new Map(
    lines(s).map((row) => {
      const i = row.search(/[:：]/);
      return [row.slice(0, i).trim(), row.slice(i + 1).trim()];
    }),
  );
}
export function compile(s: Settings) {
  const allow = new Set(lines(s.allow)),
    block = new Set(lines(s.block));
  const levels = pairs(s.levels),
    zones = pairs(s.categories);
  const active = s.mode !== "original" && s.enabled;
  const checks = [
    ["category", "分区", words(s.zones)],
    ["channel", "频道", words(s.channels)],
    ["title", "标题", words(s.titles)],
    ["author", "UP 主名", words(s.authors)],
    ["reason", "推荐理由", words(s.reasons)],
  ] as const;
  return (c: Card) => {
    const knownLevel =
      c.uid && levels.has(c.uid) ? Number(levels.get(c.uid)) : c.level;
    const category = (c.id && zones.get(c.id)) || c.category;
    const data = { ...c, level: knownLevel, category };
    const reason = () => {
      if (!active) return "";
      if (s.ads && c.ad) return "推广";
      if (c.uid && allow.has(c.uid)) return "";
      if (c.uid && block.has(c.uid)) return "UID";
      if (c.live && s.live) return "直播";
      if (!c.live && !c.ad) {
        if (
          c.views != null &&
          (c.views < s.minViews || (s.maxViews && c.views > s.maxViews))
        )
          return "播放量";
        if (
          c.seconds != null &&
          (c.seconds < s.minSeconds ||
            (s.maxSeconds && c.seconds > s.maxSeconds))
        )
          return "时长";
        if (knownLevel != null && knownLevel < s.minLevel) return "UP 主等级";
        if (
          s.hideUnknown &&
          ((s.minLevel && knownLevel == null) ||
            (checks[0][2].length && !category))
        )
          return "资料未知";
      }
      for (const [key, label, terms] of checks) {
        const value = data[key]?.toLowerCase();
        if (value && terms.some((t) => value.includes(t))) return label;
      }
      return "";
    };
    return { reason: reason(), level: knownLevel, category };
  };
}
