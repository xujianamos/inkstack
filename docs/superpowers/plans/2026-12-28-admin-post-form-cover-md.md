# 后台文章表单增强 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 后台文章表单支持渐变封面（默认随机、可自选颜色，图片封面保留可选）、正文导入本地 Markdown 文件、标签改为非必选；网站与小程序同步支持渐变封面渲染。

**Architecture:** 主仓库新增 `src/lib/cover.ts`（渐变封面编码 / 解析 / 校验 / 随机配色池），`postSchema` 用 `isValidCoverValue` 并移除标签必选；网站首页卡片、文章详情封面与元数据适配渐变；`PostForm` 增加渐变控件与 `.md` 导入。小程序新增 `src/utils/cover.ts`，`PostCard` 与文章详情页封面适配渐变渲染。

**Tech Stack:** Next.js 16、React、vitest；Taro 4 + React + TypeScript、vitest。

**Spec:** `docs/superpowers/specs/2026-12-28-admin-post-form-cover-md-design.md`

## Global Constraints

- 两个仓库：主仓库 `fullstack-blog/`（分支 `feat/admin-post-form-cover-md`）；小程序仓库 `../inkstack-miniprogram/`（分支 `feat/miniprogram`）。
- 渐变编码固定 `gradient:#RRGGBB,#RRGGBB`（解析大小写不敏感、构建输出小写、只接受 6 位 hex）；无数据库迁移。
- 不破坏现有图片封面行为：`/` 开头站内路径、`http(s)://` URL、空串沿用站点默认封面；`normalizeImageUrl` / `resolveImageUrl` 对渐变串原样返回。
- `gradient:` 串不得传给网站 `next/image`、OG/Twitter `images` 或小程序 `Image`。
- md 导入纯前端：2MB 上限、空文件提示、覆盖前 `window.confirm`、`file.text()` 读取、重置 input value。
- 标签可选：`postSchema.tagIds` 去掉 `.min(1)`；表单文案改为可选。
- 每个任务只 `git add` 列出的文件；commit message 以 `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>` 结尾。
- 小程序仓库既有未提交无关文件（`babel.config.js`、`config/index.ts`、`project.config.json`、`src/pages/mine/index.config.ts`、`src/pages/mine/index.scss`、`design/`、`docs/`）不要动。

## Review Focus

- 渐变串校验：合法 6 位 hex 通过、3 位 / 非 hex / 缺前缀 / 其它非 http(s) 协议（如 `ftp://`、`javascript:`）被拒绝（Task 1 测试）。
- `normalizeImageUrl` 对渐变串原样返回、不拼 base URL、不走图片代理（Task 1 测试）。
- 网站首页 / 详情页与小程序卡片 / 详情页：渐变值渲染渐变 `div`/`View`，不渲染 `Image`；图片与空值行为不变；OG/Twitter `images` 对渐变封面为空数组（Task 2、Task 3 代码与构建验证）。
- 新建文章默认随机渐变且与颜色选择器一致；编辑图片封面文章时不会在未操作渐变控件前覆盖原封面（Task 4 实现检查）。
- 标签为空数组可提交创建 / 更新（Task 1 校验 + Task 4 表单文案）。

---

### Task 1: 渐变封面工具、校验与标签可选（主仓库）

**Files:**
- Create: `src/lib/cover.ts`
- Create: `src/lib/cover.test.ts`
- Modify: `src/app/actions/post.ts`
- Modify: `src/lib/api/image-url.test.ts`

**Interfaces:**
- Produces:
  - `export type GradientColors = { from: string; to: string }`
  - `export const GRADIENT_PALETTE: readonly GradientColors[]`（约 10 组配色对）
  - `export function buildGradientCover(colors: GradientColors): string` → `gradient:#rrggbb,#rrggbb`
  - `export function parseGradientCover(value: string | null | undefined): GradientColors | null`
  - `export function isGradientCover(value: string | null | undefined): boolean`
  - `export function gradientCss(value: string | null | undefined): string | null` → `linear-gradient(135deg, from, to)`
  - `export function randomGradientColors(rng?: () => number): GradientColors`（rng 默认 `Math.random`，索引 clamp 到池范围）
  - `export function isValidCoverValue(value: string): boolean`（trim 后 `""` / 以 `/` 开头 / `^https?://` / `isGradientCover`）

