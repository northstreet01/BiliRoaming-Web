// Page-world adapter. Do not serialize whole page objects or touch user state.
type Item = {
  goto?: string;
  is_stock?: boolean | number;
  isAd?: boolean;
  bvid?: string;
  id?: number;
  aid?: number;
  owner?: { mid?: number; level_info?: { current_level?: number } };
  author?: Item["owner"];
  stat?: { view?: number };
  stats?: Item["stat"];
  duration?: number;
  tid_v2?: number;
  tname_v2?: string;
  args?: { rname?: string };
};
type Page = {
  __pinia?: {
    feed?: {
      data?: { recommend?: { item?: Item[] }; head?: { recommend?: Item[] } };
    };
  };
  __INITIAL_STATE__?: { aid?: number; bvid?: string; related?: Item[] };
};
function scalar(v: unknown) {
  if (typeof v === "number" && Number.isSafeInteger(v)) return v;
  if (typeof v === "string" && v.length <= 40) return v;
}
export function feedRows(path: string, page: Page) {
  const home = path === "/" || path === "/index.html";
  const video = path.match(
    /^\/video\/(BV[0-9a-zA-Z]{10}|av[1-9]\d{0,15})\/?$/,
  )?.[1];
  const data = home ? page.__pinia?.feed?.data : undefined;
  const state = video ? page.__INITIAL_STATE__ : undefined;
  if (
    video &&
    (video.startsWith("BV")
      ? state?.bvid !== video
      : `av${scalar(state?.aid)}` !== video)
  )
    return [];
  const items = data?.recommend?.item;
  const head = home && !(Array.isArray(items) && items.length);
  const list = home ? (head ? data?.head?.recommend : items) : state?.related;
  if (!Array.isArray(list)) return [];
  const rows = [];
  for (let i = 0; i < Math.min(200, list.length); i++) {
    const v = list[i];
    if (
      !v ||
      (home ? v.goto !== "av" : v.goto != null && v.goto !== "av") ||
      v.isAd ||
      v.is_stock
    )
      continue;
    const owner = head ? v.author : v.owner;
    rows.push({
      bvid: scalar(v.bvid),
      aid: scalar(home && !head ? (v.id ?? v.aid) : v.aid),
      uid: scalar(owner?.mid),
      level: scalar(owner?.level_info?.current_level),
      views: scalar((head ? v.stats : v.stat)?.view),
      seconds: scalar(v.duration),
      tid_v2: scalar(v.tid_v2),
      name: scalar(v.tname_v2 ?? v.args?.rname),
    });
  }
  return rows;
}
