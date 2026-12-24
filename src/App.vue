<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import {
  defaults,
  groups,
  lines,
  type Settings,
  type Group,
} from "./filter.ts";
import type { Inspection } from "./review.ts";
import { exportRules, importRules, ruleCount } from "./backup.ts";
import { load, save, edit } from "./storage.ts";
import { zoneGroups } from "./zones.ts";
import { refillLabel } from "./refill.ts";
import {
  emptyReport,
  status,
  viewSummary,
  zoneSummary,
  levelSummary,
} from "./report.ts";
const popup = location.pathname === "/popup.html";
const s = ref({ ...defaults }),
  loaded = ref(false),
  notice = ref(""),
  error = ref(""),
  legacy = ref(false);
const report = ref(emptyReport("loading"));
const modes = [
  ["original", "官方原版"],
  ["enhanced", "原版增强"],
  ["custom", "自定义网格"],
] as const;
const scopes = [
  ["related", "播放页相关推荐"],
  ["popular", "热门视频列表"],
] as const;
const special = [
  ["banner", "首页轮播"],
  ["gameEntry", "游戏入口"],
  ["activity", "活动入口"],
] as const;
const kinds = [
  ["live", "屏蔽直播"],
  ["article", "屏蔽专栏"],
  ["bangumi", "屏蔽番剧影视"],
  ["vertical", "屏蔽竖屏视频"],
] as const;
const limits = [
  ["minViews", "最低播放量", "次"],
  ["minSeconds", "最短时长", "秒"],
  ["maxSeconds", "最长时长", "秒"],
] as const;
const group = ref<Group>(groups[0]),
  draft = ref(""),
  editing = ref<string>(),
  lookupSwitch = ref<HTMLButtonElement>(),
  input = ref<HTMLInputElement>();
