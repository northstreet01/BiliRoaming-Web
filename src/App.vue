<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import {
  defaults,
  groups,
  lines,
  type Settings,
  type Group,
} from "./filter.ts";
import { load, save, edit } from "./storage.ts";
import { refillLabels } from "./refill.ts";
import { emptyReport, status } from "./report.ts";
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
const limits = [
  ["minViews", "最低播放量", "次"],
  ["minSeconds", "最短时长", "秒"],
  ["maxSeconds", "最长时长", "秒"],
] as const;
const group = ref<Group>(groups[0]),
  draft = ref(""),
  editing = ref<string>(),
  input = ref<HTMLInputElement>();
const items = computed(() => lines(s.value[group.value.key]));
const total = computed(() =>
  groups.reduce((n, g) => n + lines(s.value[g.key]).length, 0),
);
const reason = computed(() =>
  Object.entries(report.value.reasons)
    .map(([k, n]) => `${k} ${n}`)
    .join("　"),
);
const help = computed(
  () =>
    ({
      offline: "请打开 B 站首页。若已打开，重新加载扩展后刷新网页。",
      away: "请回到 www.bilibili.com 首页查看过滤结果。",
      otherTab: "切换到个性推荐后自动恢复过滤。",
      empty: "等待推荐加载。若卡片已出现，请刷新首页检查页面适配。",
      loading: "正在连接当前标签页…",
      error: "请刷新首页，检查本机设置。",
      original: "选择原版增强或自定义网格后才会处理卡片。",
      ready: "",
    })[report.value.state],
);
let interval = 0,
  timer = 0;
async function query(type = "brw-status") {
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (!tab.id) throw Error();
    const r = await chrome.tabs.sendMessage(tab.id, { type });
    if (!r?.state) throw Error();
    report.value = r;
  } catch {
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
    interval = window.setInterval(() => query(), 1300);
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
  if (area === "local") void read();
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
        </div>
      </section>
      <template v-if="report.state === 'ready'">
        <div class="result" v-if="report.refill && report.refill !== 'idle'">
          <span>{{ refillLabels[report.refill] }}</span>
          <button
            v-if="report.refill !== 'loading'"
            class="link"
            @click="query('brw-refill')"
          >
            继续补充
          </button>
        </div>
        <p v-if="!s.enabled" class="hint">
          {{ s.ads ? "推荐过滤已停用，仍单独去除推广。" : "推荐过滤已暂停。" }}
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
          <strong>字段识别</strong><small>可读取 / 普通视频</small>
        </div>
        <div
          class="meter"
          v-for="name in ['播放量', '时长', '分区', '等级']"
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
        <p class="hint" v-if="report.missing.length">
          {{ report.missing.join("、") }}，缺失的卡片跳过对应条件。
        </p>
        <p v-else>缺少字段时跳过对应条件，不当作零。</p>
      </template>
      <button class="primary go" @click="options">
        首页推送过滤器 <span>{{ total }} 条屏蔽　→</span>
      </button>
    </template>
    <template v-else-if="loaded">
      <div class="intro">
        <div>
          <h1>首页推送过滤器</h1>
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
            <div class="switchRow">
              屏蔽直播<button
                role="switch"
                aria-label="屏蔽直播"
                :aria-checked="s.live"
                @click="change({ live: !s.live })"
              ></button>
            </div>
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
            <p>仅对能读到等级的卡片生效。点浏览器扩展图标查看实际识别数。</p>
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
          <p
            v-if="group.key === 'zones' || group.key === 'channels'"
            class="hint"
          >
            首页可能不提供{{ group.label }}。识别为 0 时，这组规则不会生效。
          </p>
          <ul v-if="items.length">
            <li v-for="v in items" :key="v">
              <span>{{ v }}</span><button @click="modify(v)">编辑</button
              ><button @click="remove(v)">删除</button>
            </li>
          </ul>
          <div v-else class="empty">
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
            <p>可在这里添加，也可从首页卡片直接选取。</p>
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