- [ ] **Step 1: Write failing tests** — 创建 `src/lib/cover.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import {
  GRADIENT_PALETTE,
  buildGradientCover,
  gradientCss,
  isGradientCover,
  isValidCoverValue,
  parseGradientCover,
  randomGradientColors,
} from "./cover";

describe("gradient cover helpers", () => {
  it("builds and parses gradient cover strings case-insensitively", () => {
    expect(buildGradientCover({ from: "#FF7E5F", to: "#FEB47B" })).toBe(
      "gradient:#ff7e5f,#feb47b",
    );
    expect(parseGradientCover("gradient:#FF7E5F,#FEB47B")).toEqual({
      from: "#ff7e5f",
      to: "#feb47b",
    });
    expect(parseGradientCover("  gradient:#112233,#aabbcc ")).toEqual({
      from: "#112233",
      to: "#aabbcc",
    });
  });

  it("rejects malformed gradient values", () => {
    expect(parseGradientCover(null)).toBeNull();
    expect(parseGradientCover("")).toBeNull();
    expect(parseGradientCover("#ff7e5f,#feb47b")).toBeNull();
    expect(parseGradientCover("gradient:#fff,#000")).toBeNull();
    expect(parseGradientCover("gradient:#ff7e5f,#feb47b,#000000")).toBeNull();
    expect(parseGradientCover("gradient:red,blue")).toBeNull();
    expect(isGradientCover("gradient:#ff7e5f,#feb47b")).toBe(true);
    expect(isGradientCover("https://cdn.example.com/a.png")).toBe(false);
  });

  it("produces a css linear-gradient only for gradient covers", () => {
    expect(gradientCss("gradient:#112233,#aabbcc")).toBe(
      "linear-gradient(135deg, #112233, #aabbcc)",
    );
    expect(gradientCss("https://cdn.example.com/a.png")).toBeNull();
    expect(gradientCss("")).toBeNull();
  });

  it("picks palette entries with an injectable rng and clamps bounds", () => {
    expect(randomGradientColors(() => 0)).toEqual(GRADIENT_PALETTE[0]);
    expect(randomGradientColors(() => 0.999999)).toEqual(
      GRADIENT_PALETTE[GRADIENT_PALETTE.length - 1],
    );
    expect(randomGradientColors(() => 1)).toEqual(
      GRADIENT_PALETTE[GRADIENT_PALETTE.length - 1],
    );
    expect(randomGradientColors(() => -1)).toEqual(GRADIENT_PALETTE[0]);
  });

  it("validates cover values allowing images, relative paths and gradients only", () => {
    expect(isValidCoverValue("")).toBe(true);
    expect(isValidCoverValue("  ")).toBe(true);
    expect(isValidCoverValue("/images/cover.svg")).toBe(true);
    expect(isValidCoverValue("https://cdn.example.com/a.png")).toBe(true);
    expect(isValidCoverValue("gradient:#ff7e5f,#feb47b")).toBe(true);

    expect(isValidCoverValue("ftp://cdn.example.com/a.png")).toBe(false);
    expect(isValidCoverValue("javascript:alert(1)")).toBe(false);
    expect(isValidCoverValue("gradient:red,blue")).toBe(false);
    expect(isValidCoverValue("cdn.example.com/a.png")).toBe(false);
  });
});
```

在 `src/lib/api/image-url.test.ts` 的 `describe("normalizeImageUrl")` 中新增：

```ts
  it("returns gradient cover strings unchanged", () => {
    expect(normalizeImageUrl("gradient:#ff7e5f,#feb47b", BASE)).toBe(
      "gradient:#ff7e5f,#feb47b",
    );
    expect(normalizeImageUrl("gradient:#ff7e5f,#feb47b", "")).toBe(
      "gradient:#ff7e5f,#feb47b",
    );
  });
```

Run: `npx vitest run src/lib/cover.test.ts src/lib/api/image-url.test.ts`
Expected: FAIL（cover 模块不存在）。

- [ ] **Step 2: Implement `src/lib/cover.ts`**

- 编码 / 解析 / css / 随机 / 校验函数按 Interfaces 实现；`GRADIENT_RE = /^gradient:#([0-9a-fA-F]{6}),#([0-9a-fA-F]{6})$/`；`parseGradientCover` 返回小写 hex；`randomGradientColors` 用 `Math.floor(rng() * GRADIENT_PALETTE.length)` 并 `Math.min(len - 1, Math.max(0, index))`。
- `GRADIENT_PALETTE` 至少 8 组协调渐变色（如 `#ff7e5f→#feb47b`、`#667eea→#764ba2`、`#f093fb→#f5576c`、`#4facfe→#00f2fe`、`#43e97b→#38f9d7`、`#fa709a→#fee140`、`#30cfd0→#330867`、`#a8edea→#fed6e3`、`#ff9a9e→#fecfef`、`#84fab0→#8fd3f4`）。

