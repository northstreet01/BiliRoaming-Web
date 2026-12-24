import test from "node:test";
import assert from "node:assert/strict";
import { compile, defaults, playCount } from "../src/filter.ts";
import { parseInfo } from "../src/metadata.ts";
import { createLocal } from "../src/local.ts";
import { coverage, emptyReport } from "../src/report.ts";

const s = { ...defaults, lookup: true, verifyViews: true, minViews: 10000 };
const card = (text) => ({ video: "av1", ...playCount(text) });
test("只接收对应视频的非负整数播放量，保留 0", () => {
  for (const view of [0, 9999, 10000, -1, "10000", 1.5, null, NaN, 2 ** 53]) {
    const data = {
      View: { aid: 1, bvid: "BV14YU5zoE6T", stat: { view } },
      Card: { card: { stat: { view: 2 } } },
    };
    for (const key of ["av1", "BV14YU5zoE6T"])
      assert.equal(
        parseInfo(key, data)?.views,
        Number.isSafeInteger(view) && view >= 0 ? view : undefined,
      );
    assert.equal(parseInfo("av2", data), undefined);
  }
});
test("临界缩写仅在明确授权时跳过估算，仍匹配其他规则", () => {
  const near = card("1.0万");
  const threshold = { ...s, minViews: 10001 };
  assert.equal(compile(threshold)(near), "");
  assert.equal(compile({ ...threshold, lookup: false })(near), "播放量");
  assert.equal(compile({ ...threshold, verifyViews: false })(near), "播放量");
  assert.equal(
    compile({ ...threshold, zones: "游戏" })({ ...near, category: "游戏" }),
    "分区",
  );
  assert.equal(compile(threshold)(card("10000")), "播放量");
  assert.equal(compile(threshold)(card("10001")), "");
  assert.equal(compile(s)(card("9.9K")), "播放量");
  assert.equal(compile({ ...s, minViews: 9999 })(card("9.9K")), "");
  assert.equal(compile({ ...s, minViews: 11000 })(near), "播放量");
  assert.equal(compile({ ...s, minViews: 11000 })(card("1萬")), "");
});
test("同视频共享一致精确值，即使数字正好等于缩写值；不能传播冲突原数", () => {
  const project = (...cards) => [
    ...createLocal()
      .project(new Map(cards.map((c, i) => [i, c])), [])
      .values(),
  ];
  for (const count of ["9999", "10000"]) {
    const [a, b, c] = project(card("1万"), card(count), card(""));
    for (const item of [a, b, c]) {
      assert.equal(item.views, Number(count));
      assert.ok(!item.rounded);
      assert.equal(item.viewStep, undefined);
    }
  }
  const [a, b, c, d] = project(
    card("1万"),
    card("9999"),
    card("10001"),
    card(""),
  );
  assert.ok(a.rounded);
  assert.equal(b.views, 9999);
  assert.equal(c.views, 10001);
  assert.equal(d.views, undefined);
});
test("精度统计只含普通视频，区分临界暂缓与普通估算", () => {
  const r = emptyReport("ready");
  coverage(r, s, [
    card("0"),
    card("1.0万"),
    card("9.9K"),
    card(""),
    { live: true },
    { ad: true },
    { kind: "article" },
  ]);
  assert.deepEqual(r.plays, {
    exact: 1,
    estimated: 2,
    missing: 1,
    deferred: 1,
  });
  assert.equal(r.fields["播放量"], 3);
  assert.equal(r.totals["播放量"], 4);
});
