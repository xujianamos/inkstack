# 小程序阅读体验与分享（TOC / 字号 / 代码复制 / 浏览历史 / 朋友圈分享 / 骨架屏）设计文档

日期：2026-12-28
项目：fullstack-blog（主仓库，仅文档）+ inkstack-miniprogram（小程序独立仓库，Taro）

## 1. 背景与意图

模块 D 是 P1 的收尾。小程序已完成只读浏览、登录互动、我的内容与内容发现（模块 C）。本次全部为**小程序端改动**（不改后端、不加迁移）：文章目录 TOC、字号调节、代码块复制、浏览历史与继续阅读、分享到朋友圈、列表 / 详情骨架屏。经确认**分享海报本轮不做**（后端小程序码接口与 downloadFile 合法域名配置一并取消）；深色模式继续不做。

## 2. 范围

### 目标（全部为小程序端）

- 文章详情页：
  - 悬浮工具栏（目录 / 字号），TOC 抽屉列出 H1–H3 标题，点击滚动到对应位置
  - 字号三档（小 / 标准 / 大），本地记忆
  - 代码块右上角「复制」按钮
  - 分享到朋友圈（`useShareTimeline`，携带 slug）
  - 阅读历史记录 + 阅读进度节流保存 + 从历史页进入时恢复阅读位置
  - 初始加载骨架屏
- 浏览历史页：本地记录（最多 50 条）按最近浏览排序展示，点击进入（恢复阅读位置），支持「清空」；「我的」页登录 / 未登录状态都有入口
- 首页：`useShareTimeline` 分享小程序
- 列表页（首页 / 标签与搜索列表 / 我的收藏 / 我的点赞 / 作者主页文章列表）初始加载骨架屏
- 新增工具函数与单测、README

### 非目标

- 不做分享海报（已确认）
- 不做深色模式（已确认）
- 不做 TOC 当前章节高亮 / 滚动同步
- 不做服务端浏览历史（纯本地存储）
- 不做浏览历史单条删除（仅支持清空）
- 不改后端任何接口、不改网站端

### 反目标

- 不新增依赖；不把阅读历史发送到服务端
- 不破坏现有 MarkdownView 渲染（TOC 条目与正文标题 id 一一对应）
- 不破坏现有列表页分页 / 刷新 / 错误状态

## 3. 约束与前提

1. **TOC 抽取与锚点编号一致**：新增 `src/utils/toc.ts`，与 MarkdownView 共用 `parseMarkdown(content)`（`src/utils/markdown.ts`）。**统一编号规则**：文档中**所有** heading 块（H1–H6，含嵌套在 blockquote / list / callout 内的）按渲染文档顺序（先外层后内层）分配递增序号 `heading-0`、`heading-1`…；MarkdownView 渲染每个 heading 时带 `id={\`heading-${ordinal}\`}`，TOC 只展示 `level <= 3` 的条目并使用其原始序号作为 id。嵌套遍历顺序必须与 renderBlocks 的同步递归顺序一致。
2. **TOC 滚动定位**：不依赖 selector 版 `pageScrollTo`，用 `Taro.createSelectorQuery().select(\`#${id}\`).boundingClientRect()` 与 `.selectViewport().scrollOffset()` 计算 `scrollTop = offset.scrollTop + rect.top - 16`，再 `Taro.pageScrollTo({ scrollTop, duration: 300 })`。
3. **字号**：`src/utils/reading-prefs.ts`，storage key `inkstack_reading_prefs`；`ReadingFontSize = "small" | "normal" | "large"`，默认 `"normal"`；`getReadingFontSize()`（非法值回退 normal）、`setReadingFontSize(size)`。详情页根容器附加 `post-page--font-small|normal|large`，通过详情页 scss 覆盖 `.md-view`（当前 30px）与 `.md-inline-code`（26px）、`.md-code`（26px）字号：三档约 0.9× / 1× / 1.13×（具体数值实现者可微调，三档须明显可区分）。
4. **代码块复制**：MarkdownView 代码块右上角操作区（语言标签 + 「复制」按钮），点击 `Taro.setClipboardData({ data: block.code })`（微信自动提示「内容已复制」）；不改变代码块横向滚动行为。
5. **浏览历史**：`src/utils/reading-history.ts`，storage key `inkstack_reading_history`，上限 `MAX_READING_HISTORY = 50`：
   ```ts
   export type ReadingHistoryItem = {
     slug: string;
     title: string;
     authorName: string | null;
     readingTime: number | null;
     viewedAt: number; // ms
     scrollTop: number;
     progress: number; // 0..1
   };
   ```
   - `getReadingHistory(): ReadingHistoryItem[]`：过滤非法项（slug/title 为 string、viewedAt 为 number 等），按 `viewedAt` 倒序，截断 50。
   - `recordArticleView({ slug, title, authorName, readingTime }): ReadingHistoryItem[]`：移除同 slug 旧项，头部插入新项（`scrollTop: 0`、`progress: 0`、`viewedAt: Date.now()`），截断 50，写回并返回。**重新打开文章即重置阅读位置**。
   - `updateReadingProgress(slug, { scrollTop, progress }): void`：找到 slug 更新 `scrollTop` 与 clamp 后 `progress`（0..1），写回；找不到忽略。
   - `clearReadingHistory(): void`：`removeStorageSync`。
   - 读函数对非法 storage 值容错（非数组 → `[]`）。