- [ ] **Step 3: Update `src/app/actions/post.ts`**

- `import { isValidCoverValue } from "@/lib/cover";`
- `coverImage` 的 `.refine(...)` 改为：

```ts
    .refine(
      (value) => isValidCoverValue(value),
      "封面需为渐变配色、站内路径(以 / 开头)或 http(s) URL",
    )
```

- `tagIds: z.array(z.string()).min(1, "至少选择一个标签")` → `tagIds: z.array(z.string())`。

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/cover.test.ts src/lib/api/image-url.test.ts && npm test && npx tsc --noEmit`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/lib/cover.ts src/lib/cover.test.ts src/app/actions/post.ts src/lib/api/image-url.test.ts
git commit -m "feat: add gradient cover helpers and allow optional tags" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 2: 网站首页卡片、详情页与元数据适配渐变封面（主仓库）

**Files:**
- Modify: `src/app/page.tsx`
- Modify: `src/app/blog/[slug]/page.tsx`

**Interfaces:**
- Consumes: `gradientCss`、`isGradientCover`（Task 1）。

- [ ] **Step 1: Home page card (`src/app/page.tsx`)**

- `import { gradientCss } from "@/lib/cover";`
- 在 `PostCard` 中：`const gradient = gradientCss(post.coverImage);`
- 封面渲染改为：

```tsx
      {post.coverImage && (
        <Link href={`/blog/${post.slug}`}>
          {gradient ? (
            <div
              aria-label={post.title}
              role="img"
              className="w-full h-48 group-hover:scale-105 transition-transform"
              style={{ background: gradient }}
            />
          ) : (
            <Image
              src={post.coverImage}
              alt={post.title}
              width={400}
              height={200}
              loading={priority ? "eager" : "lazy"}
              className="w-full h-48 object-cover group-hover:scale-105 transition-transform"
            />
          )}
        </Link>
      )}
```

- [ ] **Step 2: Blog detail page (`src/app/blog/[slug]/page.tsx`)**

- `import { gradientCss, isGradientCover } from "@/lib/cover";`
- `generateMetadata` 中 openGraph / twitter 的 `images` 改为：

```ts
    const coverImage = post.coverImage && !isGradientCover(post.coverImage) ? post.coverImage : null;
```

（在 `generateMetadata` 内定义后，openGraph images 用 `coverImage ? [{ url: coverImage }] : []`，twitter images 用 `coverImage ? [coverImage] : []`。）
- 详情页封面区块改为：

```tsx
      {/* 封面图 */}
      {post.coverImage && (
        <div className="mt-6 rounded-lg overflow-hidden">
          {gradientCss(post.coverImage) ? (
            <div
              aria-label={post.title}
              role="img"
              className="w-full h-64 md:h-80"
              style={{ background: gradientCss(post.coverImage) ?? undefined }}
            />
          ) : (
            <Image
              src={post.coverImage}
              alt={post.title}
              width={1200}
              height={600}
              priority // 首屏图片,优先加载
              className="w-full h-auto"
            />
          )}
        </div>
      )}
```

- [ ] **Step 3: Verify**

Run: `npx tsc --noEmit && npm run build`
Expected: 通过。

- [ ] **Step 4: Commit**

```bash
git add src/app/page.tsx 'src/app/blog/[slug]/page.tsx'
git commit -m "feat: render gradient covers on website pages" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 3: 小程序卡片与详情页适配渐变封面

以下任务的工作目录为 `../inkstack-miniprogram`。

**Files:**
- Create: `src/utils/cover.ts`
- Create: `src/utils/cover.test.ts`
- Modify: `src/components/PostCard/index.tsx`
- Modify: `src/pages/post/index.tsx`
- Modify: `src/pages/post/index.scss`

**Interfaces:**
- Produces: `export type CoverGradient = { from: string; to: string }`；`export function parseCoverGradient(value: string | null | undefined): CoverGradient | null`；`export function coverGradientStyle(value: string | null | undefined): string | null`（`linear-gradient(135deg, from, to)`）。

- [ ] **Step 1: Write failing test** — 创建 `src/utils/cover.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { coverGradientStyle, parseCoverGradient } from "./cover";

describe("cover gradient parsing", () => {
  it("parses valid gradient cover strings and lowercases colors", () => {
    expect(parseCoverGradient("gradient:#FF7E5F,#FEB47B")).toEqual({
      from: "#ff7e5f",
      to: "#feb47b",
    });
    expect(coverGradientStyle("gradient:#112233,#aabbcc")).toBe(
      "linear-gradient(135deg, #112233, #aabbcc)",
    );
  });

  it("returns null for images, empty values and malformed gradients", () => {
    expect(parseCoverGradient("https://cdn.example.com/a.png")).toBeNull();
    expect(parseCoverGradient("/images/cover.svg")).toBeNull();
    expect(parseCoverGradient(null)).toBeNull();
    expect(parseCoverGradient("gradient:#fff,#000")).toBeNull();
    expect(coverGradientStyle("gradient:red,blue")).toBeNull();
  });
});
```

