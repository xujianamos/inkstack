# 小程序阅读体验与分享 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为小程序文章详情页新增 TOC 目录、字号调节、代码块复制、浏览历史与继续阅读、分享到朋友圈、骨架屏（全部小程序端改动，无后端改动）。

**Architecture:** `inkstack-miniprogram` 新增纯本地工具 `toc.ts`（与 MarkdownView 共用 heading 编号）、`reading-prefs.ts`、`reading-history.ts`；MarkdownView 增加 heading `id` 与代码块复制按钮；新增 `Skeleton` 组件并接入列表页与详情页；详情页加悬浮工具栏 / TOC 抽屉 / 字号面板 / 阅读进度记录与恢复 / `useShareTimeline`；新增浏览历史页与「我的」入口。主仓库只有文档提交。

**Tech Stack:** Taro 4 + React + TypeScript、vitest。

**Spec:** `docs/superpowers/specs/2026-12-28-miniprogram-reading-design.md`

## Global Constraints

- 主仓库 `fullstack-blog/`（当前分支 `feat/miniprogram-reading`）只提交文档；实现全部在 `../inkstack-miniprogram/`（分支 `feat/miniprogram`）。主仓库无代码改动、无需跑测试。
- 不新增依赖；不调用后端接口；浏览历史与字号偏好只存本地 storage。
- TOC 编号规则：文档中**所有** heading 块（H1–H6，含 blockquote / list / callout 嵌套块内，先外层后内层）按渲染顺序递增分配 `heading-0`、`heading-1`…；MarkdownView 为每个 heading 渲染 `id`，`extractHeadings` 只返回 `level <= 3` 的条目并保留原始序号 id。
- storage key：`inkstack_reading_prefs`（字号，默认 `normal`）、`inkstack_reading_history`（阅读历史，最多 50 条）。所有读函数对非法存储值容错。
- 重新打开文章重置阅读位置（`scrollTop: 0`、`progress: 0`）；只有从历史页带 `resume=1` 进入时才恢复旧滚动位置（先读取旧条目再 `recordArticleView`）。
- 小程序端：列表页 `initialLoading` 显示 `<ListSkeleton />`（分页底部「加载中...」保留）；详情页 `loading` 显示 `<ArticleSkeleton />`。
- 每个任务只 `git add` 列出的文件，禁止 `git add -A`；commit message 以 `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>` 结尾。
- 小程序仓库开工前仍有未提交的无关文件（`babel.config.js`、`config/index.ts`、`project.config.json`、`src/pages/mine/index.config.ts`、`src/pages/mine/index.scss`、`design/`、`docs/`），不要动它们。

## Review Focus

- TOC 抽取：所有 heading 占序号（含 H4–H6 与嵌套块内），只输出 H1–H3，嵌套顺序与渲染一致；inlines 文本拼接包含 link 子文本与 image alt（Task 1 测试）。
- 阅读历史：同 slug 重开置顶并重置 `scrollTop` / `progress`；`updateReadingProgress` 不新增条目、progress clamp 到 0..1；超过 50 条截断（Task 1 测试）。
- 字号偏好：非法存储值回退 `"normal"`；三档可写入读取（Task 1 测试）。
- MarkdownView heading id 与 `extractHeadings` 序号一致（Task 2 约定 + Task 4 使用；无组件测试设施，靠构建与人工验证）。
- 列表页初始加载显示骨架屏且既有错误 / 空状态 / 分页逻辑不变（Task 3 改动范围限定在 `initialLoading` 分支）。

---

### Task 1: 阅读工具函数（TOC / 字号偏好 / 阅读历史）

以下任务的工作目录为 `../inkstack-miniprogram`。

**Files:**
- Create: `src/utils/toc.ts`
- Create: `src/utils/toc.test.ts`
- Create: `src/utils/reading-prefs.ts`
- Create: `src/utils/reading-prefs.test.ts`
- Create: `src/utils/reading-history.ts`
- Create: `src/utils/reading-history.test.ts`

**Interfaces:**
- Consumes: `MdBlock`、`MdInline`、`parseMarkdown`（`./markdown`）；`Taro` storage。
- Produces:
  - `toc.ts`：`export type TocHeading = { id: string; level: 1 | 2 | 3; text: string }`；`export function extractHeadings(blocks: MdBlock[]): TocHeading[]`
  - `reading-prefs.ts`：`export type ReadingFontSize = "small" | "normal" | "large"`；`export const READING_PREFS_KEY = "inkstack_reading_prefs"`；`export function getReadingFontSize(): ReadingFontSize`；`export function setReadingFontSize(size: ReadingFontSize): void`
  - `reading-history.ts`：`export type ReadingHistoryItem = { slug: string; title: string; authorName: string | null; readingTime: number | null; viewedAt: number; scrollTop: number; progress: number }`；`export const READING_HISTORY_KEY = "inkstack_reading_history"`；`export const MAX_READING_HISTORY = 50`；`export function getReadingHistory(): ReadingHistoryItem[]`；`export function recordArticleView(input: { slug: string; title: string; authorName: string | null; readingTime: number | null }): ReadingHistoryItem[]`；`export function updateReadingProgress(slug: string, progress: { scrollTop: number; progress: number }): void`；`export function clearReadingHistory(): void`

