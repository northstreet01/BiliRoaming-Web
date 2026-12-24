import type { createLookup } from "./lookup.ts";
import type { RefillState } from "./refill.ts";
import {
  needsViewCheck,
  groups,
  isEntry,
  type Settings,
  type Card,
} from "./filter.ts";
export function emptyReport(
  state:
    | "disabled"
    | "otherTab"
    | "loading"
    | "away"
    | "original"
    | "empty"
    | "error"
    | "ready"
    | "offline",
) {
  return {
    state,
    environment: "",
    home: false,
    lookup: "",
    refill: "idle" as RefillState,
    scanned: 0,
    reused: 0,
    requests: 0,
    plays: { exact: 0, estimated: 0, missing: 0, deferred: 0 },
    zoneGaps: {} as Record<string, number>,
    levelGaps: {} as Record<string, number>,
    kept: 0,
    matched: 0,
    hidden: 0,
    restored: 0,
    revealed: false,
    reasons: {} as Record<string, number>,
    fields: {} as Record<string, number>,
    totals: {} as Record<string, number>,
    missing: [] as string[],
  };
}
export type Report = ReturnType<typeof emptyReport>;
type LookupStatus = Pick<
  ReturnType<typeof createLookup>,
  "zoneGap" | "detailState" | "levelState"
>;
export function coverage(
  report: Report,
  s: Settings,
  cards: Card[],
  lookup?: LookupStatus,
) {
  const content = cards.filter((c) => !isEntry(c));
  const videos = content.filter((c) => !c.ad && !c.live && !c.kind);
  const missing: string[] = [];
  let missingChild = 0;
  const checkZones = lookup && s.enabled && !!s.zones.trim();
  for (const c of videos) {
    if (checkZones) {
      const gap = lookup.zoneGap(c);
      if (gap) {
        if (gap === "子分区") missingChild++;
        const state = lookup.detailState(c, s.lookup);
        report.zoneGaps[state] = (report.zoneGaps[state] ?? 0) + 1;
      }
    }
    if (lookup && s.enabled && s.minLevel && c.level == null) {
      const state = lookup.levelState(c, s.lookup);
      report.levelGaps[state] = (report.levelGaps[state] ?? 0) + 1;
    }
    if (c.views == null) report.plays.missing++;
    else if (!c.rounded) report.plays.exact++;
    else {
      report.plays.estimated++;
      if (needsViewCheck(s, c)) report.plays.deferred++;
    }
  }
  if (missingChild) {
    missing.push("子分区");
    report.missing.push(`所需子分区缺失 ${missingChild} 张`);
  }
  const fields: [keyof Card, string, boolean][] = [
    ["views", "播放量", !!s.minViews],
    ["seconds", "时长", !!(s.minSeconds || s.maxSeconds)],
    ["level", "等级", !!s.minLevel],
    ["subcategory", "子分区", false],
    ["vertical", "横竖屏", s.vertical],
    ...groups.map(
      (g) =>
        [g.field, g.label, !!s[g.key].trim()] as [keyof Card, string, boolean],
    ),
  ];
  for (const [field, label, active] of fields) {
    const eligible = [
      "views",
      "seconds",
      "vertical",
      "level",
      "category",
      "subcategory",
      "channel",
    ].includes(field)
      ? videos
      : content;
    const count = eligible.filter((c) => c[field] != null).length;
    report.totals[label] = eligible.length;
    report.fields[label] = count;
    if (active && s.enabled && count < eligible.length) {
      missing.push(label);
      report.missing.push(`${label} ${count}/${eligible.length}`);
    }
  }
  return missing;
}
function gapSummary(label: string, counts: Record<string, number>) {
  const text = Object.entries(counts ?? {})
    .map(([name, n]) => `${name} ${n}`)
    .join(" · ");
  return text ? `${label}信息不足：${text}` : "";
}
export function zoneSummary({ zoneGaps }: Report) {
  return gapSummary("分区", zoneGaps);
}
export function levelSummary({ levelGaps }: Report) {
  return gapSummary("等级", levelGaps);
}
export function viewSummary({ plays }: Report) {
  if (!plays) return "";
  const { exact, estimated, missing, deferred } = plays;
  return (
    `播放量：精确 ${exact} · 估算 ${estimated} · 缺失 ${missing}` +
    (deferred ? `\n${deferred} 张接近门槛，未按估算值屏蔽。` : "")
  );
}
// Reuse the actual first match and the report's applicability rules. Never
// attach the user's keywords or thresholds to the page's DOM.
export function diagnose(
  s: Settings,
  c: Card,
  raw: Card,
  local: Card,
  reason: string,
  lookup: LookupStatus,
) {
  const single = emptyReport("ready");
  const missing = coverage(single, s, [c], lookup);
  const rows: [string, string][] = [];
  function source(key: keyof Card) {
    const same = (v: Card) =>
      v[key] === c[key] && (key !== "views" || !!v.rounded === !!c.rounded);
    return same(raw) ? "卡片" : same(local) ? "本地补齐" : "公开补查";
  }
  if (!c.live && !c.ad && !c.kind) {
    const zone = [c.category, c.subcategory].filter(Boolean).join(" / ");
    const detail = lookup.detailState(c, s.lookup);
    rows.push([
      "分区",
      zone
        ? `${zone} · ${source(c.subcategory ? "subcategory" : "category")}`
        : detail,
    ]);
    if (s.zones.trim() && lookup.zoneGap(c) === "子分区")
      rows.push(["子分区", detail]);
    rows.push(
      [
        "UP 主等级",
        c.level == null
          ? s.minLevel
            ? lookup.levelState(c, s.lookup)
            : "未取得"
          : `Lv${c.level} · ${source("level")}`,
      ],
      [
        "播放量",
        c.views == null
          ? "未取得"
          : `${c.views.toLocaleString("zh-CN")} · ${c.rounded ? "估算" : "精确"} · ${source("views")}`,
      ],
    );
    if (s.minSeconds || s.maxSeconds)
      rows.push([
        "时长",
        c.seconds == null ? "未取得" : `${c.seconds} 秒 · ${source("seconds")}`,
      ]);
    if (s.vertical)
      rows.push([
        "画面",
        c.vertical == null ? "未取得" : c.vertical ? "竖屏" : "横屏",
      ]);
  }
  const note = [
    missing.length ? `缺少${missing.join("、")}，对应条件无法判断。` : "",
    single.plays.deferred ? "播放量接近门槛，暂不按估算值屏蔽。" : "",
  ].join("");
  const verdict = reason
    ? `临时显示 · 首个命中：${reason}`
    : note
      ? "暂时保留 · 部分条件未判断"
      : "保留 · 未命中规则";
  return { verdict, rows, note };
}
export function status(r: Report) {
  switch (r.state) {
    case "offline":
      return "未连接到当前标签页";
    case "disabled":
      return "当前页面未开启联动";
    case "away":
      return "不在支持的页面";
    case "original":
      return "官方原版 · 不过滤";
    case "loading":
      return "正在识别推荐列表";
    case "error":
      return "读取配置或处理页面失败";
    case "otherTab":
      return "当前不是个性推荐";
    case "empty":
      return "未识别到推荐卡片";
  }
  if (r.revealed) return "正在临时显示";
  if (r.hidden + (r.restored ?? 0) < r.matched) return "有命中未隐藏";
  if (r.restored) return `已单独恢复 ${r.restored} 张`;
  if (r.plays?.deferred) return "部分播放量未核实";
  if (r.missing.length) return "部分规则缺少数据";
  return r.hidden ? "已隐藏命中卡片" : "已扫描 · 暂无命中";
}
