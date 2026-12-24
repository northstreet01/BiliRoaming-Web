import test from "node:test";
import assert from "node:assert/strict";
import { defaults, compile } from "../src/filter.ts";
import { importRules, exportRules, ruleCount } from "../src/backup.ts";
import { pageType } from "../src/pages.ts";
import { pageLevels } from "../src/lookup.ts";
import { parseInfo } from "../src/metadata.ts";
test("限定播放页与热门三类列表，不匹配其它页面", () => {
  for (const path of [
    "/v/popular",
    "/v/popular/all/",
    "/v/popular/weekly",
    "/v/popular/history",
  ])
    assert.equal(pageType(path), "popular");
  for (const path of ["/video/av123", "/video/BV14YU5zoE6T/"])
    assert.equal(pageType(path), "related");
  for (const path of [
    "/v/popular/rank/all",
    "/video/av123/extra",
    "/video/bad",
    "/read/cv1",
  ])
    assert.equal(pageType(path), undefined);
  assert.equal(defaults.related || defaults.popular, false);
});
test("备份仅迁移规则、正则、门槛与类型，不改变隐私和页面范围", () => {
  const r = importRules(
    exportRules({
      ...defaults,
      titles: "兔子\n企鹅",
      titlesRegex: true,
      block: "99",
      minLevel: 5,
      banner: true,
      popular: true,
      related: true,
      lookup: true,
      verifyViews: true,
      mode: "custom",
    }),
  );
  assert.equal(ruleCount(r), 3);
  assert.ok(r.titlesRegex && r.banner && r.minLevel === 5);
  for (const k of [
    "lookup",
    "verifyViews",
    "mode",
    "columns",
    "enabled",
    "popular",
    "related",
  ])
    assert.ok(!(k in r));
  const payload = JSON.parse(exportRules(defaults));
  for (const patch of [
    { block: "wrong" },
    { lookup: true },
    { verifyViews: true },
    { minViews: -1 },
    { banner: 0 },
    { minLevel: 7 },
    { titlesRegex: true, titles: "(" },
    { titles: undefined },
    { authors: "a".repeat(30001) },
  ])
    assert.throws(() =>
      importRules(
        JSON.stringify({ ...payload, rules: { ...payload.rules, ...patch } }),
      ),
    );
  for (const raw of [
    "{",
    "[]",
    "null",
    JSON.stringify({ ...payload, format: "bad" }),
    JSON.stringify({ ...payload, lookup: true }),
  ])
    assert.throws(() => importRules(raw));
});
test("游戏入口与游戏分区独立，轮播服从净化开关", () => {
  const f = compile({
    ...defaults,
    gameEntry: true,
    activity: true,
    banner: true,
  });
  assert.equal(f({ category: "游戏" }), "");
  assert.equal(f({ kind: "gameEntry" }), "游戏入口");
  assert.equal(f({ kind: "activity" }), "活动入口");
  assert.equal(f({ kind: "banner" }), "首页轮播");
  assert.equal(
    compile({ ...defaults, banner: true, enabled: false })({ kind: "banner" }),
    "",
  );
});
test("按稿件校验 UID、时长，不将缺失或异常时长当作零", () => {
  const View = { aid: 42, owner: { mid: 77 }, duration: 90 };
  const c = parseInfo("av42", { View });
  assert.equal(c.uid, "77");
  assert.equal(c.seconds, 90);
  assert.equal(parseInfo("av12", { View }), undefined);
  for (const duration of [0, -1, "90", undefined])
    assert.equal(
      parseInfo("av42", { View: { ...View, duration } }).seconds,
      undefined,
    );
});

test("页面等级按 UID 复用，保留等级 0，冲突和非普通视频不传播", () => {
  const levels = pageLevels([
    { uid: "1", level: 0 },
    { uid: "1", level: 4, ad: true },
    { uid: "2", level: 3 },
    { uid: "2", level: 6 },
    { uid: "2", level: 3 },
    { uid: "3", kind: "bangumi", level: 5 },
    { uid: "4", live: true, level: 6 },
  ]);
  assert.equal(levels.get("1"), 0);
  assert.equal(levels.get("2"), undefined);
  assert.equal(levels.has("3"), false);
  assert.equal(levels.has("4"), false);
});
