import { groups, type Card, type Group } from "./filter.ts";
import type { diagnose } from "./report.ts";
import { edit } from "./storage.ts";
type Diagnosis = ReturnType<typeof diagnose>;
export function tag<K extends keyof HTMLElementTagNameMap>(
  name: K,
  text = "",
  cls = "",
) {
  const el = document.createElement(name);
  el.textContent = text;
  el.className = cls;
  return el;
}
const menu = tag("div", "", "brw-menu");
const toast = tag("div", "", "brw-toast");
toast.role = "status";
let timer = 0,
  anchor: HTMLElement | undefined;
export function dismiss() {
  menu.remove();
  anchor = undefined;
}
export function cleanup() {
  dismiss();
  toast.remove();
  clearTimeout(timer);
}
function message(text: string, undo?: () => Promise<void>) {
  clearTimeout(timer);
  toast.replaceChildren(tag("span", text));
  if (undo) {
    const btn = tag("button", "撤销");
    btn.onclick = async (e) => {
      if (!e.isTrusted) return;
      btn.disabled = true;
      try {
        await undo();
        message("已撤销屏蔽");
      } catch {
        message("规则已变更或无法写入，请检查设置");
      }
    };
    toast.append(btn);
  }
  document.body.append(toast);
  timer = window.setTimeout(() => toast.remove(), undo ? 9000 : 3500);
}
async function add(g: Group, value: string) {
  dismiss();
  try {
    const term = await edit(g, value, undefined, true);
    message(`已添加${g.label}屏蔽`, async () => {
      await edit(g, "", term);
    });
  } catch (e) {
    message(e instanceof Error ? e.message : "未保存，请刷新重试");
  }
}
let displayed = "",
  expanded = false;
export function isOpen(button: HTMLElement) {
  return anchor === button;
}
export function updateMenu(
  button: HTMLElement,
  c: Card,
  hint: string,
  diagnosis?: Diagnosis,
) {
  if (anchor !== button) return;
  const signature = JSON.stringify([c, hint, diagnosis]);
  if (displayed === signature) return;
  displayed = signature;
  draw(button, c, hint, diagnosis);
}
function open(button: HTMLElement, c: Card) {
  if (anchor === button) {
    dismiss();
    return;
  }
  anchor = button;
  expanded = false;
  displayed = "";
  updateMenu(button, c, "");
}
function position(button: HTMLElement) {
  const r = button.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(innerWidth - menu.offsetWidth - 12, r.left))}px`;
  menu.style.top = `${Math.max(8, Math.min(innerHeight - menu.offsetHeight - 12, r.bottom + 6))}px`;
}
function draw(
  button: HTMLElement,
  c: Card,
  hint: string,
  diagnosis?: Diagnosis,
) {
  menu.replaceChildren(
    tag("strong", "漫游屏蔽"),
    tag(
      "small",
      "规则仅存本机" +
        (c.level != null ? ` · UP 主 Lv${c.level}` : "") +
        (hint ? ` · ${hint}` : ""),
    ),
  );
  function option(g: Group, value: string, label: string) {
    const opt = tag("button");
    opt.type = "button";
    opt.append(tag("span", label), tag("b", value));
    opt.title = value;
    opt.onclick = (e) => {
      e.stopPropagation();
      if (e.isTrusted) void add(g, value);
    };
    menu.append(opt);
  }
  for (const g of groups) {
    const value = c[g.field];
    if (value) option(g, value, g.label);
    if (g.key === "zones" && c.subcategory) option(g, c.subcategory, "子分区");
  }
  if (diagnosis) {
    const details = tag("details", "", "brw-diagnosis");
    const summary = tag("summary", "过滤诊断");
    const content = tag("div");
    function show(d: Diagnosis) {
      content.replaceChildren();
      if (!expanded) return;
      content.append(tag("div", d.verdict, "brw-verdict"));
      for (const [label, value] of d.rows) {
        const row = tag("div", "", "brw-field");
        row.append(tag("span", label), tag("span", value));
        content.append(row);
      }
      if (d.note) content.append(tag("div", d.note, "brw-note"));
    }
    summary.onclick = (e) => {
      e.preventDefault();
      if (!e.isTrusted || anchor !== button) return;
      details.open = expanded = !expanded;
      show(diagnosis);
      position(button);
      if (expanded) menu.scrollTop = menu.scrollHeight;
    };
    details.open = expanded;
    show(diagnosis);
    details.append(summary, content);
    menu.append(details);
  }
  menu.removeAttribute("style");
  if (button.getRootNode() instanceof ShadowRoot) {
    const theme = getComputedStyle(button);
    for (const key of [
      "--bew-bg",
      "--bew-text-1",
      "--bew-text-2",
      "--bew-fill-2",
      "--bew-theme-color",
    ])
      menu.style.setProperty(key, theme.getPropertyValue(key));
  }
  document.body.append(menu);
  position(button);
  menu.tabIndex = -1;
  menu.focus({ preventScroll: true });
}
document.addEventListener(
  "pointerdown",
  (e) => {
    if (
      anchor &&
      !e.composedPath().includes(menu) &&
      !e.composedPath().includes(anchor)
    )
      dismiss();
  },
  true,
);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && anchor) {
    anchor.focus({ preventScroll: true });
    dismiss();
  }
});
window.addEventListener(
  "scroll",
  () => {
    if (anchor) dismiss();
  },
  { passive: true },
);
window.addEventListener("resize", dismiss);
export function attach(
  el: HTMLElement,
  read: () => Card | undefined,
  schedule: () => void,
) {
  const target =
    el.querySelector<HTMLElement>(
      ".bili-video-card,.bili-live-card,.video-card",
    ) ?? el;
  const btn = tag("button", "•••", "brw-more");
  btn.type = "button";
  btn.title = "漫游屏蔽";
  btn.setAttribute("aria-label", "漫游屏蔽");
  btn.onclick = (e) => {
    e.stopPropagation();
    e.preventDefault();
    const c = read();
    if (e.isTrusted && c) {
      open(btn, c);
      schedule();
    }
  };
  target.classList.add("brw-host");
  target.append(btn);
  return btn;
}
export function invalidate(btn: HTMLElement) {
  if (anchor === btn) dismiss();
}
export function detach(btn: HTMLElement) {
  invalidate(btn);
  btn.parentElement?.classList.remove("brw-host");
  btn.remove();
}
