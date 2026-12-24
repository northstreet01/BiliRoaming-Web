import { defaults, groups, lines, validate, type Settings } from "./filter.ts";

// Backups must never opt a browser into more pages or network traffic.
const keys = [
  "titles",
  "reasons",
  "block",
  "authors",
  "zones",
  "channels",
  "titlesRegex",
  "authorsRegex",
  "reasonsRegex",
  "minViews",
  "minSeconds",
  "maxSeconds",
  "minLevel",
  "ads",
  "live",
  "vertical",
  "bangumi",
  "article",
  "banner",
  "gameEntry",
  "activity",
] as const satisfies readonly (keyof Settings)[];
const format = "BiliRoaming-Web/rules/1";
export function exportRules(settings: Settings) {
  const rules = Object.fromEntries(keys.map((k) => [k, settings[k]]));
  return JSON.stringify({ format, rules }, null, 2);
}
export function importRules(text: string) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    throw Error("文件不是有效的 JSON");
  }
  const r = payload?.rules;
  if (
    payload?.format !== format ||
    Object.keys(payload).length !== 2 ||
    !r ||
    typeof r !== "object" ||
    Array.isArray(r) ||
    Object.keys(r).length !== keys.length ||
    !keys.every(
      (k) => Object.hasOwn(r, k) && typeof r[k] === typeof defaults[k],
    )
  )
    throw Error("请使用本扩展导出的完整规则备份");
  const error = validate({ ...defaults, ...r });
  if (error) throw Error(error);
  return r as Pick<Settings, (typeof keys)[number]>;
}
export function ruleCount(s: Pick<Settings, (typeof groups)[number]["key"]>) {
  return groups.reduce((n, g) => n + lines(s[g.key]).length, 0);
}
