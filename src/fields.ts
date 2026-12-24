import { resolveZone } from "./zones.ts";

// Only explicit v2 identifiers; never treat a legacy tid, channel or tag as a zone.
export function cardZone(card: HTMLElement, slot = card, badge?: string) {
  const tid = card.dataset.tidV2 ?? slot.dataset.tidV2;
  return resolveZone(
    tid && /^\d{4}$/.test(tid) ? Number(tid) : undefined,
    card.dataset.rname,
    card.dataset.categoryName,
    badge,
    slot.dataset.rname,
    slot.dataset.categoryName,
  );
}

// Author names may themselves be "Lv0". Read marked badges inside the
// author area, not the name, a generic tooltip or a membership/fan badge.
export function authorLevel(
  card: HTMLElement,
  slot: HTMLElement,
  selector: string,
) {
  const values = new Set<number>();
  function add(text?: string | null) {
    const digit = text?.trim().match(/^(?:lv\.?\s*)?([0-6])$/i)?.[1];
    if (digit != null) values.add(Number(digit));
  }
  function attrs(el: HTMLElement) {
    add(el.dataset.upLevel);
    add(el.dataset.authorLevel);
  }
  attrs(card);
  if (slot !== card) attrs(slot);
  add(card.querySelector(".bili-video-card__info--level")?.textContent);
  const owner = card.querySelector<HTMLElement>(selector);
  if (owner) {
    attrs(owner);
    for (const badge of owner.querySelectorAll(
      '[class*="level"],i[title],svg[title]',
    )) {
      if (
        badge.closest(
          '[class*="vip" i],[class*="fan" i],[class*="medal" i],[class*="member" i]',
        )
      )
        continue;
      for (const token of badge.classList) {
        add(
          token.match(
            /^(?:(?:bili|icon|user|up|author)[-_])*level[-_]([0-6])$/i,
          )?.[1],
        );
      }
      if (
        badge.matches(
          "i,svg,.level,.user-level,.up-level,.bili-video-card__info--level",
        )
      ) {
        const title = badge.getAttribute("title");
        if (title && /^lv/i.test(title)) add(title);
      }
    }
  }
  return values.size === 1 ? values.values().next().value : undefined;
}