Run: `npx vitest run src/utils/cover.test.ts`
Expected: FAIL。

- [ ] **Step 2: Implement `src/utils/cover.ts`**

```ts
export type CoverGradient = { from: string; to: string };

const GRADIENT_RE = /^gradient:#([0-9a-fA-F]{6}),#([0-9a-fA-F]{6})$/;

export function parseCoverGradient(value: string | null | undefined): CoverGradient | null {
  const match = GRADIENT_RE.exec((value ?? "").trim());
  if (!match) return null;
  return { from: `#${match[1].toLowerCase()}`, to: `#${match[2].toLowerCase()}` };
}

export function coverGradientStyle(value: string | null | undefined): string | null {
  const colors = parseCoverGradient(value);
  if (!colors) return null;
  return `linear-gradient(135deg, ${colors.from}, ${colors.to})`;
}
```

Run: `npx vitest run src/utils/cover.test.ts`
Expected: PASS。

- [ ] **Step 3: Update `PostCard` and post detail page**

`src/components/PostCard/index.tsx`：
- `import { coverGradientStyle } from "@/utils/cover";`
- 顶部：

```ts
  const coverGradient = coverGradientStyle(post.coverImage);
  const cover = coverGradient ? "" : resolveImageUrl(post.coverImage);
```

- 封面渲染：

```tsx
      {coverGradient ? (
        <View className="post-card-cover" style={{ background: coverGradient }} />
      ) : cover ? (
        <Image className="post-card-cover" src={cover} mode="aspectFill" lazyLoad />
      ) : null}
```

`src/pages/post/index.tsx`：
- `import { coverGradientStyle } from "@/utils/cover";`
- 现有 `const cover = post ? resolveImageUrl(post.coverImage) : "";` 改为：

```ts
  const coverGradient = post ? coverGradientStyle(post.coverImage) : null;
  const cover = post && !coverGradient ? resolveImageUrl(post.coverImage) : "";
```

- 封面渲染改为：

```tsx
          {coverGradient ? (
            <View className="post-cover post-cover--gradient" style={{ background: coverGradient }} />
          ) : cover ? (
            <Image className="post-cover" src={cover} mode="widthFix" />
          ) : null}
```

`src/pages/post/index.scss` 追加：

```scss
.post-cover--gradient {
  height: 360px;
}
```

- [ ] **Step 4: Verify**

Run（小程序仓库）：`npm test && npx tsc --noEmit 2>&1 | grep '^src/' | grep -v 'request.test.ts'`（无输出）`&& npm run build:weapp && npm run smoke:runtime`
Expected: PASS、无新增类型错误、构建成功、`APP_LOADED_OK`。

- [ ] **Step 5: Commit**（在小程序仓库）

```bash
git add src/utils/cover.ts src/utils/cover.test.ts src/components/PostCard/index.tsx src/pages/post/index.tsx src/pages/post/index.scss
git commit -m "feat: render gradient covers in mini program" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 4: 后台表单渐变封面控件、本地 Markdown 导入与标签可选

**Files:**
- Modify: `src/components/admin/PostForm.tsx`

**Interfaces:**
- Consumes: `randomGradientColors`、`parseGradientCover`、`buildGradientCover`、`gradientCss`（Task 1）。

- [ ] **Step 1: Gradient cover state & handlers**

- `import { buildGradientCover, gradientCss, parseGradientCover, randomGradientColors } from "@/lib/cover";`
- 在 `PostForm` 顶部 state 区域：

```ts
  const [initialGradient] = useState(
    () => parseGradientCover(post?.coverImage ?? "") ?? randomGradientColors(),
  );
  const [gradientColors, setGradientColors] = useState(initialGradient);
  const [coverImage, setCoverImage] = useState(
    post ? post.coverImage : buildGradientCover(initialGradient),
  );
  const mdFileInputRef = useRef<HTMLInputElement>(null);
```

（替换原有 `const [coverImage, setCoverImage] = useState(post?.coverImage ?? "");`。）
- 新增 handlers：

