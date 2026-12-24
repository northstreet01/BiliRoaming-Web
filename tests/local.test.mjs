import test from "node:test";
import assert from "node:assert/strict";
import { createLocal, parseRows } from "../src/local.ts";
import { feedRows } from "../src/feed.ts";
const bv = "BV1234567890";
const item = {
  goto: "av",
  id: 1,
  bvid: bv,
  owner: { mid: 11, level_info: { current_level: 0 } },
  stat: { view: 0 },
  tid_v2: 2071,
  duration: 65,
};
const sample = (...items) =>
  feedRows("/", {
    __pinia: { feed: { data: { recommend: { item: items } } } },
  });
const row = sample(item)[0];
test("首页仅摘取推荐字段，不触碰用户、广告、弹幕或其他列表", () => {
  const source = {
    ...item,
    title: "private",
    track_id: "private",
    get user() {
      throw Error("user");
    },
    stat: { view: 0, danmaku: 99 },
  };
  assert.deepEqual(
    sample(source, { ...item, goto: "ad" }, { ...item, is_stock: 1 }),
    [row],
  );
  assert.doesNotMatch(JSON.stringify(row), /private|99|user/);
  assert.deepEqual(
    feedRows("/v/popular", {
      get __pinia() {
        throw Error("wrong page");
      },
    }),
    [],
  );
  const state = {
    __INITIAL_STATE__: {
      aid: 3,
      bvid: bv,
      related: [{ aid: 1, owner: { mid: 11 }, stat: { view: 2 } }],
    },
  };
  assert.equal(feedRows("/video/av3/", state).length, 1);
  assert.equal(feedRows("/video/av4/", state).length, 0);
});
test("按 BV/av 关联，保留零值，忽略旧 tid、标签、错误 ID 和等级", () => {
  const rows = parseRows([row]);
  const c = rows.get(bv);
  assert.equal(rows.get("av1"), c);
  assert.equal(c.level, 0);
  assert.equal(c.views, 0);
  assert.equal(c.seconds, 65);
  assert.equal(c.subcategory, "射击游戏");
  for (const bad of [
    null,
    false,
    {},
    { ...row, aid: -1, bvid: "bad" },
    { ...row, uid: "00" },
    { ...row, uid: Number.MAX_SAFE_INTEGER + 1 },
  ])
    assert.equal(parseRows([bad]).size, 0);
  const wrong = parseRows([
    {
      ...row,
      level: 7,
      views: -1,
      tid: 2071,
      tid_v2: null,
      tname: "游戏",
      tag: "游戏",
    },
  ]).get(bv);
  for (const f of ["category", "level", "views", "channel"])
    assert.equal(wrong[f], undefined);
  assert.equal(parseRows([row, { ...row, uid: 22 }]).get(bv), undefined);
});
test("当前卡片优先，冲突不串卡；跨批保留到卸载，重置后清空", () => {
  const local = createLocal();
  const project = (cards, rows = []) => [
    ...local.project(new Map(cards.map((c, i) => [i, c])), rows).values(),
  ];
  const base = { video: "av1", uid: "11" };
  const [a, b] = project(
    [
      { ...base, category: "知识", views: 9 },
      { video: "av2", uid: "11" },
    ],
    [row],
  );
  assert.equal(a.category, "知识");
  assert.equal(a.subcategory, undefined);
  assert.equal(a.views, 9);
  assert.equal(b.level, 0);
  assert.equal(b.category, undefined);
  assert.equal(project([base])[0].views, 0);
  assert.equal(
    project([{ video: "av1", uid: "12" }], [row])[0].level,
    undefined,
  );
  project([]);
  assert.deepEqual(project([base]), [base]);
  assert.equal(
    project(
      [{ ...base, views: 10000, rounded: true }],
      [{ ...row, views: 9998 }],
    )[0].views,
    9998,
  );
  local.reset();
  assert.deepEqual(project([base]), [base]);
  const duplicates = project([
    base,
    { ...base, category: "游戏", views: 0 },
    { ...base, live: true },
  ]);
  assert.equal(duplicates[0].views, 0);
  assert.equal(duplicates[0].category, "游戏");
  assert.equal(duplicates[2].views, undefined);
  assert.equal(
    project([base, { ...base, uid: "22", category: "知识" }])[0].category,
    undefined,
  );
});
test("首屏转换结构、无效响应和超限输入安全降级", () => {
  const head = {
    goto: "av",
    aid: 7,
    author: { mid: 80 },
    stats: { view: 8999 },
    duration: 90,
    args: { rname: "射击游戏" },
  };
  const rows = feedRows("/index.html", {
    __pinia: { feed: { data: { head: { recommend: [head] } } } },
  });
  const c = parseRows(rows).get("av7");
  assert.equal(c.category, "游戏");
  assert.equal(c.views, 8999);
  assert.equal(c.uid, "80");
  assert.equal(c.level, undefined);
  assert.equal(parseRows(null).size, 0);
  assert.equal(parseRows(Array(201).fill(row)).size, 0);
  assert.equal(sample(...Array(400).fill(item)).length, 200);
});

test("首屏和后续推荐并存时按视频和 UID 补齐，不覆盖新播放量或拼接冲突标识", () => {
  const first = {
    goto: "av",
    aid: 1,
    bvid: bv,
    author: item.owner,
    stats: { view: 1234 },
    args: { rname: "射击游戏" },
  };
  const rows = (override = {}) =>
    parseRows(
      feedRows("/", {
        __pinia: {
          feed: {
            data: {
              recommend: {
                item: [{ ...item, tid_v2: 1008, owner: { mid: 11 } }],
              },
              head: {
                recommend: [
                  { ...first, ...override },
                  { ...first, aid: 2, bvid: undefined },
                ],
              },
            },
          },
        },
      }),
    );
  const result = rows();
  for (const key of [bv, "av1", "av2"]) {
    assert.equal(result.get(key)?.level, 0);
    assert.equal(result.get(key)?.subcategory, "射击游戏");
  }
  assert.equal(result.get(bv).views, 0);
  for (const bad of [
    { author: { ...item.owner, mid: 12 } },
    { aid: 3 },
    { bvid: "BV1234567891" },
    { isAd: true },
  ]) {
    const other = rows(bad).get(bv);
    assert.equal(other?.level, undefined);
    assert.equal(other?.subcategory, undefined);
  }
});
test("页面和详情中的一级 ID 不覆盖相符子分区名，也不能跨区拼接", () => {
  for (const [name, child] of [
    ["射击游戏", "射击游戏"],
    ["应试教育", undefined],
  ]) {
    const card = parseRows([{ ...row, tid_v2: 1008, name }]).get(bv);
    assert.equal(card.category, "游戏");
    assert.equal(card.subcategory, child);
  }
});

test("首屏出现重复 ID 后丢弃以前保留的资料；两批合计最多 200 条", () => {
  const local = createLocal();
  const first = { ...row, head: true };
  const input = new Map([[1, { video: bv }]]);
  assert.equal(local.project(input, [first]).get(1).level, 0);
  assert.equal(
    local.project(input, [first, { ...first, uid: 88 }]).get(1).level,
    undefined,
  );
  assert.equal(local.project(input, []).get(1).level, undefined);
  const rows = feedRows("/", {
    __pinia: {
      feed: {
        data: {
          recommend: { item: Array(150).fill(item) },
          head: { recommend: Array(100).fill({ ...item, author: item.owner }) },
        },
      },
    },
  });
  assert.equal(rows.length, 200);
  assert.equal(rows.filter((r) => r.head).length, 50);
});
