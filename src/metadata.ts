import { resolveZone } from "./zones.ts";
import type { Card } from "./filter.ts";

export function videoId(href?: string) {
  if (!href || !URL.canParse(href)) return;
  const url = new URL(href);
  if (url.origin !== "https://www.bilibili.com" || url.username || url.password)
    return;
  return url.pathname.match(
    /^\/video\/(BV[0-9a-zA-Z]{10}|av[1-9]\d{0,15})\/?$/,
  )?.[1];
}

export function cardKind(href?: string): Card["kind"] {
  if (!href || !URL.canParse(href)) return;
  const url = new URL(href);
  if (url.origin !== "https://www.bilibili.com") return;
  if (/^\/read\/cv[1-9]\d*\/?$/.test(url.pathname)) return "article";
  if (/^\/bangumi\/play\/(ep|ss)[1-9]\d*\/?$/.test(url.pathname))
    return "bangumi";
}
export type Info = Pick<
  Card,
  | "category"
  | "subcategory"
  | "level"
  | "uid"
  | "vertical"
  | "seconds"
  | "views"
>;
// The detail response also contains tags and related videos. Neither describes
// the recommendation's Android args.tname or args.rcmd_reason.
type Profile = { mid?: unknown; level_info?: { current_level?: unknown } };
type Payload = {
  card?: Profile;
  Card?: { card?: Profile };
  View?: {
    bvid?: unknown;
    aid?: unknown;
    tid_v2?: unknown;
    duration?: unknown;
    stat?: { view?: unknown };
    tname_v2?: unknown;
    owner?: { mid?: unknown };
    dimension?: { width?: unknown; height?: unknown; rotate?: unknown };
  };
};
export function mid(id: unknown) {
  if (typeof id === "number" && !Number.isSafeInteger(id)) return;
  if (
    (typeof id === "string" || typeof id === "number") &&
    /^[1-9]\d{0,15}$/.test(String(id))
  )
    return String(id);
}
function level(profile: Profile | undefined, uid?: string) {
  const value = profile?.level_info?.current_level;
  if (
    uid &&
    mid(profile?.mid) === uid &&
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 6
  )
    return value;
}
export function parseInfo(key: string, data?: Payload): Info | undefined {
  if (key.startsWith("up:")) {
    const uid = mid(key.slice(3));
    const n = level(data?.card, uid);
    if (n != null) return { uid, level: n };
    // Valid profile without a public level is not a network failure.
    return uid && mid(data?.card?.mid) === uid ? {} : undefined;
  }
  const v = data?.View;
  if (!v || (key.startsWith("BV") ? v.bvid !== key : `av${mid(v.aid)}` !== key))
    return;
  const uid = mid(v.owner?.mid);
  const name = typeof v.tname_v2 === "string" ? v.tname_v2.trim() : "";
  const zone = resolveZone(v.tid_v2, name);
  const n = level(data?.Card?.card, uid);
  const { width: w, height: h, rotate } = v.dimension ?? {};
  let vertical: boolean | undefined;
  if (
    typeof w === "number" &&
    typeof h === "number" &&
    Number.isSafeInteger(w) &&
    Number.isSafeInteger(h) &&
    w > 0 &&
    h > 0 &&
    (rotate === 0 || rotate === 1)
  )
    vertical = rotate === 1 ? w > h : h > w;
  const seconds =
    typeof v.duration === "number" &&
    Number.isSafeInteger(v.duration) &&
    v.duration > 0
      ? v.duration
      : undefined;
  const count = v.stat?.view;
  const views =
    typeof count === "number" && Number.isSafeInteger(count) && count >= 0
      ? count
      : undefined;
  if (
    zone ||
    n != null ||
    vertical != null ||
    seconds != null ||
    uid ||
    views != null
  )
    return {
      ...zone,
      uid,
      level: n,
      vertical,
      ...(views != null ? { views } : {}),
      ...(seconds != null ? { seconds } : {}),
    };
  // The video identity was valid, even though every requested field was absent.
  return {};
}
export class Refused extends Error {}
export async function fetchInfo(key: string, signal: AbortSignal) {
  let path: string;
  if (/^BV[0-9a-zA-Z]{10}$/.test(key)) path = `view/detail?bvid=${key}`;
  else if (/^av[1-9]\d{0,15}$/.test(key))
    path = `view/detail?aid=${key.slice(2)}`;
  else if (/^up:[1-9]\d{0,15}$/.test(key)) path = `card?mid=${key.slice(3)}`;
  else return;
  const r = await fetch(`https://api.bilibili.com/x/web-interface/${path}`, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    cache: "no-store",
    signal,
  });
  if ([401, 403, 412, 429].includes(r.status)) throw new Refused();
  if (!r.ok) return;
  if (!r.headers.get("content-type")?.includes("json")) throw new Refused();
  const json = await r.json();
  if ([-101, -111, -352, -403, -412, -509, -799].includes(json?.code))
    throw new Refused();
  if (json?.code === 0) return parseInfo(key, json.data);
}
