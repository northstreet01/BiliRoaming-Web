import { defaults, validate, type Settings } from "./filter.ts";
export const keys = Object.keys(defaults);
export async function load(): Promise<Settings> {
  const result = { ...defaults, ...(await chrome.storage.local.get(keys)) };
  const error = validate(result);
  if (error) throw Error(error);
  return result;
}
