import type { Card } from "./filter.ts";
import { mid } from "./metadata.ts";
import { resolveZone } from "./zones.ts";
import { pageLevels } from "./lookup.ts";

// Listen only for the synchronous reply. A page can spoof events: treat every
// field like untrusted markup, never as settings, a URL or an action.
export function readFeed(): unknown {
  let text = "";
  function receive(event: Event) {
    const value = (event as CustomEvent).detail;
    if (typeof value === "string" && value.length <= 65536) text = value;
  }
  window.addEventListener("brw-feed", receive);
  try {
    window.dispatchEvent(new Event("brw-read-feed"));
    return text ? JSON.parse(text) : [];
  } catch {
    return [];
  } finally {
    window.removeEventListener("brw-feed", receive);
  }
}
const validCount = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
export function parseRows(rows: unknown) {
  const byId = new Map<string, Card | undefined>();
  if (!Array.isArray(rows) || rows.length > 200) return byId;

  const first = new Map<string, Card | undefined>();
  const initial: { ids: string[]; card: Card }[] = [];
  for (const r of rows) {
    const uid = mid(r?.uid);
    if (!uid) continue;
    const aid = mid(r.aid);
    const bv =
      typeof r.bvid === "string" && /^BV[0-9a-zA-Z]{10}$/.test(r.bvid)
        ? r.bvid
        : undefined;
    if ((r.aid != null && !aid) || (r.bvid != null && !bv)) continue;
    const name =
      typeof r.name === "string" && r.name.length <= 40 ? r.name.trim() : "";
    const c: Card = {
      uid,
      ...resolveZone(r.tid_v2, name),
    };
    if (validCount(r.views)) c.views = r.views;
    if (validCount(r.level) && r.level <= 6) c.level = r.level;
    if (validCount(r.seconds) && r.seconds > 0) c.seconds = r.seconds;
    const ids = [bv, aid && `av${aid}`].filter((id): id is string => !!id);
    const target = r.head === true ? first : byId;
    if (target === first) initial.push({ ids, card: c });
    for (const id of ids) target.set(id, target.has(id) ? undefined : c);
  }
  // A later batch takes priority. Reject ambiguous first-screen rows and
  // never join records if either video alias points to a different record.
  for (const { ids, card } of initial) {
    if (!ids.length) continue;
    if (ids.some((id) => first.get(id) !== card)) {
      // Invalidate a retained first-screen record if it became ambiguous.
      for (const id of ids) if (!byId.has(id)) byId.set(id, undefined);
      continue;
    }
    if (ids.every((id) => !byId.has(id))) {
      for (const id of ids) byId.set(id, card);
      continue;
    }
    const current = byId.get(ids[0]);
    if (
      !current ||
      current.uid !== card.uid ||
      ids.some((id) => byId.get(id) !== current)
    )
      continue;
    current.level ??= card.level;
    current.category ??= card.category;
    if (current.category === card.category)
      current.subcategory ??= card.subcategory;
  }
  return byId;
}
const ordinary = (c: Card) => !c.live && !c.ad && !c.kind;
// Never copy titles, recommendation reasons or channels between placements.
function fill(c: Card, source: Card): Card {
  if (c.uid && source.uid && source.uid !== c.uid) return c;
  const out = { ...c };
  out.uid ??= source.uid;
  out.seconds ??= source.seconds;
  out.category ??= source.category;
  if (out.category === source.category) out.subcategory ??= source.subcategory;
  if (
    source.views != null &&
    (c.views == null || (c.rounded && !source.rounded))
  ) {
    out.views = source.views;
    out.rounded = source.rounded;
    out.viewStep = source.viewStep;
  }
  if (out.uid && out.uid === source.uid) out.level ??= source.level;
  return (
    [
      "uid",
      "seconds",
      "category",
      "subcategory",
      "level",
      "views",
      "rounded",
    ] as const
  ).some((k) => out[k] !== c[k])
    ? out
    : c;
}
export function createLocal() {
  // Preserve earlier batches while their videos remain mounted. DOM badges
  // themselves are never cached: a virtual slot can be reused at any time.
  const retained = new Map<string, Card>();
  function project<T>(raw: Map<T, Card>, rows: unknown) {
    const current = parseRows(rows);
    const groups = new Map<string, Card[]>();
    for (const c of raw.values()) {
      if (!c.video || !ordinary(c)) continue;
      const group = groups.get(c.video) ?? [];
      group.push(c);
      groups.set(c.video, group);
    }
    for (const id of retained.keys()) if (!groups.has(id)) retained.delete(id);
    const result = new Map(raw);
    for (const [id, group] of groups) {
      if (current.has(id) && !current.get(id)) retained.delete(id);
      const info = current.get(id) ?? retained.get(id);
      if (!info && group.length === 1) continue;
      const uids = new Set(group.map((c) => c.uid).filter(Boolean));
      if (info?.uid) uids.add(info.uid);
      if (uids.size > 1) {
        retained.delete(id);
        current.delete(id);
        continue;
      }
      if (info) retained.set(id, info);
      if (group.length === 1) continue;
      const shared: Card = {};
      for (const field of [
        "uid",
        "category",
        "subcategory",
        "seconds",
        "views",
      ] as const) {
        let known = group.filter((c) => c[field] != null);
        if (field === "views") {
          const exact = known.filter((c) => !c.rounded);
          if (exact.length) known = exact;
        }
        if (!known.length || known.some((c) => c[field] !== known[0][field]))
          continue;
        if (
          field === "subcategory" &&
          (!shared.category || known[0].category !== shared.category)
        )
          continue;
        Object.assign(shared, { [field]: known[0][field] });
        if (field === "views" && known[0].rounded) {
          shared.rounded = true;
          shared.viewStep = Math.min(...known.map((c) => c.viewStep ?? 1));
        }
      }
      current.set(id, info ? fill(shared, info) : shared);
    }
    for (const [el, c] of raw) {
      if (!c.video || !ordinary(c)) continue;
      const source = current.get(c.video) ?? retained.get(c.video);
      if (source) result.set(el, fill(c, source));
    }
    const levels = pageLevels(result.values());
    for (const [el, c] of result) {
      const level = c.uid && ordinary(c) ? levels.get(c.uid) : undefined;
      if (c.level == null && level != null) result.set(el, { ...c, level });
    }
    return result;
  }
  return { project, reset: () => retained.clear() };
}
