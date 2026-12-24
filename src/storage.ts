import {
  defaults,
  validate,
  lines,
  type Settings,
  type Group,
  literal,
} from "./filter.ts";
export async function load(): Promise<Settings> {
  const result = {
    ...defaults,
    ...(await chrome.storage.local.get(Object.keys(defaults))),
  };
  const error = validate(result);
  if (error) throw Error(error);
  return result;
}
export async function save(delta: Partial<Settings>) {
  const next = { ...(await load()), ...delta };
  const error = validate(next);
  if (error) throw Error(error);
  await chrome.storage.local.set(delta);
}
// Re-read just before each edit, so an open settings page cannot overwrite a card addition.
export async function edit(
  g: Group,
  value: string,
  previous?: string,
  fromCard = false,
) {
  const current = await load();
  const items = lines(current[g.key]);
  const term = fromCard ? literal(current, g, value) : value.trim();
  if (/[\r\n]/.test(term)) throw Error("一次只能添加一条规则");
  if (term && items.includes(term) && term !== previous)
    throw Error("这条规则已存在");
  if (previous !== undefined) {
    const i = items.indexOf(previous);
    if (i === -1) throw Error("规则已经变更，请重新选择");
    items.splice(i, 1, ...(term ? [term] : []));
  } else if (term) items.push(term);
  else throw Error("请输入屏蔽内容");
  const delta = { [g.key]: items.join("\n") };
  const error = validate({ ...current, ...delta });
  if (error) throw Error(error);
  await chrome.storage.local.set(delta);
  return term;
}