- [ ] **Step 1: Write failing tests**

创建 `src/utils/toc.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import type { MdBlock, MdInline } from "./markdown";
import { parseMarkdown } from "./markdown";
import { extractHeadings } from "./toc";

const text = (value: string): MdInline => ({
  type: "text",
  text: value,
  bold: false,
  italic: false,
  strike: false,
  code: false,
});

describe("extractHeadings", () => {
  it("numbers all headings in document order and only returns h1-h3", () => {
    const blocks: MdBlock[] = [
      { type: "heading", level: 1, inlines: [text("一级")] },
      { type: "paragraph", inlines: [text("正文")] },
      { type: "heading", level: 2, inlines: [text("二级")] },
      { type: "heading", level: 4, inlines: [text("四级")] },
      { type: "heading", level: 3, inlines: [text("三级")] },
    ];
    expect(extractHeadings(blocks)).toEqual([
      { id: "heading-0", level: 1, text: "一级" },
      { id: "heading-1", level: 2, text: "二级" },
      { id: "heading-3", level: 3, text: "三级" },
    ]);
  });

  it("walks nested blockquote, callout and list blocks in render order", () => {
    const blocks: MdBlock[] = [
      { type: "heading", level: 1, inlines: [text("开头")] },
      { type: "blockquote", blocks: [{ type: "heading", level: 2, inlines: [text("引用")] }] },
      {
        type: "callout",
        variant: "info",
        blocks: [{ type: "heading", level: 3, inlines: [text("提示")] }],
      },
      {
        type: "list",
        ordered: false,
        items: [[{ type: "heading", level: 2, inlines: [text("列表")] }]],
      },
      { type: "heading", level: 4, inlines: [text("四级")] },
    ];
    expect(extractHeadings(blocks).map((h) => `${h.id}:${h.level}:${h.text}`)).toEqual([
      "heading-0:1:开头",
      "heading-1:2:引用",
      "heading-2:3:提示",
      "heading-3:2:列表",
    ]);
  });

  it("joins inline text, link children and image alt", () => {
    const blocks: MdBlock[] = [
      {
        type: "heading",
        level: 2,
        inlines: [
          text("看"),
          { type: "link", href: "/blog/a", children: [text("文档")] },
          { type: "image", src: "/a.png", alt: "图", title: "" },
        ],
      },
    ];
    expect(extractHeadings(blocks)).toEqual([{ id: "heading-0", level: 2, text: "看文档图" }]);
  });

  it("reads headings parsed from markdown", () => {
    const headings = extractHeadings(parseMarkdown("# 标题\n\n正文\n\n## 小节\n\n### 细节\n"));
    expect(headings.map((h) => `${h.id}:${h.text}`)).toEqual([
      "heading-0:标题",
      "heading-1:小节",
      "heading-2:细节",
    ]);
  });
});
```

创建 `src/utils/reading-prefs.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@tarojs/taro", () => ({
  default: {
    getStorageSync: (key: string) => (storage.has(key) ? storage.get(key) : ""),
    setStorageSync: (key: string, value: unknown) => {
      storage.set(key, value);
    },
    removeStorageSync: (key: string) => {
      storage.delete(key);
    },
  },
}));

import { READING_PREFS_KEY, getReadingFontSize, setReadingFontSize } from "./reading-prefs";

beforeEach(() => {
  storage.clear();
});

describe("reading prefs", () => {
  it("defaults to normal and rejects invalid stored values", () => {
    expect(getReadingFontSize()).toBe("normal");
    storage.set(READING_PREFS_KEY, "huge");
    expect(getReadingFontSize()).toBe("normal");
  });

  it("stores valid font sizes", () => {
    setReadingFontSize("large");
    expect(getReadingFontSize()).toBe("large");
    expect(storage.get(READING_PREFS_KEY)).toBe("large");
    setReadingFontSize("small");
    expect(getReadingFontSize()).toBe("small");
  });
});
```