6. **阅读进度记录与恢复（详情页）**：
   - post 加载成功后调用 `recordArticleView`（每篇一次）。
   - `Taro.usePageScroll` 节流（约 500ms）计算 `progress = scrollTop / Math.max(1, contentHeight - windowHeight)`：`contentHeight` 用 `Taro.createSelectorQuery().select(".post-page").boundingClientRect()`，`windowHeight` 用 `Taro.getWindowInfo().windowHeight`（或 `Taro.getSystemInfoSync().windowHeight`）；组件卸载时清理定时器并做最后一次保存。
   - 恢复：路由参数 `resume=1` 且历史中存在该 slug 且 `scrollTop > 0` 时，在 post 内容渲染完成后延迟（约 300ms）`Taro.pageScrollTo({ scrollTop, duration: 0 })`，只执行一次。
7. **浏览历史页**：`src/pages/history/index.tsx` + `index.config.ts`（标题「浏览历史」）+ `index.scss`；`Taro.useDidShow` 重新读取历史；列表项显示标题、作者名（可空）、日期（`formatDate(new Date(viewedAt).toISOString())`）、进度（`progress > 0.05` 时显示「已读 xx%」）；点击 → `Taro.navigateTo({ url: \`/pages/post/index?slug=${encodeURIComponent(slug)}&resume=1\` })`；顶部「清空」→ `Taro.showModal` 确认 → `clearReadingHistory()` 并清空列表；空状态「还没有浏览记录」。
8. **「我的」页入口**：已登录菜单卡片增加「浏览历史」行（`navigateTo("/pages/history/index")`）；未登录视图也提供「浏览历史」入口（游客视图内的一行链接/按钮），因为浏览历史不依赖登录。`src/app.config.ts` 注册 `"pages/history/index"`。
9. **分享到朋友圈**：
   - 详情页：`Taro.useShareTimeline(() => ({ title: post?.title ?? "墨栈博客", query: \`slug=${encodeURIComponent(slug)}\` }))`（与现有 `useShareAppMessage` 并存）。
   - 首页：`Taro.useShareTimeline(() => ({ title: siteTitle || "墨栈博客" }))`（siteTitle 存入 state，fetchSite 成功后设置，默认「墨栈博客」）。
10. **骨架屏**：新组件 `src/components/Skeleton/index.tsx` + `index.scss`：`export function ListSkeleton({ count = 3 }: { count?: number })` 与 `export function ArticleSkeleton()`，只用灰底色块 + CSS 动画，不引入依赖。列表页 `initialLoading` 分支渲染 `<ListSkeleton />` 替代「加载中...」文本（分页底部「加载中...」保留）；详情页 `loading` 渲染 `<ArticleSkeleton />`。
11. **测试**：toc / reading-prefs / reading-history 写单测（vitest，storage 用 mock `@tarojs/taro` 的模式，参照 `auth-storage.test.ts`）。

## 4. 方案取舍

- **TOC 与正文共用 heading 序号（已选）**：保证条目与锚点一一对应，纯前端实现；未选文字 slug 锚点（中文与重复标题复杂）。
- **selectorQuery 计算后 pageScrollTo（已选）**：兼容旧基础库；未选 `pageScrollTo({ selector })`。
- **字号用根容器 class + 样式覆盖（已选）**：不改 MarkdownView 的 rpx 体系、避免 transform 缩放导致的布局与滚动高度问题。
- **浏览历史纯本地（已选）**：无需登录与后端改动。
- **重新打开重置位置、仅历史页进入恢复（已选）**：语义清晰；未选所有入口都自动恢复（首页 / 相关文章点进去每次都跳回中间不直观）。
- **不做分享海报（已确认）**：省去后端小程序码接口与 downloadFile 合法域名前置。
- **骨架屏组件占位（已选）**：改动小、覆盖所有列表页。

## 5. 工具与组件（小程序）

