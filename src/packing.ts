// Cat recycles whole source rows. It caches the tallest positive slot size
// per row, but display:none packs survivors into fewer CSS grid rows. Split
// the packed height between contributing source rows without resizing the
// cards themselves. Nothing here depends on a video's ID or text.
type Cursor = { column: number; excess: number };
type Layout = {
  columns: number;
  gap: number;
  starts: Map<number, Cursor>;
  tail: number;
};
type Box = { kind: string; height?: number; reserve?: number; column?: number };
let layouts = new WeakMap<HTMLElement, Layout>();
let styled = new Map<HTMLElement, Box>();

export function cardBox(el: HTMLElement) {
  return el.classList.contains("brw-packed")
    ? (el.firstElementChild ?? el)
    : el;
}

function apply(next: Map<HTMLElement, Box>) {
  // Leave unchanged slots alone during scroll and status polling. Release
  // detached nodes and remove our overrides when the tab or rules change.
  for (const [el, box] of styled) {
    if (next.has(el)) continue;
    el.classList.remove(box.kind);
    for (const name of ["height", "reserve", "column"])
      el.style.removeProperty(`--brw-${name}`);
  }
  for (const [el, box] of next) {
    const old = styled.get(el);
    if (old && old.kind !== box.kind) el.classList.remove(old.kind);
    if (!el.classList.contains(box.kind)) el.classList.add(box.kind);
    for (const name of ["height", "reserve", "column"] as const) {
      const value = box[name];
      const key = `--brw-${name}`;
      if (value == null) {
        if (old?.[name] != null) el.style.removeProperty(key);
      } else {
        const text = name === "column" ? String(value) : `${value}px`;
        if (el.style.getPropertyValue(key) !== text)
          el.style.setProperty(key, text);
      }
    }
  }
  styled = next;
}
export function clearPacking() {
  apply(new Map());
  layouts = new WeakMap();
}
export function packCat(grids: Set<HTMLElement>) {
  const next = new Map<HTMLElement, Box>();
  for (const grid of grids)
    if (grid.matches(".video-card-grid-container")) measure(grid, next);
  apply(next);
}
function measure(grid: HTMLElement, next: Map<HTMLElement, Box>) {
  const slots = [
    ...grid.querySelectorAll<HTMLElement>(
      ":scope > .video-card-slot[data-index]",
    ),
  ];
  if (
    !slots.length ||
    (!layouts.has(grid) &&
      !slots.some((el) => el.classList.contains("brw-filtered")))
  )
    return;
  const css = getComputedStyle(grid);
  const columns = css.gridTemplateColumns.split(" ").length;
  const gap = parseFloat(css.rowGap) || 0;
  if (
    css.display !== "grid" ||
    css.gridTemplateColumns === "none" ||
    columns > 20
  )
    return;
  const rows = new Map<number, HTMLElement[]>();
  const sizes = new Map<HTMLElement, number>();
  for (const el of slots) {
    const i = Number(el.dataset.index);
    if (!Number.isSafeInteger(i) || i < 0) return;
    const row = Math.floor(i / columns);
    if (!rows.has(row)) rows.set(row, []);
    rows.get(row)!.push(el);
    const child = el.firstElementChild;
    if (child && !el.classList.contains("brw-filtered")) {
      const style = getComputedStyle(child);
      sizes.set(
        el,
        child.getBoundingClientRect().height +
          (parseFloat(style.marginBottom) || 0) +
          (parseFloat(style.marginTop) || 0),
      );
    }
  }
  let state = layouts.get(grid);
  if (state?.columns !== columns || state.gap !== gap) {
    state = { columns, gap, starts: new Map(), tail: 0 };
    layouts.set(grid, state);
  }
  const { starts } = state;
  let column = 0,
    excess = 0,
    previous = -2,
    leadingExcess = 0,
    pitch = 0;
  let leading: HTMLElement | null = null;
  // A recycled range can begin or end partway through a packed row. Keep
  // the original column, and don't count that part of the row twice.
  function trim(el: HTMLElement | null, amount: number) {
    if (!el?.matches(".video-card-spacer") || !amount) return;
    const rest = parseFloat(el.style.height) - amount;
    if (!Number.isFinite(rest)) return;
    next.set(
      el,
      rest <= 0
        ? { kind: "brw-empty-spacer" }
        : { kind: "brw-spacer", height: rest },
    );
  }
  for (const [row, items] of rows) {
    if (row !== previous + 1) {
      ({ column, excess } = starts.get(row) ?? { column: 0, excess: 0 });
      leading = items[0].previousElementSibling as HTMLElement | null;
      leadingExcess = excess;
      pitch = 0;
    }
    previous = row;
    const visible = items.filter(
      (el) => !el.classList.contains("brw-filtered"),
    );
    const height = Math.max(0, ...visible.map((el) => sizes.get(el) ?? 0));
    if (height) pitch = height + gap;
    const startColumn = leading && height && column ? column + 1 : undefined;
    if (leading && height) {
      trim(leading, (column * pitch) / columns + leadingExcess);
      leading = null;
    }
    // Cat ignores zero measurements and always includes its row gap. Carry
    // this minimum forward so runs of fully hidden rows don't add blank space.
    const share = (pitch * visible.length) / columns - excess;
    const measured = Math.max(1, share - gap);
    excess = Math.max(0, measured + gap - share);
    column = (column + visible.length) % columns;
    starts.set(row + 1, { column, excess });
    if (starts.size > 4096) starts.delete(starts.keys().next().value!);
    for (const el of items) {
      if (el.classList.contains("brw-filtered"))
        next.set(el, { kind: "brw-collapsed" });
      else if (height)
        next.set(el, {
          kind: "brw-packed",
          height: measured,
          reserve: height - measured,
          column: el === visible[0] ? startColumn : undefined,
        });
    }
    const after = items.at(-1)!.nextElementSibling as HTMLElement | null;
    // A partial last row takes a whole visual row, even after recycling.
    const remainder = column ? ((columns - column) * pitch) / columns : 0;
    if (after?.matches(".video-card-spacer"))
      trim(after, remainder + state.tail - excess);
    else if (!after || after.matches(".load-more-sentinel"))
      state.tail = excess - remainder;
  }
}
