# 同类工具调研：从 BewlyBewly 到轻量过滤插件

2026-12-24 · 依据上游说明、源码目录与扩展清单做静态比较，未安装第三方扩展，也未验证商店产物。权限表示能力，不证明读过或上传过任何数据。下方源码链接固定到本次查看的提交，方便复查。

## 1. 为什么把 BewlyBewly 放在首位

[BewlyBewly](https://github.com/BewlyBewly/BewlyBewly) 的原仓库已归档。它适合用来研究「怎么逛首页」，不宜假定旧代码仍能直接适配今天的站点。查看其 [组件目录](https://github.com/BewlyBewly/BewlyBewly/tree/d42143547bf4e9cc6864f227fcbcbd396bbff25b/src/components) 后，有三处交互值得分别考虑：

| 参考点 | 解决的问题 | 对我们的意义 |
| --- | --- | --- |
| `TopBar` 里的原版 / 增强版切换 | 遇到改版、样式冲突或想用原生功能时有退路 | 把全局恢复入口设在浏览器工具栏，网页异常时仍可点击。 |
| `VideoCard`、标题及用户过滤表 | 逛推荐时经常需要调卡片密度和纠正误过滤 | 首版保留原卡片，增加密度切换、已隐藏数量和临时显示，不保存被过滤的视频记录。 |
| `Dock`、`SearchBar`、通知及历史面板 | 让首页承担更多导航任务 | 留作视觉增强版选项。首版不代管登录、消息和搜索历史；如果以后增加侧栏，先从官方页面直链做起。 |

## 2. 对照其他做法

| 项目与类型 | 上游可核对的做法 | 我们的取舍 |
| --- | --- | --- |
| [BewlyCat](https://github.com/keleus/BewlyCat/tree/6ff85ccb3b9d046888bfd600e18c4d968592aba9) · 独立扩展 | 在 BewlyBewly 基础上加入推荐前进后退、记忆倍速、独立设置页和各模块开关。 | 允许只开播放器增强，不强制换首页。默认倍速只存一个数值，首版不缓存推荐页或请求推荐接口。 |
| [Bilibili-Evolved](https://github.com/the1812/Bilibili-Evolved/tree/6d8ecb19819ee7869db5459c15ccd60370f64f41) · 用户脚本 | 功能库、独立组件、按页面显示入口，支持额外安装组件。 | 借鉴按需启停，但模块都随扩展打包，不接受远程脚本链接。 |
| [bilibili-cleaner](https://github.com/festoney8/bilibili-cleaner/tree/8c335744c92a665db54dc3a8f37a44191149abd2) · 用户脚本 | 有标题和 UP 主过滤、白名单优先、分页面设置。文档提到通用 URL 参数净化可能影响充电窗口。 | 只在用户点击时生成视频分享链接，不改全站 URL。先做字面关键词和 UID，留出临时查看误隐藏内容的入口。 |
| [bilibili-extensions](https://github.com/weafasef/bilibili-extensions/tree/3c008d0dc923159982719b8c25b90ceeedcca16b) · 三个独立扩展 | 倍速、纯净听歌、首页过滤各自可独立安装。 | 参考小功能的权限边界，但共用一个设置页、一个安装包。 |

## 3. 权限实查与约束

| 参考清单 | Chromium 发布配置摘记 |
| --- | --- |
| [BewlyBewly](https://github.com/BewlyBewly/BewlyBewly/blob/d42143547bf4e9cc6864f227fcbcbd396bbff25b/src/manifest.ts) | `storage`、`declarativeNetRequest`、`tabs`；覆盖多个子域和框架。`cookies` 位于 Firefox 条件分支，不能算进其 Chrome 版。 |
| [BewlyCat](https://github.com/keleus/BewlyCat/blob/6ff85ccb3b9d046888bfd600e18c4d968592aba9/src/manifest.ts) | 声明了 `cookies`、`scripting`、网络规则等能力，另有可选下载权限；其功能范围也更广。 |
| [首页纯净视频过滤](https://github.com/weafasef/bilibili-extensions/blob/3c008d0dc923159982719b8c25b90ceeedcca16b/bilibili-pure-video-feed/manifest.json) | API 权限只有 `storage`，内容脚本匹配 HTTPS 的 `www.bilibili.com`。 |

我们选第三种边界作为起点。**仅有一项 API 权限不等于没有网页访问能力**：内容脚本仍能处理匹配页面的 DOM。设置页不在网页中展示黑白名单，不记录浏览轨迹，不读取站点凭据。隐藏卡片可被页面观察到，也不能阻止网站已经发送的请求，因此不承诺匿名浏览。

可复核的浏览器资料：[Chrome 内容脚本](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts) · [权限声明](https://developer.chrome.com/docs/extensions/develop/concepts/declare-permissions) · [Edge 扩展移植](https://learn.microsoft.com/en-us/microsoft-edge/extensions-chromium/developer-guide/port-chrome-extension)。

## 4. 需要决定的事

- **渐进增强（建议）**：保留 B 站的导航、搜索和推荐数据，只改卡片排布和筛选；停用即可还原。不能随意重做整套首页。
- **重设计首页**：用自己的导航、搜索区和卡片布局呈现原站已加载的内容。视觉更接近 BewlyBewly，但需要额外验证键盘操作、滚动加载、卡片菜单和站点改版；不以增加账号权限为前提。

两条路线都可以独立支持倍速和分享。详细的默认值与验收示例见[首版设计](superpowers/specs/2026-12-24-desktop-extension-design.md)。