### 5.1 `src/utils/toc.ts`
```ts
export type TocHeading = { id: string; level: 1 | 2 | 3; text: string };
export function extractHeadings(blocks: MdBlock[]): TocHeading[];
```
- 维护一个所有 heading 块共享的序号计数器；递归遍历 `blocks`（顺序与渲染一致：list 按 items 顺序递归；blockquote / callout 递归其 blocks），遇到 `type === "heading"` 时 `const ordinal = counter++`，`level <= 3` 时输出 `{ id: \`heading-${ordinal}\`, level, text: 拼接 inlines 文本 }`；其它块继续递归其子块。inlines 文本拼接：`text` 节点取 text，`link` 递归 children，`image` 取 alt，`break` 忽略。text 为空仍保留条目。

### 5.2 `src/utils/reading-prefs.ts`
- `export type ReadingFontSize = "small" | "normal" | "large"`；`getReadingFontSize()`；`setReadingFontSize(size)`。

### 5.3 `src/utils/reading-history.ts`
- 常量 `READING_HISTORY_KEY = "inkstack_reading_history"`、`MAX_READING_HISTORY = 50`。
- 上述 4 个函数与类型（见约束 5）。

### 5.4 MarkdownView 改动
- renderBlocks 中维护 heading 序号（闭包/模块级局部变量在每次渲染开始重置），为每个 heading 加 `id`。
- 代码块右上角操作区：语言标签 + 「复制」`Text`，点击 `Taro.setClipboardData({ data: block.code })`。

## 6. 页面改动（小程序）

### 6.1 文章详情页（`src/pages/post/index.tsx` / `index.scss`）
- 悬浮工具栏 `post-tools`：`position: fixed; right: 24px; bottom: calc(180px + env(safe-area-inset-bottom))`，竖排圆形按钮：「目录」（有 H1–H3 时显示）与「Aa」（post 已加载时显示）。
- TOC 抽屉：遮罩 + 底部半屏面板（或右侧抽屉，由实现者定），标题 + 关闭；`ScrollView` 列表按 level 缩进（h1/h2/h3 分别 0 / 24px / 48px）；点击关闭抽屉并滚动定位。
- 字号面板：点击「Aa」弹出小面板（小 / 标准 / 大，当前高亮）；选择后写入存储并更新 state；根容器 className 加 `post-page--font-${size}`。
- 阅读历史：post 加载成功后记录；`Taro.usePageScroll` 节流更新进度；`resume=1` 恢复位置；卸载清理。
- 分享：`Taro.useShareTimeline`。
- 初始加载态用 `<ArticleSkeleton />`。
- 样式：三档字号覆盖 `.md-view` / `.md-inline-code` / `.md-code` 的 font-size。

### 6.2 列表页骨架屏与首页朋友圈分享
- `src/pages/index/index.tsx`、`src/pages/posts/index.tsx`、`src/pages/bookmarks/index.tsx`、`src/pages/likes/index.tsx`、`src/pages/author/index.tsx` 的初始加载分支改为 `<ListSkeleton />`。
- 首页保存 `siteTitle` 到 state，并 `Taro.useShareTimeline`。

### 6.3 浏览历史页与「我的」入口
- `src/pages/history/index.tsx` / `index.config.ts` / `index.scss`（见约束 7）。
- `src/pages/mine/index.tsx`：已登录菜单卡片增加「浏览历史」行；未登录游客视图增加「浏览历史」入口。
- `src/app.config.ts` 注册 `"pages/history/index"`。
- 小程序 `README.md` 更新。

## 7. 验证

- 小程序：`npm test`（新增 toc / reading-prefs / reading-history 单测）、`npm run build:weapp`、`npm run smoke:runtime`。
- 主仓库：仅文档（无代码变更）。
- 微信开发者工具人工验证：详情页目录按钮（无标题文章不显示）、抽屉缩进与点击滚动定位；Aa 三档字号即时生效且重进保持；代码块复制成功；读两篇文章后历史页按最近浏览排序并显示进度，点击恢复上次滚动位置；「清空」生效；「我的」页登录 / 未登录都能进入浏览历史；详情页与首页朋友圈分享标题 / 参数正确；列表页与详情页初始加载显示骨架屏。

## 8. 留给实现者的决定

- TOC 抽屉方向（底部半屏 / 右侧抽屉）、悬浮按钮图标字符、骨架屏动画与色值。
- 字号三档具体 px 值。
- 滚动节流间隔、卸载保存方式、恢复延迟时长。
- 浏览历史进度文案格式与条目样式。
- 「我的」页未登录状态浏览历史入口样式。
- README 文案措辞。