创建 `src/utils/reading-history.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@tarojs/taro", () => ({
  default: {
    getStorageSync: (key: string) => (storage.has(key) ? storage.get(key) : ""),
    setStorageSync: (key: string, value: unknown) => {
      storage.set(key, value);
    },
    removeStorageSync: (key: string) => {
      storage.delete(key);
    },
  },
}));

import {
  READING_HISTORY_KEY,
  clearReadingHistory,
  getReadingHistory,
  recordArticleView,
  updateReadingProgress,
} from "./reading-history";

const base = { authorName: "陈博", readingTime: 8 };

beforeEach(() => {
  storage.clear();
});

describe("reading history", () => {
  it("returns an empty history for invalid storage", () => {
    expect(getReadingHistory()).toEqual([]);
    storage.set(READING_HISTORY_KEY, "not-an-array");
    expect(getReadingHistory()).toEqual([]);
    storage.set(READING_HISTORY_KEY, [{ slug: 1 }, "x"]);
    expect(getReadingHistory()).toEqual([]);
  });

  it("records newest first, dedupes, resets progress and caps at 50", () => {
    recordArticleView({ slug: "a", title: "A", ...base });
    recordArticleView({ slug: "b", title: "B", ...base });
    updateReadingProgress("a", { scrollTop: 300, progress: 0.4 });
    let history = getReadingHistory();
    expect(history.map((item) => item.slug)).toEqual(["b", "a"]);
    expect(history[1]).toMatchObject({ scrollTop: 300, progress: 0.4 });

    history = recordArticleView({ slug: "a", title: "A2", ...base });
    expect(history.map((item) => item.slug)).toEqual(["a", "b"]);
    expect(history[0]).toMatchObject({ title: "A2", scrollTop: 0, progress: 0 });

    for (let i = 0; i < 60; i += 1) {
      recordArticleView({ slug: `s${i}`, title: `T${i}`, ...base });
    }
    const capped = getReadingHistory();
    expect(capped).toHaveLength(50);
    expect(capped[0].slug).toBe("s59");
  });

  it("updates progress with clamping and ignores unknown slugs", () => {
    recordArticleView({ slug: "a", title: "A", ...base });
    updateReadingProgress("a", { scrollTop: 100, progress: 2 });
    expect(getReadingHistory()[0].progress).toBe(1);
    updateReadingProgress("a", { scrollTop: 50, progress: -1 });
    expect(getReadingHistory()[0].progress).toBe(0);
    updateReadingProgress("missing", { scrollTop: 50, progress: 0.2 });
    expect(getReadingHistory()).toHaveLength(1);
  });

  it("clears history", () => {
    recordArticleView({ slug: "a", title: "A", ...base });
    clearReadingHistory();
    expect(getReadingHistory()).toEqual([]);
    expect(storage.has(READING_HISTORY_KEY)).toBe(false);
  });
});
```

