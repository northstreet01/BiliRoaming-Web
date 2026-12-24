import type { Card, RuleHit } from "./filter.ts";

export type VideoHit = {
  id: string;
  title: string;
  author: string;
  reasons: string[];
  copies: number;
  hidden: number;
  restored: boolean;
};
export type Inspection = {
  session: string;
  videos?: VideoHit[];
  rules?: RuleHit[];
};

// The adapters only set video for confirmed Bilibili video URLs. Never use
// titles or slot positions as identities, even in a virtualized grid.
export function restorableId(c: Card) {
  return !c.kind && !c.ad && !c.live ? c.video : undefined;
}

export function createReview() {
  let session = crypto.randomUUID();
  const restored = new Set<string>();
  const matches = new Map<HTMLElement, { card: Card; reason: string }>();
  const hidden = new Set<HTMLElement>();
  function begin() {
    matches.clear();
    hidden.clear();
  }
  function reset() {
    begin();
    restored.clear();
    session = crypto.randomUUID();
  }
  function record(el: HTMLElement, card: Card, reason: string) {
    matches.set(el, { card, reason });
    const id = restorableId(card);
    return !!id && restored.has(id);
  }
  function finish() {
    if (!restored.size) return;
    const mounted = new Set(
      [...matches.values()].map(({ card }) => restorableId(card)),
    );
    for (const id of restored) if (!mounted.has(id)) restored.delete(id);
  }
  function videos() {
    const rows = new Map<string, VideoHit>();
    for (const [el, { card, reason }] of matches) {
      const id = restorableId(card);
      if (!id) continue;
      let row = rows.get(id);
      if (!row) {
        row = {
          id,
          title: card.title?.slice(0, 300) || id,
          author: card.author?.slice(0, 100) || "",
          reasons: [],
          copies: 0,
          hidden: 0,
          restored: restored.has(id),
        };
        rows.set(id, row);
      }
      if (!row.reasons.includes(reason)) row.reasons.push(reason);
      row.copies++;
      if (hidden.has(el)) row.hidden++;
    }
    return [...rows.values()];
  }
  function change(token: string, id: string | null, restore: boolean) {
    if (token !== session || typeof restore !== "boolean") return false;
    if (id === null && !restore) restored.clear();
    else if (
      !id ||
      ![...matches.values()].some(({ card }) => restorableId(card) === id)
    )
      return false;
    else if (restore) restored.add(id);
    else restored.delete(id);
    return true;
  }
  return {
    begin,
    reset,
    record,
    finish,
    videos,
    change,
    matches,
    hidden,
    get session() {
      return session;
    },
  };
}
