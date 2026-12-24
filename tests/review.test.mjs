import test from "node:test";
import assert from "node:assert/strict";
import { compile, defaults } from "../src/filter.ts";
import { createReview } from "../src/review.ts";
import { emptyReport, status } from "../src/report.ts";

test("逐条独立计数：保留首因、同词父子去重、同卡重叠、正则与精确 UID", () => {
  const decide = compile({
    ...defaults,
    ads: false,
    minViews: 100,
    minLevel: 4,
    minSeconds: 10,
    maxSeconds: 90,
    titlesRegex: true,
    titles: "^预告\n告片\n^预告\n__proto__",
    reasons: "推荐",
    block: "12\n123",
    authors: "小林",
    zones: "游戏\n射击",
    channels: "攻略",
  });
  const a = {
    title: "预告片",
    uid: "123",
    author: "小林",
    category: "游戏",
    subcategory: "射击游戏",
    reason: "为你推荐",
    channel: "攻略",
    seconds: 9,
    views: 99,
    level: 3,
  };
  const b = { title: "片尾预告", uid: "1234", category: "游戏", seconds: 91 };
  assert.equal(decide(a), "播放量");
  assert.equal(decide(b), "时长");
  const rows = decide.countHits([a, b]);
  assert.deepEqual(
    rows.map((r) => r.count),
    [1, 1, 1, 1, 1, 1, 0, 1, 0, 1, 1, 2, 1, 1],
  );
  assert.deepEqual(decide.countHits([a, b]), rows);
  assert.ok(decide.countHits([]).every((r) => r.count === 0));
});

test("隐藏和分析共用适用范围，缺字段和未核实临界值跳过，停用只保留独立推广", () => {
  const s = {
    ...defaults,
    live: true,
    banner: true,
    titles: "abc",
    minViews: 10001,
    lookup: true,
    verifyViews: true,
  };
  const cards = [
    { kind: "banner", title: "abc", views: 0 },
    { ad: true, views: 1 },
    { live: true, title: "abc", views: 0 },
    {},
    { views: 10000, rounded: true, viewStep: 1000 },
  ];
  const d = compile(s);
  assert.deepEqual(cards.map(d), ["首页轮播", "推广", "直播", "", ""]);
  assert.deepEqual(
    d.countHits(cards).map((r) => r.count),
    [1, 1, 1, 0, 1],
  );
  assert.deepEqual(
    compile({ ...s, enabled: false })
      .countHits(cards)
      .map((r) => r.label),
    ["推广"],
  );
  assert.deepEqual(compile({ ...s, mode: "original" }).countHits(cards), []);
});

test("单条恢复只认当前普通视频，合并同 ID，丢弃过期会话与被复用的槽位", () => {
  const r = createReview(),
    token = r.session,
    a = {},
    b = {};
  const card = { video: "av1", title: "A" };
  for (const invalid of [
    { ad: true },
    { kind: "article" },
    { live: true },
    { video: undefined },
  ]) {
    r.begin();
    r.record(a, { ...card, ...invalid }, "标题");
    r.finish();
    assert.deepEqual(r.videos(), []);
    assert.equal(r.change(token, "av1", true), false);
  }
  r.begin();
  r.record(a, card, "标题");
  r.record(b, card, "分区");
  r.hidden.add(a);
  r.finish();
  assert.deepEqual(r.videos(), [
    {
      id: "av1",
      title: "A",
      author: "",
      copies: 2,
      hidden: 1,
      reasons: ["标题", "分区"],
      restored: false,
    },
  ]);
  assert.ok(r.change(token, "av1", true));
  r.begin();
  assert.ok(r.record(b, card, "标题"));
  r.finish();
  r.begin();
  assert.equal(r.record(b, { ...card, video: "av2" }, "标题"), false);
  r.finish();
  assert.equal(r.change(token, "av1", true), false);
  r.begin();
  assert.equal(r.record(b, card, "标题"), false);
  r.reset();
  r.record(a, card, "标题");
  assert.equal(r.change(token, "av1", true), false);
  assert.ok(r.change(r.session, "av1", true));
  assert.ok(r.change(r.session, null, false));
  assert.equal(r.videos()[0].restored, false);
});
test("单独恢复与其他卡片的样式冲突分开报告", () => {
  const r = { ...emptyReport("ready"), matched: 3, hidden: 1, restored: 2 };
  assert.equal(status(r), "已单独恢复 2 张");
  assert.equal(status({ ...r, hidden: 0 }), "有命中未隐藏");
  assert.equal(status({ ...r, revealed: true, hidden: 0 }), "正在临时显示");
});