Run: `npx vitest run src/utils/toc.test.ts src/utils/reading-prefs.test.ts src/utils/reading-history.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 2: Implement `src/utils/toc.ts`**

- `inlineText(inlines)`：`text` 取 `text`；`link` 递归 `children`；`image` 取 `alt`；`break` 忽略；拼接。
- `extractHeadings(blocks)`：`headings: TocHeading[] = []`、`let ordinal = 0`；内部 `visit(list: MdBlock[])` 按顺序遍历：
  - `heading`：`const current = ordinal++`；若 `block.level <= 3` 则 push `{ id: \`heading-${current}\`, level: block.level, text: inlineText(block.inlines).trim() }`（level 断言为 1|2|3）；
  - `blockquote` / `callout`：`visit(block.blocks)`；
  - `list`：按 `block.items` 顺序对每项（`MdBlock[]`）`visit(item)`；
  - 其它忽略。

- [ ] **Step 3: Implement `src/utils/reading-prefs.ts`**

- `getReadingFontSize`：读 storage，值只接受 `"small" | "normal" | "large"`，否则 `"normal"`。
- `setReadingFontSize`：合法值写入 storage（非法值忽略）。

- [ ] **Step 4: Implement `src/utils/reading-history.ts`**

- `isReadingHistoryItem`：`slug`/`title` 为 string，`viewedAt` 为 number（其余字段宽松）。
- `getReadingHistory`：非数组 → `[]`；过滤非法项；按 `viewedAt` 倒序（`sort((a,b) => b.viewedAt - a.viewedAt)`，等值保持原顺序）；截断 50。
- `recordArticleView(input)`：读当前历史；`{ ...input, viewedAt: Date.now(), scrollTop: 0, progress: 0 }` 置于头部并移除同 slug 旧项；截断 50；写回并返回。
- `updateReadingProgress(slug, { scrollTop, progress })`：读历史；找不到 slug 直接返回；找到则更新 `scrollTop` 与 `Math.min(1, Math.max(0, progress))`；写回。
- `clearReadingHistory`：`Taro.removeStorageSync(READING_HISTORY_KEY)`。

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run src/utils/toc.test.ts src/utils/reading-prefs.test.ts src/utils/reading-history.test.ts`
Expected: PASS。

- [ ] **Step 6: Commit**（在小程序仓库）

```bash
git add src/utils/toc.ts src/utils/toc.test.ts src/utils/reading-prefs.ts src/utils/reading-prefs.test.ts src/utils/reading-history.ts src/utils/reading-history.test.ts
git commit -m "feat: add toc, reading prefs and reading history utils" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 2: MarkdownView 标题锚点与代码块复制

**Files:**
- Modify: `src/components/MarkdownView/index.tsx`
- Modify: `src/components/MarkdownView/index.scss`

**Interfaces:**
- Consumes: `Taro.setClipboardData`；`highlightCode`（已有）。
- Produces: 每个 heading 渲染 `id="heading-<ordinal>"`（序号规则与 Task 1 `extractHeadings` 完全一致）；代码块右上角「复制」按钮。

- [ ] **Step 1: Add heading ids**

在 `MarkdownView` 组件函数体内、`renderBlocks` 定义之前声明 `let headingOrdinal = 0;`（每次渲染重置）。`case "heading":` 开头：

```tsx
const headingId = `heading-${headingOrdinal++}`;
```

- 带图片的 heading `<View key={key} id={headingId} className={headingClass}>`
- 普通 heading `<Text key={key} id={headingId} className={headingClass}>`

注意：`renderBlocks` 对 blockquote / callout / list 的递归渲染在 JSX 构建阶段同步执行，序号按渲染顺序递增，与 `extractHeadings` 的 `visit` 顺序一致（先外层后内层、list 按 items 顺序）。

- [ ] **Step 2: Add code copy button**

`case "code":` 的渲染改为在 `md-code-wrap` 内加操作区（语言标签 + 复制）：

```tsx
case "code": {
  const segments = highlightCode(block.code, block.language);
  return (
    <View key={key} className="md-code-wrap">
      <View className="md-code-actions">
        {block.language && block.language !== "text" ? (
          <Text className="md-code-lang">{block.language}</Text>
        ) : null}
        <Text
          className="md-code-copy"
          onClick={() => Taro.setClipboardData({ data: block.code })}
        >
          复制
        </Text>
      </View>
      <ScrollView scrollX className="md-code-block">
        <Text className="md-code">
          {segments.map((segment, segIndex) => (
            <Text key={segIndex} className={segment.className}>
              {segment.text}
            </Text>
          ))}
        </Text>
      </ScrollView>
    </View>
  );
}
```

- [ ] **Step 3: Update styles**

`src/components/MarkdownView/index.scss`：
- `.md-code-lang` 去掉 `position: absolute; top: 8px; right: 16px;`，改为普通行内元素（`font-size: 22px; color: #9ca3af; margin-right: 16px;`）。
- 新增：

```scss
.md-code-actions {
  position: absolute;
  top: 8px;
  right: 16px;
  z-index: 1;
  display: flex;
  flex-direction: row;
  align-items: center;
}

.md-code-copy {
  padding: 4px 14px;
  font-size: 22px;
  color: #c9d1d9;
  background-color: rgba(255, 255, 255, 0.12);
  border-radius: 8px;
}
```

- [ ] **Step 4: Verify build**

Run（小程序仓库）：`npm test && npm run build:weapp && npm run smoke:runtime`
Expected: 测试 PASS、构建成功、`APP_LOADED_OK`。

- [ ] **Step 5: Commit**（在小程序仓库）

```bash
git add src/components/MarkdownView/index.tsx src/components/MarkdownView/index.scss
git commit -m "feat: add heading anchors and code copy to markdown view" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 3: 骨架屏组件、列表页接入与首页朋友圈分享

**Files:**
- Create: `src/components/Skeleton/index.tsx`
- Create: `src/components/Skeleton/index.scss`
- Modify: `src/pages/index/index.tsx`
- Modify: `src/pages/posts/index.tsx`
- Modify: `src/pages/bookmarks/index.tsx`
- Modify: `src/pages/likes/index.tsx`
- Modify: `src/pages/author/index.tsx`

**Interfaces:**
- Consumes: Taro `View` / `Text`；`fetchSite`（首页已有）。
- Produces: `export function ListSkeleton({ count = 3 }: { count?: number })`；`export function ArticleSkeleton()`。

- [ ] **Step 1: Create `src/components/Skeleton/index.tsx`**

```tsx
import { View } from "@tarojs/components";
import "./index.scss";

export function ListSkeleton({ count = 3 }: { count?: number }) {
  return (
    <View className="skeleton-list">
      {Array.from({ length: count }, (_, index) => (
        <View key={index} className="skeleton-card">
          <View className="skeleton-block skeleton-cover" />
          <View className="skeleton-body">
            <View className="skeleton-block skeleton-line skeleton-line--title" />
            <View className="skeleton-block skeleton-line" />
            <View className="skeleton-block skeleton-line skeleton-line--short" />
          </View>
        </View>
      ))}
    </View>
  );
}

export function ArticleSkeleton() {
  return (
    <View className="skeleton-article">
      <View className="skeleton-block skeleton-line skeleton-line--title-lg" />
      <View className="skeleton-block skeleton-line skeleton-line--short" />
      <View className="skeleton-block skeleton-line" />
      <View className="skeleton-block skeleton-line" />
      <View className="skeleton-block skeleton-line skeleton-line--short" />
    </View>
  );
}
```

- [ ] **Step 2: Create `src/components/Skeleton/index.scss`**

```scss
.skeleton-block {
  background-color: #e5e7eb;
  border-radius: 8px;
  animation: skeleton-pulse 1.4s ease-in-out infinite;
}

@keyframes skeleton-pulse {
  0% {
    opacity: 1;
  }
  50% {
    opacity: 0.5;
  }
  100% {
    opacity: 1;
  }
}

.skeleton-card {
  margin-bottom: 24px;
  border-radius: 20px;
  overflow: hidden;
  background-color: #ffffff;
}

.skeleton-cover {
  width: 100%;
  height: 280px;
  border-radius: 0;
}

.skeleton-body {
  padding: 24px 28px 28px;
}

.skeleton-line {
  width: 100%;
  height: 28px;
  margin-bottom: 16px;
}

.skeleton-line--title {
  width: 75%;
  height: 34px;
}

.skeleton-line--title-lg {
  width: 85%;
  height: 44px;
  margin-bottom: 28px;
}

.skeleton-line--short {
  width: 45%;
  margin-bottom: 0;
}

.skeleton-article {
  padding: 24px 0 60px;
}
```

- [ ] **Step 3: Wire into list pages**

在以下页面的 `initialLoading` 分支把「加载中...」文本换成 `<ListSkeleton />`（import `{ ListSkeleton } from "@/components/Skeleton";`）：
- `src/pages/index/index.tsx`：`{initialLoading ? <ListSkeleton /> : null}`（原 `<View className="home-state">加载中...</View>`）
- `src/pages/posts/index.tsx`：`{initialLoading ? <ListSkeleton /> : null}`（原 `<View className="posts-state">加载中...</View>`）
- `src/pages/bookmarks/index.tsx`：内层 `BookmarksList` 的 `initialLoading` 分支
- `src/pages/likes/index.tsx`：内层 `LikesList` 的 `initialLoading` 分支
- `src/pages/author/index.tsx`：内层 `AuthorPosts` 的 `initialLoading` 分支

分页底部「加载中...」、错误 + 重试、空状态保持不变。

- [ ] **Step 4: Home page share timeline + site title state**

`src/pages/index/index.tsx`：
- `const [siteTitle, setSiteTitle] = useState("墨栈博客");`
- `fetchSite().then((site) => { if (site.siteTitle) { setSiteTitle(site.siteTitle); Taro.setNavigationBarTitle({ title: site.siteTitle }); } })`
- 增加：

```tsx
Taro.useShareTimeline(() => ({ title: siteTitle }));
```

- [ ] **Step 5: Verify**

Run（小程序仓库）：`npm test && npm run build:weapp && npm run smoke:runtime`
Expected: 测试 PASS、构建成功、`APP_LOADED_OK`。

- [ ] **Step 6: Commit**（在小程序仓库）

```bash
git add src/components/Skeleton src/pages/index/index.tsx src/pages/posts/index.tsx src/pages/bookmarks/index.tsx src/pages/likes/index.tsx src/pages/author/index.tsx
git commit -m "feat: add list and article skeletons and home timeline share" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 4: 详情页阅读体验（TOC / 字号 / 历史与恢复 / 朋友圈分享 / 骨架屏）

**Files:**
- Modify: `src/pages/post/index.tsx`
- Modify: `src/pages/post/index.scss`

**Interfaces:**
- Consumes: `extractHeadings`（Task 1）；`parseMarkdown`（`@/utils/markdown`）；`getReadingFontSize` / `setReadingFontSize`（Task 1）；`getReadingHistory` / `recordArticleView` / `updateReadingProgress`（Task 1）；`ArticleSkeleton`（Task 3）；`Taro.usePageScroll` / `Taro.useShareTimeline`。
- Produces: 详情页悬浮工具栏、TOC 抽屉、字号面板、字号档位样式、阅读进度记录与 `resume=1` 恢复、朋友圈分享、初始骨架屏。

- [ ] **Step 1: State / refs / memo**

在 `PostPage` 中：
- 读取路由参数：`const { slug: rawSlug, resume: rawResume } = useRouter().params;` `const resume = decodeParam(rawResume) === "1";`
- 新增 state：`tocOpen`、`fontPanelOpen`、`fontSize`（初始 `getReadingFontSize()`）、`resumeScrollTop`（`useState(0)`）、`headings` 用 `useMemo(() => (post ? extractHeadings(parseMarkdown(post.content)) : []), [post?.content])`（`post` 为依赖时用 `post ? extractHeadings(parseMarkdown(post.content)) : []`，依赖 `[post]`）。
- refs：`resumedRef = useRef(false)`、`scrollTopRef = useRef(0)`、`saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)`、`contentHeightRef = useRef(0)`。

- [ ] **Step 2: Record history & resume (在 `load` 成功分支)**

`load` 中 `const data = await fetchPost(slug);` 之后：

```ts
const previous = getReadingHistory().find((item) => item.slug === data.slug);
const nextResumeScrollTop = resume ? previous?.scrollTop ?? 0 : 0;
setResumeScrollTop(nextResumeScrollTop);
recordArticleView({
  slug: data.slug,
  title: data.title,
  authorName: data.author.name,
  readingTime: data.readingTime,
});
setPost(data);
```

（注意顺序：**先读旧位置，再 `recordArticleView`**，否则旧 scrollTop 会被重置为 0。）

`load` 的依赖数组加入 `resume`。

恢复滚动（在组件中新增）：

```ts
useEffect(() => {
  if (!post || resumeScrollTop <= 0 || resumedRef.current) return;
  resumedRef.current = true;
  const timer = setTimeout(() => {
    Taro.pageScrollTo({ scrollTop: resumeScrollTop, duration: 0 });
  }, 300);
  return () => clearTimeout(timer);
}, [post, resumeScrollTop]);
```

- [ ] **Step 3: Progress tracking**

- 测量内容高度：`const measureContentHeight = useCallback(() => { Taro.createSelectorQuery().select(".post-page").boundingClientRect().exec((results) => { const rect = Array.isArray(results) ? results[0] : results; if (rect && typeof rect.height === "number") contentHeightRef.current = rect.height; }); }, []);`；`useEffect(() => { if (post) measureContentHeight(); }, [post, measureContentHeight]);`。
- 保存进度：

```ts
const saveProgress = useCallback(() => {
  if (!slug) return;
  const windowHeight = Taro.getWindowInfo().windowHeight;
  const maxScroll = Math.max(1, contentHeightRef.current - windowHeight);
  updateReadingProgress(slug, {
    scrollTop: scrollTopRef.current,
    progress: scrollTopRef.current / maxScroll,
  });
}, [slug]);
```

（若 `Taro.getWindowInfo` 类型/运行时不可用，回退 `Taro.getSystemInfoSync().windowHeight`。）

- 滚动节流：

```ts
Taro.usePageScroll((res) => {
  scrollTopRef.current = res.scrollTop;
  if (saveTimerRef.current) return;
  saveTimerRef.current = setTimeout(() => {
    saveTimerRef.current = null;
    saveProgress();
  }, 500);
});
```

- 卸载清理并做最后一次保存：

```ts
useEffect(() => {
  return () => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveProgress();
  };
}, [saveProgress]);
```

- [ ] **Step 4: TOC scroll & share timeline**

- `scrollToHeading`：

```ts
const scrollToHeading = useCallback((id: string) => {
  Taro.createSelectorQuery()
    .select(`#${id}`)
    .boundingClientRect()
    .selectViewport()
    .scrollOffset()
    .exec((results) => {
      const rect = results?.[0] as { top?: number } | undefined;
      const offset = results?.[1] as { scrollTop?: number } | undefined;
      if (!rect || typeof rect.top !== "number" || !offset || typeof offset.scrollTop !== "number") return;
      Taro.pageScrollTo({
        scrollTop: offset.scrollTop + rect.top - 16,
        duration: 300,
      });
    });
}, []);
```

- 分享到朋友圈（与 `useShareAppMessage` 并列）：

```ts
Taro.useShareTimeline(() => ({
  title: post?.title ?? "墨栈博客",
  query: `slug=${encodeURIComponent(slug)}`,
}));
```

- [ ] **Step 5: Render changes in `src/pages/post/index.tsx`**

- import：`ArticleSkeleton`、`extractHeadings`、`parseMarkdown`、`getReadingFontSize` / `setReadingFontSize`、`getReadingHistory` / `recordArticleView` / `updateReadingProgress`；`ScrollView` 加入 `@tarojs/components` import。
- 根容器：`<View className={\`post-page post-page--font-${fontSize}\`}>`。
- 加载态：`{loading ? <ArticleSkeleton /> : null}`（替换原 `<View className="post-state">加载中...</View>`；404 与错误态不变）。
- 在 `!loading && post` 的 Fragment 内：
  - `post-article` 之后、`RelatedPosts` 之前放悬浮工具栏：

```tsx
<View className="post-tools">
  {headings.length > 0 ? (
    <View className="post-tool-btn" onClick={() => setTocOpen(true)}>
      <Text className="post-tool-text">目录</Text>
    </View>
  ) : null}
  <View className="post-tool-btn" onClick={() => setFontPanelOpen((prev) => !prev)}>
    <Text className="post-tool-text">Aa</Text>
  </View>
</View>
```

  - 在 `post-action-bar` 之后、Fragment 内放 TOC 遮罩与字号面板：

```tsx
{tocOpen ? (
  <View className="toc-mask" onClick={() => setTocOpen(false)}>
    <View className="toc-panel" onClick={(e) => e.stopPropagation()}>
      <View className="toc-head">
        <Text className="toc-title">目录</Text>
        <Text className="toc-close" onClick={() => setTocOpen(false)}>
          ✕
        </Text>
      </View>
      <ScrollView scrollY className="toc-list">
        {headings.map((heading) => (
          <Text
            key={heading.id}
            className={`toc-item toc-item--h${heading.level}`}
            onClick={() => {
              setTocOpen(false);
              scrollToHeading(heading.id);
            }}
          >
            {heading.text}
          </Text>
        ))}
      </ScrollView>
    </View>
  </View>
) : null}

{fontPanelOpen ? (
  <View className="font-panel">
    {(
      [
        { key: "small", label: "小" },
        { key: "normal", label: "标准" },
        { key: "large", label: "大" },
      ] as const
    ).map((item) => (
      <Text
        key={item.key}
        className={`font-option${fontSize === item.key ? " font-option--active" : ""}`}
        onClick={() => {
          setReadingFontSize(item.key);
          setFontSize(item.key);
          setFontPanelOpen(false);
        }}
      >
        {item.label}
      </Text>
    ))}
  </View>
) : null}
```

- [ ] **Step 6: Styles in `src/pages/post/index.scss`**

新增（结构 / 色值可微调，保持现有白色卡片风格）：

```scss
.post-page--font-small .md-view {
  font-size: 27px;
}

.post-page--font-small .md-inline-code,
.post-page--font-small .md-code {
  font-size: 23px;
}

.post-page--font-large .md-view {
  font-size: 34px;
}

.post-page--font-large .md-inline-code,
.post-page--font-large .md-code {
  font-size: 29px;
}

.post-tools {
  position: fixed;
  right: 24px;
  bottom: calc(180px + env(safe-area-inset-bottom));
  z-index: 20;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.post-tool-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 88px;
  height: 88px;
  margin-top: 16px;
  border-radius: 999px;
  background-color: #ffffff;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
}

.post-tool-text {
  font-size: 26px;
  color: #374151;
}

.toc-mask {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 100;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  background-color: rgba(15, 23, 42, 0.5);
}

.toc-panel {
  max-height: 70vh;
  padding: 32px 28px calc(32px + env(safe-area-inset-bottom));
  border-radius: 28px 28px 0 0;
  background-color: #ffffff;
  box-sizing: border-box;
}

.toc-head {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}

.toc-title {
  font-size: 32px;
  font-weight: 600;
  color: #111827;
}

.toc-close {
  padding: 8px;
  font-size: 32px;
  color: #9ca3af;
}

.toc-list {
  max-height: 55vh;
}

.toc-item {
  display: block;
  padding: 16px 0;
  font-size: 28px;
  color: #374151;
  border-bottom: 1px solid #f1f5f9;
}

.toc-item--h2 {
  padding-left: 24px;
}

.toc-item--h3 {
  padding-left: 48px;
  font-size: 26px;
  color: #6b7280;
}

.font-panel {
  position: fixed;
  right: 24px;
  bottom: calc(290px + env(safe-area-inset-bottom));
  z-index: 30;
  display: flex;
  flex-direction: row;
  padding: 12px;
  border-radius: 999px;
  background-color: #ffffff;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
}

.font-option {
  padding: 12px 24px;
  font-size: 26px;
  color: #6b7280;
  border-radius: 999px;
}

.font-option--active {
  color: #ffffff;
  background-color: #1f6feb;
}
```

- [ ] **Step 7: Verify**

Run（小程序仓库）：`npm test && npm run build:weapp && npm run smoke:runtime`
Expected: 测试 PASS、构建成功、`APP_LOADED_OK`。

- [ ] **Step 8: Commit**（在小程序仓库）

```bash
git add src/pages/post/index.tsx src/pages/post/index.scss
git commit -m "feat: add reading tools, history tracking and timeline share to post page" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 5: 浏览历史页、「我的」入口与文档

**Files:**
- Create: `src/pages/history/index.tsx`
- Create: `src/pages/history/index.config.ts`
- Create: `src/pages/history/index.scss`
- Modify: `src/pages/mine/index.tsx`
- Modify: `src/app.config.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: `getReadingHistory` / `clearReadingHistory`（Task 1）；`formatDate`；`Taro.useDidShow`。
- Produces: 浏览历史页（本地列表 / 清空 / 继续阅读跳转 `resume=1`）；「我的」页入口；页面注册。

- [ ] **Step 1: Create the history page**

`src/pages/history/index.config.ts`：

```ts
export default definePageConfig({
  navigationBarTitleText: "浏览历史",
});
```

`src/pages/history/index.tsx`：

```tsx
import { useCallback, useState } from "react";
import { Text, View } from "@tarojs/components";
import Taro from "@tarojs/taro";
import type { ReadingHistoryItem } from "@/utils/reading-history";
import { clearReadingHistory, getReadingHistory } from "@/utils/reading-history";
import { formatDate } from "@/utils/format";
import "./index.scss";

export default function HistoryPage() {
  const [items, setItems] = useState<ReadingHistoryItem[]>([]);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(() => {
    setItems(getReadingHistory());
    setLoaded(true);
  }, []);

  Taro.useDidShow(() => {
    reload();
  });

  const handleClear = async () => {
    const res = await Taro.showModal({
      title: "清空浏览历史",
      content: "确定清空全部浏览记录吗？",
      confirmColor: "#ef4444",
    });
    if (!res.confirm) return;
    clearReadingHistory();
    setItems([]);
    Taro.showToast({ title: "已清空", icon: "none" });
  };

  const openItem = (item: ReadingHistoryItem) => {
    Taro.navigateTo({
      url: `/pages/post/index?slug=${encodeURIComponent(item.slug)}&resume=1`,
    });
  };

  return (
    <View className="history-page">
      {items.length > 0 ? (
        <View className="history-head">
          <Text className="history-count">共 {items.length} 篇</Text>
          <Text className="history-clear" onClick={() => void handleClear()}>
            清空
          </Text>
        </View>
      ) : null}

      {loaded && items.length === 0 ? (
        <View className="history-state">还没有浏览记录</View>
      ) : null}

      <View className="history-list">
        {items.map((item) => (
          <View key={item.slug} className="history-item" onClick={() => openItem(item)}>
            <Text className="history-item-title">{item.title}</Text>
            <View className="history-item-meta">
              {item.authorName ? (
                <Text className="history-item-author">{item.authorName}</Text>
              ) : null}
              <Text className="history-item-date">
                {formatDate(new Date(item.viewedAt).toISOString())}
              </Text>
              {item.progress > 0.05 ? (
                <Text className="history-item-progress">
                  已读 {Math.round(item.progress * 100)}%
                </Text>
              ) : null}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}
```

`src/pages/history/index.scss`：

```scss
.history-page {
  min-height: 100vh;
  padding: 24px;
  background-color: #f5f6f8;
  box-sizing: border-box;
}

.history-head {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 20px;
}

.history-count {
  font-size: 26px;
  color: #6b7280;
}

.history-clear {
  font-size: 26px;
  color: #ef4444;
}

.history-state {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 120px 0;
  font-size: 28px;
  color: #9ca3af;
}

.history-item {
  margin-bottom: 20px;
  padding: 28px;
  border-radius: 20px;
  background-color: #ffffff;
}

.history-item-title {
  display: block;
  font-size: 30px;
  font-weight: 600;
  color: #111827;
}

.history-item-meta {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  margin-top: 16px;
}

.history-item-author,
.history-item-date,
.history-item-progress {
  margin-right: 20px;
  font-size: 24px;
  color: #9ca3af;
}

.history-item-progress {
  color: #1f6feb;
}
```

- [ ] **Step 2: Add mine entries and register page**

- `src/pages/mine/index.tsx`：
  - 已登录菜单卡片：在「我的评论」行之后、「退出登录」行之前加入：

```tsx
<View
  className="mine-menu-row"
  onClick={() => Taro.navigateTo({ url: "/pages/history/index" })}
>
  <Text className="mine-menu-text">浏览历史</Text>
  <Text className="mine-menu-arrow">›</Text>
</View>
```

  - 未登录游客视图：在 `mine-guest-card` 之后加入入口（类名 `mine-guest-history`，样式自定，例如一行居中文本按钮）：

```tsx
<Text
  className="mine-guest-history"
  onClick={() => Taro.navigateTo({ url: "/pages/history/index" })}
>
  浏览历史
</Text>
```

- `src/app.config.ts`：`pages` 注册 `"pages/history/index"`（放在 `"pages/author/index"` 之后）。

- [ ] **Step 3: Update `README.md`（小程序仓库）**

功能说明区追加：

```markdown
- 阅读体验：文章详情页支持目录（TOC）、三档字号调节、代码块复制、阅读位置记忆与「浏览历史」页（本地存储，最多 50 条，可清空、可继续阅读）；详情页与首页支持分享到朋友圈；列表页与详情页加载时显示骨架屏。
```

- [ ] **Step 4: Verify**

Run（小程序仓库）：`npm test && npm run build:weapp && npm run smoke:runtime`
Expected: 测试 PASS、构建成功、`APP_LOADED_OK`。

- [ ] **Step 5: Commit**（在小程序仓库）

```bash
git add src/pages/history src/pages/mine/index.tsx src/app.config.ts README.md
git commit -m "feat: add reading history page and mine entry" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## 最终验证（全部任务完成后）

- 小程序仓库：`npm test && npm run build:weapp && npm run smoke:runtime` 全部通过。
- 主仓库：`git status --short` 确认只有文档；无需运行测试。
- 微信开发者工具人工验证（spec 第 7 节）：详情页目录按钮（无 H1–H3 文章不显示）、抽屉缩进与点击滚动定位；Aa 三档字号即时生效且重进保持；代码块复制成功；读两篇文章后历史页按最近浏览排序并显示进度，点击恢复上次滚动位置；「清空」生效；「我的」页登录 / 未登录都能进入浏览历史；详情页与首页朋友圈分享标题 / 参数正确；列表页与详情页初始加载显示骨架屏。
