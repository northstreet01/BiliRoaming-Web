import test from "node:test";
import assert from "node:assert/strict";
import { createRefill } from "../src/refill.ts";

test("屏内补查超过 4.2 秒才淘汰时不重置补位次数或截止时间", (t) => {
  let now = 100,
    loads = 0,
    full = false;
  t.mock.method(performance, "now", () => now);
  globalThis.window = globalThis;
  globalThis.innerHeight = 800;
  globalThis.document = {
    hidden: false,
    dispatchEvent() {
      loads++;
    },
  };
  const refill = createRefill(() => {});
  t.after(() => {
    refill.reset();
    delete globalThis.innerHeight;
    delete globalThis.window;
    delete globalThis.document;
  });
  const grid = {
    closest: () => null,
    querySelector: () => ({
      textContent: "loader",
      style: { removeProperty() {} },
    }),
    getBoundingClientRect: () => ({ width: 400, top: 0 }),
  };
  const el = {
    parentElement: grid,
    classList: { contains: () => !full },
    getBoundingClientRect: () => ({ height: 1000, width: 400, bottom: 1000 }),
  };
  const run = () =>
    refill.update(
      new Map([[el, { video: `av${loads + 1}` }]]),
      true,
      "B 站原生",
      "home",
      full,
    );
  for (const delay of [4500, 16500]) {
    refill.reset();
    loads = 0;
    run();
    now += 560;
    run();
    assert.equal(loads, 1);
    full = true;
    run();
    now += delay;
    run();
    full = false;
    if (delay > 16000) assert.equal(run(), "limit");
    else {
      run();
      assert.equal(loads, 2);
      for (let i = 0; i < 5; i++) {
        now += 1101;
        run();
      }
      assert.equal(loads, 6);
      assert.equal(run(), "limit");
    }
  }
});
