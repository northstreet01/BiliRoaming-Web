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
    lookup: "",
    refill: "idle" as RefillState,
    scanned: 0,
    reused: 0,
    requests: 0,
    plays: { exact: 0, estimated: 0, missing: 0, deferred: 0 },
    kept: 0,
    matched: 0,
    hidden: 0,
    revealed: false,
    reasons: {} as Record<string, number>,
    fields: {} as Record<string, number>,
    totals: {} as Record<string, number>,
    missing: [] as string[],
  };
}
export type Report = ReturnType<typeof emptyReport>;
export function coverage(report: Report, s: Settings, cards: Card[]) {
  const content = cards.filter((c) => !isEntry(c));
  const videos = content.filter((c) => !c.ad && !c.live && !c.kind);
  for (const c of videos) {
    if (c.views == null) report.plays.missing++;
    else if (!c.rounded) report.plays.exact++;
    else {
      report.plays.estimated++;
      if (needsViewCheck(s, c)) report.plays.deferred++;
    }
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
    if (active && s.enabled && count < eligible.length)
      report.missing.push(`${label} ${count}/${eligible.length}`);
  }
}
export function viewSummary({ plays }: Report) {
  if (!plays) return "";
  const { exact, estimated, missing, deferred } = plays;
  return (
    `播放量：精确 ${exact} · 估算 ${estimated} · 缺失 ${missing}` +
    (deferred ? `\n${deferred} 张接近门槛，未按估算值屏蔽。` : "")
  );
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
  if (r.hidden < r.matched) return "有命中未隐藏";
  if (r.plays?.deferred) return "部分播放量未核实";
  if (r.missing.length) return "部分规则缺少数据";
  return r.hidden ? "已隐藏命中卡片" : "已扫描 · 暂无命中";
}
