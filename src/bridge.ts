import { feedRows } from "./feed.ts";
// No extension APIs, network hooks, polling or access to extension preferences.
window.addEventListener("brw-read-feed", () => {
  try {
    const rows = feedRows(
      location.pathname,
      window as Parameters<typeof feedRows>[1],
    );
    if (rows.length)
      window.dispatchEvent(
        new CustomEvent("brw-feed", { detail: JSON.stringify(rows) }),
      );
  } catch {
    /* Unexpected page shape: the isolated script still has the DOM. */
  }
});
