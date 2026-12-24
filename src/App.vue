<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { defaults, validate, type Settings } from "./filter.ts";
import { load, keys } from "./storage.ts";
const popup = location.pathname === "/popup.html";
const s = reactive({ ...defaults });

const modes = [
  ["original", "官方原版"],
  ["enhanced", "原版增强"],
  ["custom", "自定义网格"],
] as const;
const lists = [
  ["zones", "屏蔽分区", "例如：游戏"],
  ["channels", "屏蔽频道", "例如：单机游戏"],
  ["titles", "标题关键词", "例如：营销号"],
  ["reasons", "推荐理由", "例如：已关注"],
  ["authors", "UP 主名称包含", "例如：某工作室"],
  ["block", "屏蔽 UID", "每行一个数字 UID"],
  ["allow", "放行 UID", "优先于普通屏蔽规则"],
] as const;
const groups = [
  ["threshold", "数值门槛"],
  ["filters", "分区与名单"],
  ["labels", "本地补充"],
] as const;
const status = ref(""),
  loaded = ref(false),
  saving = ref(false);
const dirty = computed(() => JSON.stringify(s) !== JSON.stringify(base.value));
const base = ref({ ...defaults });
const active = computed(() => s.mode !== "original" && s.enabled);
function sync(v: Settings) {
  Object.assign(s, v);
  base.value = { ...v };
}
async function read() {
  try {
    sync(await load());
    loaded.value = true;
  } catch {
    status.value = "读取配置失败，已保留原设置。";
  }
}
onMounted(read);
chrome.storage.onChanged.addListener((_, area) => {
  if (area === "local" && !saving.value && !dirty.value) void read();
});
async function save() {
  if (!loaded.value || saving.value) return;
  status.value = validate(s);
  if (status.value) return;
  saving.value = true;
  try {
    const delta = Object.fromEntries(
      keys
        .filter(
          (k) => s[k as keyof Settings] !== base.value[k as keyof Settings],
        )
        .map((k) => [k, s[k as keyof Settings]]),
    );
    await chrome.storage.local.set(delta);
    sync(await load());
    status.value = "已保存到本机";
  } catch {
    status.value = "保存失败，请重试";
  } finally {
    saving.value = false;
  }
}
function reset() {
  if (confirm("恢复所有默认值并清除本地名单？")) {
    Object.assign(s, defaults);
    void save();
  }
}
function options() {
  void chrome.runtime.openOptionsPage();
}
</script>
<template>
  <div :class="{ popup }">
    <header>
      <div class="brand">
        <svg width="35" height="35" viewBox="0 0 36 36" aria-hidden="true">
          <rect width="36" height="36" rx="11" fill="#10635a" />
          <path
            d="M9 11h18M9 18h18M9 25h18"
            stroke="white"
            stroke-width="2"
            stroke-linecap="round"
          />
          <g fill="#9df6ca" stroke="#10635a" stroke-width="2">
            <circle cx="15" cy="11" r="4" />
            <circle cx="22" cy="18" r="4" />
            <circle cx="17" cy="25" r="4" />
          </g></svg
        >BiliRoaming <b>Web</b>
      </div>
      <small>仅本机</small>
    </header>
    <form @submit.prevent="save" @input="status = ''">
      <aside v-if="!popup">
        <p>首页偏好</p>
        <a v-for="[id, label] in groups" :href="'#' + id" :key="id">{{
          label
        }}</a>
        <hr />
        <small>只处理推荐卡片，不向外部服务查询用户或视频信息。</small>
      </aside>
      <article>
        <div class="row">
          <h1>推荐过滤</h1>
          <label class="switch"
            ><input type="checkbox" v-model="s.enabled" />{{
              active
                ? "已启用"
                : s.mode === "original"
                  ? "原版不生效"
                  : "已暂停"
            }}</label
          >
        </div>
        <div class="modes">
          <label v-for="[key, text] in modes" :key="key"
            ><input
              type="radio"
              name="mode"
              v-model="s.mode"
              :value="key"
            /><span>{{ text }}</span></label
          >
        </div>
        <label v-if="s.mode === 'custom'" class="row"
          >宽屏每行卡片<select v-model.number="s.columns">
            <option v-for="n in [3, 4, 5, 6, 7]" :key="n">{{ n }}</option>
          </select></label
        >
        <section id="threshold">
          <div class="row" v-if="!popup">
            <h2>数值门槛</h2>
            <small>0 表示不限 · 边界值保留</small>
          </div>
          <div class="grid">
            <label
              >最低播放量<input
                type="number"
                v-model.number="s.minViews"
                min="0"
                required
            /></label>
            <label
              >UP 主最低等级<select v-model.number="s.minLevel">
                <option v-for="n in 7" :key="n" :value="n - 1">
                  {{ n === 1 ? "不限" : `Lv${n - 1} 及以上` }}
                </option>
              </select></label
            >
            <template v-if="!popup"
              ><label
                >最高播放量<input
                  type="number"
                  v-model.number="s.maxViews"
                  min="0"
                  required
              /></label>
              <div></div>
              <label
                >最低时长（秒）<input
                  type="number"
                  v-model.number="s.minSeconds"
                  min="0"
                  required /></label
              ><label
                >最高时长（秒）<input
                  type="number"
                  v-model.number="s.maxSeconds"
                  min="0"
                  required /></label
            ></template>
          </div>
          <div class="checks">
            <label><input type="checkbox" v-model="s.ads" />隐藏推广</label
            ><label><input type="checkbox" v-model="s.live" />隐藏直播</label>
          </div>
          <label v-if="popup"
            >屏蔽分区<textarea
              rows="2"
              placeholder="每行一个分区名"
              v-model="s.zones"
            ></textarea>
          </label>
          <p class="note">
            首页可能不显示等级或分区。请查看首页识别数，{{
              s.hideUnknown
                ? "已开启隐藏未知项，可能清空推荐。"
                : "缺失字段默认跳过，不按零值计算。"
            }}
          </p>
          <label v-if="!popup" class="warning"
            ><input
              type="checkbox"
              v-model="s.hideUnknown"
            />启用等级或分区规则时，也隐藏对应资料未知的视频（可能隐藏全部）</label
          >
        </section>
        <template v-if="!popup"
          ><section id="filters">
            <h2>分区与名单</h2>
            <p>
              每行一项。文字按包含匹配，不区分大小写。命中任一屏蔽条件即隐藏；放行
              UID 不豁免推广。
            </p>
            <div class="grid">
              <label v-for="[key, name, hint] in lists" :key="key"
                >{{ name
                }}<textarea
                  v-model="s[key]"
                  :placeholder="hint"
                  rows="3"
                ></textarea>
              </label>
            </div>
          </section>
          <section id="labels">
            <h2>本地补充</h2>
            <p>
              仅在需要时手动填写，每行一条。以填写值为准，只对精确匹配的 UID
              或视频生效。填写的编号将保存在本机。
            </p>
            <div class="grid">
              <label
                >UID : 等级<textarea
                  rows="3"
                  v-model="s.levels"
                  placeholder="123456:5"
                ></textarea></label
              ><label
                >视频号 : 分区<textarea
                  rows="3"
                  v-model="s.categories"
                  placeholder="BV1xx411c7mD:游戏"
                ></textarea>
              </label>
            </div></section
        ></template>
        <footer>
          <button
            type="button"
            class="plain"
            @click="popup ? options() : reset()"
          >
            {{ popup ? "完整设置 ↗" : "恢复默认" }}</button
          ><small role="status">{{ status || (dirty ? "尚未保存" : "") }}</small
          ><button type="submit" :disabled="!loaded || saving">
            保存并应用
          </button>
        </footer>
      </article>
    </form>
  </div>
</template>
