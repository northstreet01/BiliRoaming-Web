import test from "node:test";
import assert from "node:assert/strict";
import { compile, defaults, validate, views, duration } from "../src/filter.ts";
const check = (config, card) =>
  compile({ ...defaults, ...config })(card).reason;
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
  assert.equal(check({ maxViews: 10000 }, { views: 10001 }), "播放量");
});
test("未知等级、分区默认放行，可选择严格，其他字段仍判定", () => {
  assert.equal(check(rule, {}), "");
  assert.equal(check(rule, { views: 0 }), "播放量");
  assert.equal(check({ ...rule, hideUnknown: true }, { level: 6 }), "资料未知");
  assert.equal(
    check({ ...rule, hideUnknown: true }, { category: "财经", level: 5 }),
    "",
  );
  assert.equal(check({ hideUnknown: true }, {}), "");
});
test("视频分区和 UID 等级分开标注，不传播到作者其他视频", () => {
  const input = {
    ...rule,
    levels: "12：0\n15:5",
    categories: "BV1xx411c7mD:动画",
  };
  assert.equal(check(input, { uid: "12" }), "UP 主等级");
  assert.equal(check(input, { uid: "15", id: "BV1xx411c7mD" }), "分区");
  assert.equal(check(input, { uid: "15", id: "av45" }), "");
});
test("推广优先，白名单覆盖一般规则，原版/暂停无效", () => {
  const s = { ...rule, allow: "123", block: "123\n456" };
  assert.equal(check(s, { uid: "123", views: 0 }), "");
  assert.equal(check(s, { uid: "456" }), "UID");
  assert.equal(check(s, { uid: "123", ad: true }), "推广");
  assert.equal(check({ ...s, mode: "original" }, { ad: true }), "");
  assert.equal(check({ ...s, enabled: false }, { ad: true }), "");
});
test("大小写不敏感、正则字符按文本、直播不套用视频门槛", () => {
  const s = { ...rule, authors: "主播", titles: "X.Y", reasons: "关注" };
  assert.equal(check(s, { title: "xay" }), "");
  assert.equal(check(s, { title: "x.y" }), "标题");
  assert.equal(check(s, { author: "主播一号" }), "UP 主名");
  assert.equal(check(s, { reason: "已关注" }), "推荐理由");
  assert.equal(check(s, { live: true, views: 2 }), "");
});
test("拒绝错误配置", () => {
  for (const extra of [
    { minLevel: 7 },
    { minLevel: -1 },
    { minViews: 1.2 },
    { minSeconds: 80, maxSeconds: 10 },
    { levels: "123:9" },
    { categories: "没有ID" },
    { allow: "aaa" },
    { mode: "invalid" },
  ])
    assert.ok(validate({ ...defaults, ...extra }));
  assert.equal(validate({ ...defaults, ...rule }), "");
});
