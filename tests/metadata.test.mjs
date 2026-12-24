import test from "node:test";
import assert from "node:assert/strict";
import { videoId, parseInfo, cardKind, fetchInfo } from "../src/metadata.ts";
import { compile, defaults } from "../src/filter.ts";
import { zoneGroups, zoneFor } from "../src/zones.ts";
import { createLookup } from "../src/lookup.ts";
const id = "BV14YU5zoE6T";
const detail = {
  View: {
    bvid: id,
    aid: 123,
    owner: { mid: 456 },
    tid_v2: 2071,
    tname: "不能作为频道",
    dimension: { width: 720, height: 1280, rotate: 0 },
  },
  Card: { card: { mid: "456", level_info: { current_level: 0 } } },
  Tags: [{ tag_name: "不是频道" }],
};
test("只从站内视频链接提取 ID，过滤路径、域名和查询参数", async () => {
  const host = "https://www.bilibili.com";
  assert.equal(videoId(`${host}/video/${id}/?p=2#xyz`), id);
  assert.equal(videoId(`${host}/video/av123`), "av123");
  for (const path of [
    "https://example.org/video/av123",
    `${host}/video/av0`,
    `${host}/video/av12/abc`,
    `${host}/video/BV123`,
    `${host}/?video=/video/av123`,
    undefined,
  ])
    assert.equal(videoId(path), undefined);
  assert.equal(
    await fetchInfo("av1&test", new AbortController().signal),
    undefined,
  );
  assert.equal(cardKind(host + "/read/cv139?x=1"), "article");
  assert.equal(cardKind(host + "/bangumi/play/ep123/"), "bangumi");
  assert.equal(cardKind(host + "/video/av123?url=/read/cv1"), undefined);
});
test("分区表、父子规则、UP 主等级 0，不把标签或 tname 当频道", () => {
  assert.equal(zoneGroups.length, 31);
  assert.equal(zoneGroups.flatMap((x) => x.children).length, 205);
  assert.deepEqual(zoneFor(1010), { category: "知识" });
  assert.equal(zoneFor(2084).subcategory, "应试教育");
  const c = parseInfo(id, detail);
  assert.deepEqual(c, {
    category: "游戏",
    subcategory: "射击游戏",
    uid: "456",
    level: 0,
    vertical: true,
  });
  assert.deepEqual(c, parseInfo("av123", detail));
  for (const name of ["游戏", "射击", "射击游戏"])
    assert.equal(compile({ ...defaults, zones: name })(c), "分区");
  assert.equal(compile({ ...defaults, channels: "游戏\n频道" })(c), "");
  assert.equal(compile({ ...defaults, minLevel: 1 })(c), "UP 主等级");
  assert.equal(compile({ ...defaults, vertical: true })(c), "竖屏");
  for (const kind of ["article", "bangumi"]) {
    assert.ok(compile({ ...defaults, [kind]: true })({ kind }));
    assert.equal(
      compile({ ...defaults, minViews: 1000 })({ kind, views: 0 }),
      "",
    );
  }
});
test("错误视频或错误用户不能借用等级，未知分区和方向不猜测", () => {
  assert.equal(parseInfo("av124", detail), undefined);
  assert.equal(parseInfo("up:789", detail.Card), undefined);
  assert.equal(parseInfo("up:456", detail.Card).level, 0);
  const alt = structuredClone(detail);
  alt.View.owner.mid = 789;
  alt.View.dimension.rotate = 1;
  assert.equal(parseInfo(id, alt).level, undefined);
  assert.equal(parseInfo(id, alt).vertical, false);
  alt.View.tid_v2 = 9999;
  alt.View.dimension.rotate = undefined;
  assert.equal(parseInfo(id, alt).category, undefined);
  assert.equal(parseInfo(id, alt).vertical, undefined);
  assert.equal(parseInfo(id, alt).uid, "789");
  alt.View.tname_v2 = "射击游戏";
  assert.equal(parseInfo(id, alt).category, "游戏");
  assert.equal(parseInfo(id, alt).subcategory, "射击游戏");
  alt.View.tname_v2 = "新分区";
  assert.equal(parseInfo(id, alt).category, "新分区");
});
test("同一页面限次，轮询不重置上限，拒绝后停止", async (t) => {
  globalThis.document = { hidden: false };
  globalThis.innerHeight = 800;
  globalThis.innerWidth = 1280;
  globalThis.window = globalThis;
  t.after(() => {
    delete globalThis.document;
    delete globalThis.innerHeight;
    delete globalThis.innerWidth;
    delete globalThis.window;
  });
  let time = 0,
    calls = 0;
  t.mock.method(performance, "now", () => time);
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls++;
    assert.equal(init.credentials, "omit");
    assert.equal(init.referrerPolicy, "no-referrer");
    if (calls === 49) return new Response(null, { status: 429 });
    return Response.json({
      code: 0,
      data: {
        View: {
          aid: Number(new URL(url).searchParams.get("aid")),
          tid_v2: 2084,
        },
      },
    });
  });
  const s = { ...defaults, lookup: true, zones: "游戏" };
  const el = {
    classList: { contains: () => false },
    closest: () => null,
    checkVisibility: () => true,
    getBoundingClientRect: () => ({
      left: 0,
      right: 200,
      width: 200,
      height: 180,
      top: 12,
      bottom: 192,
    }),
  };
  const lookup = createLookup(() => {});
  const run = async (i) => {
    const result = lookup.update(new Map([[el, { video: `av${i}` }]]), s);
    await new Promise((r) => setImmediate(r));
    return result;
  };
  for (let i = 1; i <= 48; i++) {
    await run(i);
    time += 800;
  }
  assert.equal(calls, 48);
  assert.match(await run(49), /上限/);
  assert.match(await run(49), /上限/);
  assert.equal(calls, 48);
  lookup.more();
  await run(49);
  time += 4000;
  assert.match(await run(50), /停止/);
  assert.equal(calls, 49);
  lookup.reset();
});

test("详情中的一级分区 ID 与同父级子分区名互补", () => {
  const read = (name) =>
    parseInfo(id, { View: { bvid: id, tid_v2: 1008, tname_v2: name } });
  assert.equal(read("射击游戏").subcategory, "射击游戏");
  assert.equal(read("应试教育").subcategory, undefined);
  assert.equal(read("应试教育").category, "游戏");
});
