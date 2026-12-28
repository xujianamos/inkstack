# 后台文章表单增强（渐变封面 / 本地 Markdown 导入 / 标签可选）设计文档

日期：2026-12-28
项目：fullstack-blog（主仓库，Next.js）+ inkstack-miniprogram（小程序独立仓库，Taro，仅封面展示适配）

## 1. 背景与意图

后台新建 / 编辑文章时，封面只能上传图片或粘贴 URL（依赖 Vercel Blob），正文需要手动粘贴 Markdown，标签至少选择一个。本次改造：

1. 封面支持**渐变色**：新建文章默认随机渐变，可一键换随机或自选起始 / 结束颜色；图片上传 / URL 保留为可选封面来源。
2. 正文支持从本地选择 `.md` / `.markdown` 文件导入。
3. 标签改为非必选。

## 2. 范围

### 目标

- 封面渐变：
  - 新增 `src/lib/cover.ts`：渐变封面编码格式 `gradient:#RRGGBB,#RRGGBB`；`isGradientCover`、`parseGradientCover`、`buildGradientCover`、`gradientCss`（`linear-gradient(135deg, from, to)`）、`randomGradientColors(rng = Math.random)`（内置约 10 组配色对）、`isValidCoverValue`（空串 / 站内路径 `/` / http(s) URL / 合法渐变串）。
  - `postSchema.coverImage` 校验改用 `isValidCoverValue`，错误文案 `"封面需为渐变配色、站内路径(以 / 开头)或 http(s) URL"`。
  - 网站展示：首页文章卡片、文章详情页封面同时支持渐变（渲染 `style={{ background: gradientCss }}` 渐变色块）与图片；`generateMetadata` 的 openGraph / twitter images 忽略渐变值（仅真实图片 URL）。
  - 小程序展示：新增 `src/utils/cover.ts`（`parseCoverGradient`）；`PostCard` 与文章详情页封面遇到渐变时渲染带背景渐变的 `View`，否则保持 `Image`；`normalizeImageUrl` / `resolveImageUrl` 对 `gradient:` 串原样返回（加测试固定）。
  - 后台 `PostForm` 封面区块：顶部预览（渐变块 / 图片 / 未设置）；「随机渐变」按钮（重新随机并写入封面）；起始色 / 结束色两个 `<input type="color">`（改色即更新为渐变封面）；保留「上传封面」「移除封面」与 URL 输入作为图片封面选项。
- 本地 Markdown 导入：`PostForm` 正文标题旁加「导入 .md 文件」按钮 + 隐藏 `<input type="file" accept=".md,.markdown,text/markdown">`；读取文件文本写入正文；当前正文非空时先 `window.confirm` 确认覆盖；空文件 / 超过 2MB 提示。
- 标签可选：`postSchema.tagIds` 去掉 `.min(1)`；表单 legend 改为「标签（可选）」，无标签时提示文案改为可选项说明；创建 / 更新时空标签数组正常工作。
- 测试与文档：`src/lib/cover.test.ts`、`image-url.test.ts` 追加 normalize 渐变用例、小程序 `src/utils/cover.test.ts`；README 适当更新。

### 非目标

- 不做渐变预设主题管理 / 自定义角度 / 多色渐变
- 不改数据库结构（复用 `coverImage` 字符串字段）
- 不做多文件导入、不做拖拽上传
- 不改网站前台其它页面 / 管理后台其它功能

### 反目标

- 不破坏已有图片封面文章的校验与渲染（http(s) URL、站内 `/` 路径、空串沿用站点默认封面）
- 不把 `gradient:` 串当作图片 URL 请求（网站 Image、OG images、小程序 Image 均不得收到渐变串）

## 3. 约束与前提

1. 渐变编码：`gradient:#RRGGBB,#RRGGBB`（解析大小写不敏感，构建时输出小写）；只接受 6 位 hex（`<input type="color">` 产出 6 位）。
2. 所有封面读取点：网站首页 `PostCard`、文章详情页、`generateMetadata`；API 序列化 `normalizeImageUrl` 对渐变串原样返回（当前行为已是返回非 URL 原串，加测试固定）；小程序 `PostCard`、`pages/post`。
3. 渐变展示样式：`linear-gradient(135deg, from, to)`；网站首页卡片高度保持 `h-48`（渐变色块同尺寸、保留 hover 缩放过渡）；详情页封面渐变色块高度约 `h-64 md:h-80`，圆角与现有图片容器一致；小程序 PostCard 用同 `.post-card-cover` 高度的 `View`，详情页封面用约 360px 高度的 `View`。
4. 新建文章默认 `coverImage = buildGradientCover(randomGradientColors())`；编辑已有文章时保留原值，渐变控件初始颜色从现有渐变解析，否则随机（只有用户点击随机或改色时才替换当前封面，避免误覆盖图片封面）；「移除封面」置空后提交沿用站点默认封面逻辑。
5. md 导入：仅前端 `file.text()` 读取，不上传；> 2MB 提示「Markdown 文件不能超过 2MB」；空内容提示「文件内容为空」；读取失败提示「读取文件失败，请重试」；覆盖前确认；导入后重置 input 的 value 以便重复选择同一文件。
6. 标签非必选：只移除 `postSchema.tagIds` 的 `.min(1, "至少选择一个标签")` 与表单文案；`tags: { create: [] }` 在 Prisma 中为无操作。

## 4. 方案取舍

- **复用 `coverImage` 字符串编码渐变（已选）**：无迁移、向后兼容、API 自动透传；未选新增字段（迁移 + 所有读取方改字段）。
- **两色 135° 线性渐变 + 预设配色池随机（已选）**：视觉协调且可单测（注入 rng）；未选完全随机 HSL（可能难看）或任意 CSS 输入（注入风险）。
- **图片上传保留为可选（已选）**：兼容现有文章与需要图片封面的场景；未选移除图片上传（破坏现有功能）。
- **md 导入纯前端（已选）**：无需后端接口。

## 5. 验证

- 主仓库：`npm test`（cover 工具：编码 / 解析 / 非法值、css、随机配色在池内、`isValidCoverValue` 各类输入；`normalizeImageUrl` 渐变原样；既有测试全部通过）、`npx tsc --noEmit`、`npm run build`。
- 小程序：`npm test`（`parseCoverGradient` 合法 / 非法）、`npm run build:weapp`、`npm run smoke:runtime`。
- 人工（后台 + 网站 + 小程序）：新建文章封面默认随机渐变，可换随机、可改起止颜色，预览实时更新；上传图片与 URL 仍可用；导入本地 md（正常 / 取消覆盖 / 超 2MB / 空文件）；不选标签可成功创建并编辑；网站首页与详情渐变封面正常、OG 不含 gradient；小程序卡片与详情渐变正常；老图片封面文章显示不变。

## 6. 留给实现者的决定

- 预设配色池颜色值、渐变控件布局与文案、md 导入按钮样式、渐变封面高度 / 圆角细节、错误文案微调、README 措辞。
