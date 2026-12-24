import test from "node:test";
import assert from "node:assert/strict";
import {
  compile,
  defaults,
  validate,
  views,
  duration,
  groups,
  literal,
} from "../src/filter.ts";
const check = (config, card) => compile({ ...defaults, ...config })(card);
const rule = {
  minLevel: 4,
  minViews: 10000,
  zones: "游戏\n 动画",
  channels: "单机",
  minSeconds: 60,
  maxSeconds: 900,
};
test("播放量支持中文单位、精确零、千分位和缺失", () => {
  for (const [s, v] of [
    ["1.2万", 12000],
    ["1.2 萬", 12000],
    ["1.25K", 1250],
    ["3.1M", 3100000],
    ["2K likes", undefined],
    ["1.7 千万", 17000000],
    ["1.2千万赞", undefined],
    ["1.03亿", 103000000],
    ["1,000", 1000],
    ["0", 0],
    ["9999次播放", 9999],
    ["--", undefined],
    ["", undefined],
    ["2万赞", undefined],
    ["1.3", undefined],
  ])
    assert.equal(views(s), v);
});
test("分秒和时分秒", () => {
  for (const [s, n] of [
    ["59:05", 3545],
    ["1:02:03", 3723],
    ["9:66", undefined],
    ["直播", undefined],
  ])
    assert.equal(duration(s), n);
});
test("门槛边界保留，任一条件命中即隐藏", () => {
  for (const [c, r] of [
    [{ views: 10000, level: 4, seconds: 60 }, ""],
    [{ level: 3 }, "UP 主等级"],
    [{ level: 0 }, "UP 主等级"],
    [{ views: 9999 }, "播放量"],
    [{ seconds: 59 }, "时长"],
    [{ seconds: 900 }, ""],
    [{ seconds: 901 }, "时长"],
    [{ category: "网络游戏" }, "分区"],
    [{ channel: "单机游戏" }, "频道"],
    [{ title: "游戏" }, ""],
    [{}, ""],
  ])
    assert.equal(check(rule, c), r);
});
test("缺失字段放行，其余条件照常判断", () => {
  assert.equal(check(rule, {}), "");
  assert.equal(check(rule, { views: 0 }), "播放量");
});
test("推广独立于净化开关，官方原版完全停用", () => {
  const s = { ...rule, enabled: false };
  assert.equal(check(s, { ad: true }), "推广");
  assert.equal(check(s, { views: 1 }), "");
  assert.equal(check({ ...s, mode: "original" }, { ad: true }), "");
});
test("三组正则独立；菜单添加的选项按字面转义", () => {
  for (const g of groups.filter((g) => g.regex)) {
    const s = { ...defaults, [g.regex]: true };
    s[g.key] = literal(s, g, "[v1] A.B");
    assert.equal(check(s, { [g.field]: "[v1] A.B" }), g.label);
    assert.equal(check(s, { [g.field]: "[v1] AxB" }), "");
  }
});
test("UID 精确匹配，直播不套用视频门槛", () => {
  const s = { ...rule, block: "12", authors: "主播", reasons: "关注" };
  assert.equal(check(s, { uid: "12" }), "UID");
  assert.equal(check(s, { uid: "123" }), "");
  assert.equal(check(s, { author: "主播一号" }), "UP 主");
  assert.equal(check(s, { reason: "已关注" }), "推荐原因");
  assert.equal(check(s, { live: true, views: 1 }), "");
});
test("拒绝错误配置", () => {
  for (const extra of [
    { minLevel: 7 },
    { minLevel: -1 },
    { minViews: 1.2 },
    { minSeconds: 80, maxSeconds: 10 },
    { block: "aaa" },
    { mode: "invalid" },
  ])
    assert.ok(validate({ ...defaults, ...extra }));
  assert.equal(validate({ ...defaults, ...rule }), "");
});

test("标题区分大小写，正则只在对应分组开启，错误正则不保存", () => {
  assert.equal(check({ titles: "ABC" }, { title: "abc" }), "");
  assert.equal(
    check({ titles: "^游戏", titlesRegex: true }, { title: "游戏实况" }),
    "标题",
  );
  assert.ok(validate({ ...defaults, authors: "[", authorsRegex: true }));
});
