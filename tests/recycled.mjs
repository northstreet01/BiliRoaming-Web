import assert from "node:assert/strict";
// A rolling, indexed grid: only visible source rows and overscan are mounted.
// Like Cat, cache the tallest positive slot measurement in each source row.
export async function recycledFeed(page, grouped) {
  await page.evaluate((grouped) => {
    const host = document.body.appendChild(document.createElement("div"));
    host.id = "bewly";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>
      .video-card-grid-container {display:grid;grid-template-columns:repeat(4,1fr);gap:20px;overflow-anchor:none;position:relative}
      .video-card-slot {display:flow-root;min-width:0}
      .video-card-container {height:220px}
      .video-card-spacer,.load-more-sentinel {grid-column:1/-1}
      .home-tabs-inside {height:20px}.load-more-sentinel{height:1px}
    </style><div id="bewly-wrapper"><main><div class="home-tabs-inside"><span class="tab-activated">For you</span></div>
    <div class="video-card-grid-container grid-adaptive"><div class="load-more-sentinel"></div></div></main></div>`;
    const grid = root.querySelector(".video-card-grid-container");
    const tail = grid.lastElementChild;
    const heights = [];
    const slots = new Map();
    const observer = new ResizeObserver((entries) => {
      let changed = false;
      for (const {
        target,
        contentRect: { height },
      } of entries) {
        const i = Number(target.dataset.index);
        if (height > 0 && heights[i] !== height) {
          heights[i] = height;
          changed = true;
        }
      }
      if (changed) schedule();
    });
    function mount(i) {
      const el = document.createElement("div");
      el.dataset.index = i;
      el.className = "video-card-slot";
      el.innerHTML = `<div class="video-card-container"><div class="video-card" data-play-count="${(grouped ? i % 16 < 4 : i % 4 === 0) ? 150 : 5}"><h3 style="margin:0"><a href="/video/av${i + 1}">Video ${i + 1}</a></h3></div></div>`;
      slots.set(i, el);
      observer.observe(el);
      return el;
    }
    let frame;
    function schedule() {
      frame ||= requestAnimationFrame(render);
    }
    function render() {
      frame = 0;
      const offset = -grid.getBoundingClientRect().top;
      const starts = [0];
      for (let i = 0; i < heights.length; i += 4)
        starts.push(starts.at(-1) + Math.max(...heights.slice(i, i + 4)) + 20);
      let start = 0,
        end = 0;
      while (starts[start + 1] <= offset - 540) start++;
      while (starts[end] < offset + 1620 && end < starts.length - 1) end++;
      for (const [i, el] of slots)
        if (i < start * 4 || i >= end * 4) {
          observer.unobserve(el);
          el.remove();
          slots.delete(i);
        }
      for (const s of grid.querySelectorAll(".video-card-spacer")) s.remove();
      function spacer(size, before) {
        if (!size) return;
        const el = document.createElement("div");
        el.className = "video-card-spacer";
        el.style.height = `${size - 20}px`;
        grid.insertBefore(el, before);
      }
      let before = tail;
      for (let i = end * 4 - 1; i >= start * 4; i--) {
        if (!slots.has(i)) grid.insertBefore(mount(i), before);
        before = slots.get(i);
      }
      spacer(starts[start], before);
      spacer(starts.at(-1) - starts[end], tail);
    }
    window.addEventListener("scroll", schedule);
    function appendBatch() {
      heights.push(...Array(64).fill(220));
      render();
    }
    window.appendPartial = () => {
      heights.push(220, 220, 220, 220);
      render();
    };
    appendBatch();
    new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && heights.length < 192) appendBatch();
    }).observe(tail);
  }, grouped);
  await page.locator(".brw-more").first().waitFor({ state: "attached" });
  const sample = async (top) => {
    await page.evaluate((y) => window.scrollTo(0, y), top);
    await page.waitForTimeout(450);
    return page.evaluate(() => {
      const root = document.querySelector("#bewly").shadowRoot;
      const ids = Array.from(root.querySelectorAll(".video-card-container"))
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.height && r.top < innerHeight && r.bottom > 0;
        })
        .map((el) => Number(el.parentElement.dataset.index));
      return {
        ids,
        top: scrollY,
        height: document.documentElement.scrollHeight,
      };
    });
  };
  // End -> append -> End -> append -> End. The loader belongs to the page.
  const expected = Array.from({ length: 192 }, (_, i) => i).filter((i) =>
    grouped ? i % 16 < 4 : i % 4 === 0,
  );
  for (let n = 1; n <= 3; n++) {
    // Scroll into the batch: the page only measures rows within overscan.
    if (n > 1) await sample(960 * (n - 1));
    await page.waitForFunction(
      (n) =>
        Math.abs(document.documentElement.scrollHeight - (21 + 960 * n)) < 5,
      n,
      { timeout: 3000 },
    );
    const bottom = await sample(1e6);
    assert.ok(bottom.ids.length >= 8, "no videos at end of batch " + n);
    assert.ok(bottom.ids.includes(expected[n * 16 - 1]));
  }
  for (const y of [2100, 1380, 660, 0, 660, 1380, 2100]) {
    const s = await sample(y);
    assert.equal(s.top, y);
    const first = Math.max(0, Math.floor((y - 21) / 240)) * 4;
    assert.deepEqual(s.ids, expected.slice(first, first + (y === 0 ? 12 : 16)));
    assert.ok(
      Math.abs(s.height - 2901) < 5,
      "recycling changed packed feed height",
    );
  }
  if (!grouped) {
    await page.evaluate(() => window.appendPartial());
    const last = await sample(1e6);
    assert.equal(last.ids.at(-1), 192);
    assert.ok(Math.abs(last.height - 3141) < 5);
    assert.equal((await sample(0)).height, last.height);
  }
  console.log(
    "PASS recycled feed: 192 inputs, 48 survivors, stable order and height",
    grouped ? "hidden rows" : "mixed rows",
  );
}
