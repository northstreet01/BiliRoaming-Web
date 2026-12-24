import test from "node:test";
import assert from "node:assert/strict";
import { compile, defaults, playCount } from "../src/filter.ts";
import { createLookup } from "../src/lookup.ts";
import { coverage, diagnose, emptyReport, zoneSummary } from "../src/report.ts";

const setup = (zones) => {
  const lookup = createLookup(() => {});
  const s = { ...defaults, zones };
  lookup.update(new Map(), s);
  return { lookup, s };
};

test("只有能命中子分区且未命中一级的规则才需要子分区", () => {
  const cards = [
    { category: "游戏", video: "av1" },
    { category: "知识", video: "av2" },
    { live: true },
    { kind: "article" },
    { ad: true },
  ];
  for (const [terms, gaps] of [
    ["射击", 1],
    ["游戏\n射击", 0],
    ["射击游戏\n应试教育", 2],
    ["舞蹈", 0],
    ["", 0],
  ]) {
    const { s, lookup } = setup(terms);
    const r = emptyReport("ready");
    coverage(r, s, cards, lookup);
    assert.equal(
      zoneSummary(r),
      gaps ? `分区信息不足：未开启补全 ${gaps}` : "",
    );
    assert.equal(r.missing.length, Number(gaps > 0));
    assert.equal(lookup.requests, 0);
  }
});
test("单卡诊断保留精度、零等级、来源和实际首个命中，不输出规则", () => {
  const { s, lookup } = setup("射击");
  Object.assign(s, {
    lookup: true,
    verifyViews: true,
    minViews: 10001,
    minLevel: 4,
    titles: "私有文字",
  });
  const raw = {
    title: "私有文字示例",
    video: "av1",
    category: "游戏",
    ...playCount("1.0万"),
  };
  const local = { ...raw, level: 0 };
  const d = diagnose(s, local, raw, local, compile(s)(local), lookup);
  assert.match(d.verdict, /首个命中：UP 主等级/);
  assert.match(d.note, /子分区/);
  assert.match(d.note, /暂不按估算值屏蔽/);
  assert.match(JSON.stringify(d), /Lv0 · 本地补齐/);
  assert.doesNotMatch(JSON.stringify(d), /私有文字|10001/);
  const final = {
    ...local,
    views: 10000,
    rounded: false,
    subcategory: "射击游戏",
  };
  const next = diagnose(s, final, raw, local, compile(s)(final), lookup);
  assert.match(next.verdict, /首个命中：播放量/);
  assert.match(JSON.stringify(next), /精确 · 公开补查/);
  assert.equal(next.note, "");
  assert.equal(lookup.requests, 0);
});
test("未查询不是失败，非视频跳过视频门槛", () => {
  const { lookup, s } = setup("游戏");
  assert.equal(lookup.detailState({ video: "av1" }, true), "未补查");
  assert.equal(lookup.detailState({}, true), "无视频 ID");
  const c = { live: true };
  const result = diagnose(
    { ...s, minViews: 1, minLevel: 5 },
    c,
    c,
    c,
    "",
    lookup,
  );
  assert.equal(result.verdict, "保留 · 未命中规则");
  assert.equal(result.note, "");
  assert.deepEqual(result.rows, []);
});