```ts
  const applyGradient = (colors: { from: string; to: string }) => {
    setGradientColors(colors);
    setCoverImage(buildGradientCover(colors));
  };

  const handleRandomGradient = () => {
    applyGradient(randomGradientColors());
  };

  const handleImportMarkdown = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    if (file.size > 2 * 1024 * 1024) {
      setError("Markdown 文件不能超过 2MB");
      return;
    }
    if (content.trim() && !window.confirm("导入会覆盖当前正文内容，确定继续吗？")) {
      return;
    }
    try {
      const text = await file.text();
      if (!text.trim()) {
        setError("文件内容为空");
        return;
      }
      setContent(text);
    } catch (err) {
      console.error(err);
      setError("读取文件失败，请重试");
    }
  };
```

- [ ] **Step 2: Cover section JSX**

封面区块内：
- 顶部预览：`{coverImage && (<div ...>{gradientCss(coverImage) ? <div className="h-40 w-full max-w-md" style={{ background: gradientCss(coverImage) ?? undefined }} /> : <img src={coverImage} alt="封面预览" className="h-40 w-full max-w-md object-cover" />}</div>)}`
- 预览下方新增渐变控件行：

```tsx
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleRandomGradient}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            🎲 随机渐变
          </button>
          <label className="flex items-center gap-2 text-sm text-gray-600">
            起始色
            <input
              type="color"
              value={gradientColors.from}
              onChange={(e) => applyGradient({ ...gradientColors, from: e.target.value })}
              className="h-8 w-12 cursor-pointer rounded border border-gray-300"
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-600">
            结束色
            <input
              type="color"
              value={gradientColors.to}
              onChange={(e) => applyGradient({ ...gradientColors, to: e.target.value })}
              className="h-8 w-12 cursor-pointer rounded border border-gray-300"
            />
          </label>
          <span className="text-xs text-gray-400">渐变封面无需上传图片</span>
        </div>
```

- 上传按钮文案改为固定「上传图片封面」（不再根据 coverImage 显示「重新上传」），保留「移除封面」、URL 输入（placeholder 改为 `渐变封面或图片 URL（上传后自动填入；留空使用站点默认封面）`）。

- [ ] **Step 3: Markdown import UI**

正文区 label 行改为 flex 布局，右侧加导入按钮：

```tsx
        <div className="mb-2 flex items-center justify-between">
          <label htmlFor="post-content" className="text-sm font-medium">
            正文（Markdown，至少 100 字符）
          </label>
          <div className="flex items-center gap-3">
            <input
              ref={mdFileInputRef}
              type="file"
              accept=".md,.markdown,text/markdown,text/plain"
              onChange={handleImportMarkdown}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => mdFileInputRef.current?.click()}
              className="text-sm text-blue-600 hover:underline"
            >
              导入 .md 文件
            </button>
          </div>
        </div>
```

- [ ] **Step 4: Tags optional copy**

- `legend` 文案 `标签(至少选择一个)` → `标签（可选）`。
- 无标签提示文案 → `还没有标签，可先到 标签管理 创建（标签为可选项）。`（保留链接）。

- [ ] **Step 5: Verify**

Run: `npx tsc --noEmit && npm run build`
Expected: 通过。

- [ ] **Step 6: Commit**

```bash
git add src/components/admin/PostForm.tsx
git commit -m "feat: add gradient cover picker, markdown import and optional tags in post form" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 5: 文档与最终验证

**Files:**
- Modify: `README.md`（主仓库）
- Modify: `README.md`（小程序仓库，仅更新封面展示说明）

- [ ] **Step 1: 更新 README**

主仓库功能 / 后台说明中补充：文章封面支持渐变配色（`gradient:#rrggbb,#rrggbb`，新建默认随机，可自选起止颜色）与图片上传两种形式；正文支持导入本地 `.md` 文件；标签为可选。可放在「管理后台」/「功能一览」处一句话。
小程序 README 补充：文章卡片 / 详情支持渐变封面与图片封面。

- [ ] **Step 2: Final verification**

主仓库：`npm test && npx tsc --noEmit && npm run build` 全部通过。
小程序：`npm test && npm run build:weapp && npm run smoke:runtime` 全部通过。
人工（微信开发者工具 / 浏览器）：新建文章默认随机渐变封面，可换随机 / 改起止颜色并预览；上传图片封面仍可用；导入 `.md`（正常 / 取消覆盖 / 超 2MB / 空文件）；不选标签可成功保存；网站首页 / 详情渐变封面显示、图片封面与 OG 正常；小程序卡片 / 详情渐变与图片封面均正常。

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: document gradient covers and markdown import"
```

（小程序 README 在小程序仓库单独提交：`git add README.md && git commit -m "docs: document gradient covers in mini program"`。）
