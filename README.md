<p align="center"><img src="public/icon-128.png" width="76" alt="BiliRoaming Web 纸飞机"></p>
<h1 align="center">BiliRoaming Web</h1>
<p align="center">按分区、UP 主等级和播放量筛选 B 站推荐，在卡片上直接添加屏蔽。</p>
<p align="center">
  <a href="https://github.com/northstreet01/BiliRoaming-Web/releases/latest"><strong>下载最新版 ZIP</strong></a> ·
  <a href="docs/guide.md">使用指南</a> ·
  <a href="PRIVACY.md">隐私说明</a> ·
  <a href="https://github.com/northstreet01/BiliRoaming-Web/issues/new/choose">反馈问题</a>
</p>

面向电脑端 **Chrome / Edge** 的独立扩展。保留 B 站原生首页布局，也能配合 **BewlyBewly / BewlyCat** 的「个性推荐」使用。不需要安装美化插件，不是 Android 模块，也不提供地区解锁。

![离线示例：从概览查看实际隐藏数量，核对每条规则，单独恢复被误隐藏的视频](docs/images/filtering.png)

上图使用虚构卡片。5 张推荐中，播放量、等级和分区各命中 1 张。单独恢复其中 1 张后，规则仍命中 3 张，实际只隐藏 2 张。

## 安装与升级

1. 在 [最新发布页](https://github.com/northstreet01/BiliRoaming-Web/releases/latest) 的 **Assets** 下载 `BiliRoaming-Web-版本号.zip`，不要选 `Source code` 或 `.sha256`。
2. 解压到长期保留的目录。Chrome 地址栏输入 `chrome://extensions/`，Edge 输入 `edge://extensions/`。
3. 开启「开发者模式」→「加载已解压的扩展程序」，选择能直接看到 `manifest.json` 的 **BiliRoaming-Web** 文件夹。安装后不要移动或删除它。
4. 刷新 B 站首页，点击浏览器扩展图标 →「推荐过滤器」。保留「原版增强」并开启「净化推荐流」。

**升级**：先在「本地规则备份」导出规则，再用新版文件覆盖原加载目录。点扩展管理页的「重新加载」，刷新 B 站。不要先卸载，也不要同时加载两个版本。

## 第一次使用

| 想做什么 | 操作 |
| --- | --- |
| 屏蔽一个 UP 主 | 悬停视频封面 → 左上角 **•••** →「漫游屏蔽」→ 选择 UID。选错可立即撤销。 |
| 屏蔽整个分区或子分区 | 「推荐过滤器」→「漫游屏蔽」→「分区」。也可从已有分区信息的卡片直接添加。 |
| 过滤低播放量、短视频或低等级作者 | 设置最低播放量、时长范围和「UP 主最低等级」。例如最低 Lv5 会保留 Lv5、Lv6 和等级未知的卡片。 |
| 查看是否真的生效 | 在扩展弹窗查看「实际隐藏」，点「命中规则」核对数量，点「屏蔽视频」可单独恢复。 |
| 在热门或播放页也使用规则 | 在「页面联动」单独开启「热门视频列表」或「播放页相关推荐」，默认关闭。 |

**分区或等级没生效？** 先看弹窗的「字段识别」或卡片菜单的「过滤诊断」。页面没有提供的字段不会被猜测。需要时可在「网页扩展项」开启「公开数据补全」，由扩展向 B 站查询视频 ID 或 UP 主 UID。默认关闭，详见[隐私说明](PRIVACY.md)。

**过滤后视频不够一屏？** 首页会尝试追加推荐，下翻可继续补位，不用手动点按钮。停留时，当前屏的补查结果集中应用；持续下翻时约每 1.5 秒更新一批。补位依赖网页提供新内容，不能保证每一屏都填满。补位和公开补查是两件事：每轮 48 次补查用完后仍需点「继续识别」。

<details>
<summary>查看设置页截图（离线示例）</summary>

![推荐过滤器：筛选条件、漫游屏蔽、规则备份与公开数据补全](docs/images/settings.png)

</details>

## 项目资料

- [完整使用指南](docs/guide.md)：支持的页面、正则规则、误拦截排查、兼容性和已知限制。
- [隐私说明](PRIVACY.md)：本机保存哪些数据、何时联网、如何清除。**规则备份是明文文件，请勿上传到公开 Issue。**
- [本地构建、测试与发布](docs/development.md)：开发者使用 Node.js 24 构建，加载 `dist/`。普通用户只需下载发布包。

本项目借鉴 [BiliRoaming_next](https://github.com/ltw253/BiliRoaming_next) 的首页漫游屏蔽交互，与哔哩哔哩、BiliRoaming_next 及各美化扩展均无官方关联。