const items = computed(() => lines(s.value[group.value.key]));
const total = computed(() => ruleCount(s.value));
const fileInput = ref<HTMLInputElement>();
const pending = ref<ReturnType<typeof importRules>>();
const backupError = ref("");
function download() {
  const a = document.createElement("a");
  const url = URL.createObjectURL(
    new Blob([exportRules(s.value)], { type: "application/json" }),
  );
  a.href = url;
  a.download = "BiliRoaming-Web-rules.json";
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
async function preview(event: Event) {
  const el = event.target as HTMLInputElement,
    file = el.files?.[0];
  el.value = "";
  if (!file) return;
  backupError.value = "";
  pending.value = undefined;
  try {
    if (file.size > 2 * 1024 * 1024) throw Error("备份不能超过 2 MB");
    pending.value = importRules(await file.text());
  } catch (e) {
    backupError.value = e instanceof Error ? e.message : "无法读取文件";
  }
}
async function restore() {
  const rules = pending.value;
  if (rules && (await action(() => save(rules), "已恢复屏蔽规则"))) {
    pending.value = undefined;
    select(groups[0]);
  }
}
const reason = computed(() =>
  Object.entries(report.value.reasons)
    .map(([k, n]) => `${k} ${n}`)
    .join("　"),
);
const help = computed(
  () =>
    ({
      offline: "请打开 B 站。若已打开，重新加载扩展后刷新网页。",
      disabled: "在设置的「页面联动」中开启当前列表，沿用首页规则。",
      away: "支持首页、普通视频播放页和热门视频列表。",
      otherTab: "切换到个性推荐后自动恢复过滤。",
      empty: "等待视频列表加载。若卡片已出现，请刷新网页检查页面适配。",
      loading: "正在连接当前标签页…",
      error: "请刷新网页，检查本机设置。",
      original: "选择原版增强或自定义网格后才会处理卡片。",
      ready: "",
    })[report.value.state],
);
const views = [
  ["summary", "概览"],
  ["rules", "命中规则"],
  ["videos", "屏蔽视频"],
] as const;
type View = (typeof views)[number][0];
const view = ref<View>("summary");
const inspection = ref<Inspection>();
const restoring = ref(false);
const rules = computed(() =>
  [...(inspection.value?.rules ?? [])].sort((a, b) => b.count - a.count),
);
const videos = computed(() => inspection.value?.videos ?? []);
const skipped = computed(
  () => report.value.matched - videos.value.reduce((n, v) => n + v.copies, 0),
);
const pageSize = 40;
const shown = ref(pageSize);
let interval = 0,
  timer = 0,
  serial = 0;
function switchView(next: View) {
  view.value = next;
  shown.value = pageSize;
  inspection.value = undefined;
  void query();
}
async function restoreVideo(id: string | null, restore: boolean) {
  if (restoring.value || !inspection.value) return;
  restoring.value = true;
  try {
    await query("brw-restore", {
      session: inspection.value.session,
      id,
      restore,
    });
  } finally {
    restoring.value = false;
  }
}
async function query(
  type = view.value === "summary" ? "brw-status" : "brw-inspect",
  delta = {},
) {
  const request = ++serial;
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (!tab.id) throw Error();
    const r = await chrome.tabs.sendMessage(tab.id, {
      type,
      view: view.value,
      ...delta,
    });
    if (request !== serial) return;
    if (!r?.state) throw Error();
    if (r.state !== "ready" || !r.inspection) view.value = "summary";
    inspection.value = r.inspection;
    report.value = r;
  } catch {
    if (request !== serial) return;
    inspection.value = undefined;
    view.value = "summary";
    report.value = emptyReport("offline");
  }
}
async function read() {
  try {
    s.value = await load();
    loaded.value = true;
  } catch {
    error.value = "无法读取本机规则，请检查扩展。";
  }
}
onMounted(async () => {
  await read();
  if (popup) {
    void query();
    interval = window.setInterval(() => {
      // Exhaustive regex matching is deliberately manual, unlike live counters.
      if (!restoring.value && view.value !== "rules") void query();
    }, 1300);
  } else {
    const old = await chrome.storage.local.get([
      "allow",
      "maxViews",
      "levels",
      "categories",
      "hideUnknown",
    ]);
    legacy.value = Object.values(old).some(Boolean);
  }
});
onUnmounted(() => clearInterval(interval));
chrome.storage.onChanged.addListener((_, area) => {
  if (area === "local") {
    void read();
    if (popup && view.value !== "summary") switchView("summary");
  }
});
async function action(fn: () => Promise<unknown>, message: string) {
  error.value = "";
  notice.value = "";
  clearTimeout(timer);
  try {
    await fn();
    await read();
    notice.value = message;
    timer = window.setTimeout(() => (notice.value = ""), 2400);
    return true;
  } catch (e) {
    error.value = e instanceof Error ? e.message : "保存失败";
    return false;
  }
}
async function change(delta: Partial<Settings>) {
  await action(() => save(delta), "已保存到本机");
}
async function number(key: keyof Settings, e: Event) {
  const el = e.target as HTMLInputElement;
  await change({ [key]: Number(el.value) });
  el.value = String(s.value[key] || "");
}
function select(g: Group) {
  group.value = g;
  editing.value = undefined;
  draft.value = "";
  error.value = "";
  input.value?.focus();
}
async function pickZone(name: string) {
  if (!name) return;
  if (editing.value) {
    draft.value = name;
    input.value?.focus();
    return;
  }
  const zone = groups.find((g) => g.key === "zones")!;
  await action(() => edit(zone, name), `已屏蔽分区 · ${name}`);
}
async function add() {
  if (!draft.value.trim()) return;
  const g = group.value;
  if (
    await action(
      () => edit(g, draft.value, editing.value),
      editing.value ? "已更新规则" : "已添加屏蔽",
    )
  )
    select(g);
}
function modify(v: string) {
  editing.value = v;
  draft.value = v;
  input.value?.focus();
  input.value?.select();
}
async function remove(v: string) {
  if (
    (await action(() => edit(group.value, "", v), "已删除屏蔽")) &&
    editing.value === v
  )
    select(group.value);
}
function reset() {
  if (confirm("恢复默认设置并清空六组屏蔽规则？")) {
    select(groups[0]);
    void change(defaults);
  }
}
function options() {
  void chrome.runtime.openOptionsPage();
}
</script>
<template>
  <div :class="popup ? 'popup' : 'settings'">
    <header>
      <div class="brand">
        <img src="/icon-48.png" width="32" height="32" alt="" />BiliRoaming<span
          >Web</span
        >
      </div>
      <div class="switchRow">
        净化推荐流<button
          role="switch"
          aria-label="净化推荐流"
          :aria-checked="s.enabled"
          :disabled="!loaded || s.mode === 'original'"
          @click="change({ enabled: !s.enabled })"
        ></button>
      </div>
    </header>
    <div v-if="error" class="error" role="alert">{{ error }}</div>
    <template v-if="popup">
      <section class="summary">
        <div class="eyebrow">
          当前标签页<span v-if="report.environment">
            · {{ report.environment }}</span
          >
        </div>
        <h2>{{ status(report) }}</h2>
        <p v-if="help">{{ help }}</p>
        <div class="stats" v-else>
          <div>
            <b>{{ report.scanned }}</b>已扫描
          </div>
          <div>
            <b>{{ report.matched }}</b>规则命中
          </div>
          <div>
            <b>{{ report.hidden }}</b>实际隐藏
          </div>
          <div title="当前列表中未被扩展隐藏的普通视频，含屏外已加载项">
            <b>{{ report.kept }}</b>保留视频
          </div>
        </div>
      </section>
      <template v-if="report.state === 'ready'">
        <nav class="views" aria-label="本页过滤详情">
          <button
            v-for="[key, label] in views"
            :key="key"
            :aria-pressed="view === key"
            :disabled="restoring"
            @click="switchView(key)"
          >
            {{ label }}
          </button>
        </nav>
        <template v-if="view === 'rules'">
          <div class="result">
            <strong>逐条命中 · {{ rules.length }} 条</strong
            ><button class="link" @click="query()">刷新统计</button>
          </div>
          <p>当前列表快照。同一卡片可命中多条规则，不累加历史。</p>
          <p v-if="!inspection">正在统计…</p>
          <p v-else-if="!rules.length">当前没有开启的屏蔽规则。</p>
          <div
            class="rule-hit"
            v-for="(row, index) in rules.slice(0, shown)"
            :key="index"
            :class="{ zero: !row.count }"
          >
            <small>{{ row.label }}</small><span :title="row.text">{{
              row.text
            }}</span
            ><b>{{ row.count }} 张</b>
          </div>
        </template>
        <template v-else-if="view === 'videos'">
          <div class="result">
            <strong>命中视频 · {{ videos.length }} 个</strong
            ><button
              v-if="report.restored"
              class="link"
              :disabled="restoring"
              @click="restoreVideo(null, false)"
            >
              取消全部恢复
            </button>
          </div>
          <p>
            仅恢复当前列表中的同 ID 视频，不修改规则。刷新页面或修改设置后失效。
          </p>
          <p v-if="report.revealed" class="hint">
            正在临时显示全部卡片，单独选择会在恢复过滤后生效。
          </p>
          <p v-if="!inspection">正在读取…</p>
          <p v-else-if="skipped" class="hint">
            另有 {{ skipped }} 张非普通视频或缺少有效 ID，不能单独恢复。
          </p>
          <p v-else-if="!videos.length">当前列表没有被屏蔽的视频。</p>
          <div
            class="video-hit"
            v-for="item in videos.slice(0, shown)"
            :key="item.id"
          >
            <div>
              <strong :title="item.title">{{ item.title }}</strong>
              <small :title="item.id"
                >{{ item.author || item.id
                }}<template v-if="item.copies > 1">
                  · {{ item.copies }} 张</template
                ></small
              >
              <small
                ><b>{{ item.reasons.join(" / ") }}</b> ·
                {{
                  item.restored
                    ? "已恢复"
                    : report.revealed
                      ? "临时显示"
                      : item.hidden === item.copies
                        ? "已隐藏"
                        : item.hidden
                          ? `隐藏 ${item.hidden} 张`
                          : "未隐藏"
                }}</small
              >
            </div>
            <button
              :disabled="restoring"
              :class="{ undo: item.restored }"
              @click="restoreVideo(item.id, !item.restored)"
            >
              {{ item.restored ? "重新屏蔽" : "单独恢复" }}
            </button>
          </div>
        </template>
        <template v-else>
          <div class="result" v-if="report.refill && report.refill !== 'idle'">
            <span>{{ refillLabel(report.refill, report.home) }}</span>
            <button
              v-if="
                !report.home &&
                (report.refill === 'stalled' || report.refill === 'limit')
              "
              class="link"
              @click="query('brw-refill')"
            >
              继续补充
            </button>
          </div>
          <p v-if="!s.enabled" class="hint">
            {{
              s.ads ? "推荐过滤已停用，仍单独去除推广。" : "推荐过滤已暂停。"
            }}
          </p>
          <div class="result">
            <strong>命中原因</strong
            ><button
              v-if="report.matched || report.revealed"
              class="link"
              @click="query('brw-reveal')"
            >
              {{ report.revealed ? "恢复过滤" : "临时显示" }}
            </button>
          </div>
          <p>{{ reason || "没有卡片命中已开启的规则。" }}</p>
          <div class="result">
            <strong>字段识别</strong><small>可读取 / 适用卡片</small>
          </div>
          <p v-if="s.enabled && report.reused != null">
            本地补齐 {{ report.reused }} 张 · 本页补查 {{ report.requests }} 次
          </p>
          <p
            class="play-summary"
            v-if="report.totals['播放量'] && report.plays"
          >
            {{ viewSummary(report) }}
          </p>
          <div
            class="meter"
            v-for="name in [
              ...(!report.plays ? ['播放量'] : []),
              '时长',
              '分区',
              ...(s.zones.trim() ? ['子分区'] : []),
              '等级',
              '频道',
              '推荐原因',
              'UID',
              ...(s.vertical ? ['横竖屏'] : []),
            ]"
            :key="name"
          >
            <span>{{ name }}</span><i
              ><em
                :style="{
                  width:
                    (100 * report.fields[name]) / (report.totals[name] || 1) +
                    '%',
                }"
              ></em></i
            ><span>{{ report.fields[name] }} / {{ report.totals[name] }}</span>
          </div>
          <p class="play-summary" v-if="zoneSummary(report)">
            {{ zoneSummary(report) }}
          </p>
          <p class="play-summary" v-if="levelSummary(report)">
            {{ levelSummary(report) }}
          </p>
          <div class="result" v-if="report.lookup">
            <span>{{ report.lookup }}</span>
            <button
              v-if="report.lookup === '本轮识别已达上限'"
              class="link"
              @click="query('brw-lookup')"
            >
              继续识别
            </button>
          </div>
          <p
            v-if="
              s.enabled &&
              !s.lookup &&
              (s.zones.trim() ||
                s.minLevel ||
                s.vertical ||
                ((s.popular || s.related) &&
                  (s.block.trim() || s.minSeconds || s.maxSeconds)))
            "
          >
            仅使用页面字段。可在设置开启「公开数据补全」。
          </p>
          <p
            v-if="
              s.lookup &&
              s.enabled &&
              ((s.verifyViews && s.minViews) ||
                s.zones.trim() ||
                s.minLevel ||
                s.vertical ||
                ((s.popular || s.related) &&
                  (s.block.trim() || s.minSeconds || s.maxSeconds)))
            "
          >
            仅补全屏内视频，统计包含屏外已加载卡片。
          </p>
          <p class="hint" v-if="report.missing.length">
            {{ report.missing.join("、") }}，缺失的卡片跳过对应条件。
          </p>
          <p v-else>缺少字段时跳过对应条件，不当作零。</p>
        </template>
        <button
          v-if="(view === 'rules' ? rules.length : videos.length) > shown"
          class="link show-more"
          @click="shown += pageSize"
        >
          显示更多
        </button>
      </template>
      <button class="primary go" @click="options">
        推荐过滤器 <span>{{ total }} 条屏蔽　→</span>
      </button>
    </template>
    <template v-else-if="loaded">
      <div class="intro">
        <div>
          <h1>推荐过滤器</h1>
          <p>移到视频封面，点左上角「•••」即可添加漫游屏蔽。</p>
        </div>
        <div class="modes">
          <button
            v-for="[key, name] in modes"
            :key="key"
            :aria-pressed="key === s.mode"
            @click="change({ mode: key })"
          >
            {{ name }}
          </button>
        </div>
      </div>
      <p class="hint" v-if="s.mode === 'original' || !s.enabled">
        {{
          s.mode === "original"
            ? "官方原版不会处理卡片。切换到原版增强即可使用过滤。"
            : "净化推荐流已关闭，屏蔽规则暂不生效。去除推广独立开关不受影响。"
        }}
      </p>
      <p v-if="s.mode !== 'original'">
        自动适配 BewlyBewly / BewlyCat
        的个性推荐。美化首页保留原布局，过滤统计和临时显示在扩展弹窗中。
      </p>
      <p v-if="legacy" class="hint">
        已保留旧版数据。最高播放量、放行名单、手填资料与严格模式不再参与过滤。
      </p>
      <section class="scope-panel">
        <div>
          <h2>页面联动</h2>
          <p>
            共享首页规则。综合热门和相关推荐会尝试追加，不更改播放器或自动连播。
          </p>
        </div>
        <div v-for="[key, label] in scopes" :key="key" class="switchRow">
          {{ label
          }}<button
            role="switch"
            :aria-label="label"
            :aria-checked="s[key]"
            @click="change({ [key]: !s[key] })"
          ></button>
        </div>
      </section>
      <div class="columns">
        <div class="side">
          <section>
            <h2>
              <svg viewBox="0 0 24 24">
                <path d="M4 7h6m4 0h6M4 17h10m4 0h2" />
                <circle cx="12" cy="7" r="2.3" />
                <circle cx="16" cy="17" r="2.3" /></svg
              >推荐条件
            </h2>
            <label v-for="[key, name, unit] of limits" :key="key"
              >{{ name
              }}<span class="numeric"
                ><input
                  type="number"
                  :aria-label="name"
                  min="0"
                  :value="s[key] || ''"
                  placeholder="不限"
                  @change="number(key, $event)"
                  @keydown.enter="($event.target as HTMLInputElement).blur()"
                />{{ unit }}</span
              ></label
            >
            <div class="line"></div>
            <div class="switchRow">
              去除首页推广<button
                role="switch"
                aria-label="去除首页推广"
                :aria-checked="s.ads"
                @click="change({ ads: !s.ads })"
              ></button>
            </div>
            <div v-for="[key, label] in kinds" :key="key" class="switchRow">
              {{ label
              }}<button
                role="switch"
                :aria-label="label"
                :aria-checked="s[key]"
                @click="change({ [key]: !s[key] })"
              ></button>
            </div>
          </section>
          <section>
            <h2>隐藏首页入口</h2>
            <div v-for="[key, label] in special" :key="key" class="switchRow">
              {{ label
              }}<button
                role="switch"
                :aria-label="label"
                :aria-checked="s[key]"
                @click="change({ [key]: !s[key] })"
              ></button>
            </div>
            <p>仅限原生首页。游戏入口不包括游戏区投稿。</p>
          </section>
          <section class="extras">
            <h2>网页扩展项</h2>
            <label
              >UP 主最低等级<select
                aria-label="UP 主最低等级"
                :value="s.minLevel"
                @change="number('minLevel', $event)"
              >
                <option value="0">不限</option>
                <option v-for="n in 6" :key="n" :value="n">
                  Lv{{ n }} 及以上
                </option>
              </select></label
            >
            <label v-if="s.mode === 'custom'"
              >网格列数<select
                :value="s.columns"
                @change="number('columns', $event)"
              >
                <option v-for="n in [3, 4, 5, 6, 7]" :key="n">{{ n }}</option>
              </select></label
            >
            <div class="line"></div>
            <div class="switchRow">
              公开数据补全<button
                ref="lookupSwitch"
                role="switch"
                aria-label="公开数据补全"
                :aria-checked="s.lookup"
                @click="change({ lookup: !s.lookup, verifyViews: false })"
              ></button>
            </div>
            <p>
              优先复用页面数据。按分区、等级或竖屏规则补查屏内视频；联动列表也可按规则补查
              UID 和时长。点「•••」可补查分区、子分区和联动列表缺失的 UID。只向
              B 站发送视频 ID 或 UP 主 UID，不带 Cookie，不发送规则。每轮最多 48
              次。查到的精确播放量会替代缩写或缺失值。
            </p>
            <p v-if="!s.lookup && s.minViews">
              仅有缩写时按显示值估算。开启补全后，可单独允许核实临界和缺失播放量。
            </p>
            <template v-if="s.lookup">
              <div class="switchRow">
                核实临界和缺失播放量<button
                  role="switch"
                  aria-label="核实临界和缺失播放量"
                  :aria-checked="s.verifyViews"
                  @click="change({ verifyViews: !s.verifyViews })"
                ></button>
              </div>
              <p>
                设置最低播放量后，仅对屏内播放量缺失或缩写接近门槛的视频追加查询。未取得原数时，临界卡片不按估算值屏蔽。
              </p>
            </template>
            <p
              v-if="!s.lookup && (s.minLevel || s.zones.trim() || s.vertical)"
              class="hint"
            >
              补全未开启。页面缺少分区、等级或横竖屏信息时，跳过对应条件。
            </p>
          </section>
        </div>
        <section class="rules">
          <h2>
            <svg viewBox="0 0 24 24">
              <path d="M12 3 4 6v6q0 6 8 9 8-3 8-9V6zM9 12h6" /></svg
            >漫游屏蔽<small>共 {{ total }} 条</small>
          </h2>
          <div class="tabs">
            <button
              v-for="g in groups"
              :key="g.key"
              :aria-pressed="group.key === g.key"
              @click="select(g)"
            >
              {{ g.label
              }}<sup v-if="s[g.key]">{{ lines(s[g.key]).length }}</sup>
            </button>
          </div>
          <form @submit.prevent="add">
            <input
              ref="input"
              v-model="draft"
              :aria-label="`屏蔽${group.label}`"
              :placeholder="
                group.key === 'block'
                  ? '输入数字 UID'
                  : `输入${group.label}关键词，回车添加`
              "
              @keydown.esc="select(group)"
            /><button class="primary" :disabled="!draft.trim()">
              {{ editing ? "保存" : "＋ 添加" }}</button
            ><button v-if="editing" type="button" @click="select(group)">
              取消
            </button>
          </form>
          <div class="note">
            <p>
              {{
                group.key === "block"
                  ? "精确匹配 UID"
                  : group.regex && s[group.regex]
                    ? "使用 JavaScript 正则表达式"
                    : "包含关键词即屏蔽，区分大小写"
              }}
            </p>
            <div class="switchRow" v-if="group.regex">
              正则模式<button
                role="switch"
                aria-label="正则模式"
                :aria-checked="s[group.regex]"
                @click="change({ [group.regex]: !s[group.regex] })"
              ></button>
            </div>
          </div>
          <template v-if="group.key === 'zones'">
            <div class="zone-head">
              <strong>一级分区</strong>
              <select
                aria-label="选择子分区"
                @change="
                  pickZone(($event.target as HTMLSelectElement).value);
                  ($event.target as HTMLSelectElement).value = '';
                "
              >
                <option value="">选择子分区…</option>
                <optgroup
                  v-for="zone in zoneGroups"
                  :label="zone.name"
                  :key="zone.name"
                >
                  <option
                    v-for="child in zone.children"
                    :key="child"
                    :disabled="items.includes(child)"
                  >
                    {{ child }}
                  </option>
                </optgroup>
              </select>
            </div>
            <div class="zones">
              <button
                v-for="zone in zoneGroups"
                :key="zone.name"
                :disabled="items.includes(zone.name)"
                @click="pickZone(zone.name)"
              >
                {{ zone.name }}
              </button>
            </div>
            <p>
              {{
                editing ? "点击填入，保存后生效。" : "点选直接添加。"
              }}关键词同时匹配一级和子分区名称，例如「游戏」或「射击游戏」。
            </p>
            <p v-if="!s.lookup" class="hint">
              页面通常不提供分区。<button
                class="link"
                @click="lookupSwitch?.focus()"
              >
                查看公开数据补全开关 →
              </button>
            </p>
          </template>
          <p v-if="group.key === 'channels'" class="hint">
            只匹配页面明确提供的频道，不使用视频标签或子分区代替。弹窗中频道识别为
            0 时不会生效。
          </p>
          <ul v-if="items.length">
            <li v-for="v in items" :key="v">
              <span>{{ v }}</span><button @click="modify(v)">编辑</button
              ><button @click="remove(v)">删除</button>
            </li>
          </ul>
          <div v-else-if="group.key !== 'zones'" class="empty">
            <svg viewBox="0 0 120 88">
              <ellipse cx="60" cy="77" rx="40" ry="5" fill="#eef0f8" />
              <rect
                x="29"
                y="16"
                width="56"
                height="50"
                rx="9"
                transform="rotate(-12 57 41)"
                fill="#e7eafa"
              />
              <rect
                x="33"
                y="20"
                width="55"
                height="49"
                rx="8"
                transform="rotate(8 60 45)"
                fill="#fff"
                stroke="#c5cce7"
                stroke-width="2"
              />
              <path
                d="m48 35 25 4m-26 6 15 2"
                stroke="#c5cce7"
                stroke-width="5"
                stroke-linecap="round"
              />
              <circle cx="81" cy="59" r="14" fill="#ff96b4" />
              <path
                d="M75 59h12m-6-6v12"
                stroke="white"
                stroke-width="3"
                stroke-linecap="round"
              /></svg
            ><strong>还没有{{ group.label }}屏蔽规则</strong>
            <p>可在这里添加，也可从视频卡片直接选取。</p>
          </div>
        </section>
        <section class="backup">
          <div class="backup-head">
            <div>
              <h2>本地规则备份</h2>
              <p>含六组规则、正则开关、门槛和类型。明文文件，请妥善保管。</p>
            </div>
            <div class="backup-actions">
              <input
                ref="fileInput"
                type="file"
                accept=".json,application/json"
                hidden
                @change="preview"
              /><button @click="fileInput?.click()">导入规则</button
              ><button @click="download">导出规则</button>
            </div>
          </div>
          <p v-if="backupError" role="alert" class="hint">{{ backupError }}</p>
          <div v-if="pending" class="hint">
            <strong
              >确认用 {{ ruleCount(pending) }} 条规则替换当前
              {{ total }} 条？</strong
            >
            <p>
              {{
                groups
                  .map((g) => g.label + " " + lines(pending![g.key]).length)
                  .join(" · ")
              }}
            </p>
            <p>
              同时替换筛选门槛、类型和正则开关。不会改变联网、页面联动或布局。仅导入可信来源的备份。
            </p>
            <div class="backup-actions">
              <button @click="pending = undefined">取消</button
              ><button @click="restore">确认替换</button>
            </div>
          </div>
        </section>
      </div>
      <footer>
        <span>仅保存在本机 <b>·</b> 修改后自动保存</span
        ><button @click="reset">恢复默认设置</button>
      </footer>
    </template>
    <div v-if="notice && !popup" role="status" class="saved">{{ notice }}</div>
  </div>
</template>
