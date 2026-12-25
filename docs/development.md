# 本地开发与发布

[返回首页](../README.md) · [使用指南](guide.md) · [隐私说明](../PRIVACY.md)

## 从源码构建

在仓库根目录使用 Node.js 24。构建后在扩展管理页加载 `dist/`。前四个命令足以构建并准备浏览器；`smoke` 使用离线模拟页面，不要求登录。联网测试只在你明确需要时运行。

```sh
npm ci --ignore-scripts
npm test
npm run build
# 尚未安装匹配的 Chromium 时运行：
npx playwright-core install chromium
npm run smoke  # 临时配置，离线样本，断言隐藏、撤销、页面复用及样式冲突等
```

### 可选：访问真实站点（不在 CI 中运行）

```sh
npm run live:pages  # 可选：热门、相关推荐、原生轮播；遇站点验证停止
npm run live   # 可选：联网访问真实未登录首页，遇到验证码停止
# 双扩展联调：仅使用自己信任的第三方扩展，传入已解压、有 manifest.json 的目录
npm run live -- "../path/to/BewlyBewly"
npm run live -- "../path/to/BewlyCat"
npm run live -- --lookup  # 可选：使用公开数据测试分区、撤销、最低等级，可另加美化扩展目录
# 无滚动补位测试，按需在 --refill 后加一个美化扩展目录
npm run live -- --refill
```

截图写入 `output/playwright/`，真实菜单截图可能包含公开的卡片信息，不要提交。`src/pages.ts` 限定页面和联动卡片，`src/backup.ts` 校验规则备份，`src/cards.ts` 适配原生卡片，`src/bewly.ts` 适配两种美化首页，`src/filter.ts` 定义匹配规则，`src/menu.ts` 负责卡片操作，`src/report.ts` 计算字段覆盖率，`src/home.ts` 处理页面更新，`src/refill.ts` 负责补位与限次，`src/metadata.ts` / `src/lookup.ts` / `src/zones.ts` 分别负责公开响应解析、请求调度和分区表。早期规划不代表已实现功能。

- [同类扩展调研](comparison.md)
- [初版规划](plans/0.1.md)

## 制作与发布安装包

1. 更新 `package.json`、`package-lock.json`、`public/manifest.json` 的版本，在 `docs/releases/版本号.md` 写好中文说明（文件名不加 `v`）。检查隐私说明和截图是否仍准确。
2. 完成构建和离线验证后运行 `python scripts/package.py`（Python 3.10+，只用标准库）。输出位于 `output/release/`。在独立浏览器配置中解压试装，检查默认设置和版本。不要把整个 `output/` 作为附件。
3. 在 GitHub Actions 的 **Package extension** 中手动选择分支运行，检查测试和打包结果。手动运行不会创建 Release。
4. 确认要发布后，在已审核的提交上创建并推送对应的 `v主.次.修订` 标签。只有推送匹配的版本标签才会自动发布。工作流先在只读任务中构建、测试、打包，随后单独上传 ZIP 和 SHA-256 校验文件到 GitHub Releases。版本不匹配、缺说明、构建目录混入额外文件或测试失败时不会发布。不要覆盖已经发布的标签。
