# 墨栈博客微信小程序（Taro）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在与主仓库 `fullstack-blog` 平级的独立仓库 `inkstack-miniprogram` 中，用 Taro 4 + React + TypeScript 实现「墨栈博客」只读微信小程序：首页文章列表、标签页、筛选/搜索列表、文章详情（原始 Markdown 渲染、分享）。

**Architecture:** Taro 跨端工程编译为微信小程序；`src/services` 调用主仓库 `/api/v1` 只读接口；`src/utils/markdown.ts` 用 markdown-it token 流 + highlight.js 生成结构化节点，`MarkdownView` 渲染为 Taro 原生组件（避免 `<rich-text>` 的样式与交互限制）；纯函数用 vitest 单测，UI 用 `build:weapp` + 微信开发者工具验证。

**Tech Stack:** Taro 4.3.x（React + TypeScript + Webpack5 + Sass + npm）、Node 22+、vitest 5.1.x、markdown-it、highlight.js

**Spec:** `docs/superpowers/specs/2026-12-27-wechat-miniprogram-design.md`（位于主仓库；第 5、6、8 节是接口契约与页面要求）

## Global Constraints

- 仓库位置：`/Users/xujian/souce-code/project-code/inkstack-miniprogram`（主仓库 `/Users/xujian/souce-code/project-code/fullstack-blog` 的同级目录）。以下所有路径均相对于该小程序仓库根目录。
- 只读浏览：无登录、无评论、无点赞/收藏、无后台。
- 接口地址由 `process.env.TARO_APP_API_BASE` 提供：`.env.development` 为 `http://localhost:3000`，`.env.production` 为 `https://<已备案域名>`；请求层统一去掉末尾斜杠。
- 接口契约严格按 spec 第 5 节：成功 `{ data }` / 列表 `{ data, pagination }`，错误 `{ error }`；错误状态码 400/403/404/502。
- 图片地址规则（spec 第 5.5 节）：以 `/` 开头的相对路径拼 API base；白名单主机（`avatars.githubusercontent.com`、`*.public.blob.vercel-storage.com`，需带子域名）改写为 `${API_BASE}/api/v1/images?url=${encodeURIComponent(raw)}`；其他外链原样使用；API base 为空时不改写。
- 小程序名称「墨栈博客」；`project.config.json` 的 `appid` 先用占位值 `touristappid`，由用户注册后在微信开发者工具替换。
- 页面与组件使用 Taro 组件（`@tarojs/components`），不引入 UI 组件库与状态管理库；`src/types/api.ts` 独立声明接口类型。
- 测试用 vitest（显式 `import { describe, expect, it, vi } from "vitest"`）；每个任务完成后 `npm test`（或对应测试文件）与 `npm run build:weapp` 通过并提交一次。
- 不提交 `node_modules/`、`dist/`、`.swc/`、`.temp/` 等构建产物。

## Review Focus

1. Markdown 遇到未知 MDX/JSX 组件、未闭合 `<Callout>`、空内容 —— 预期降级为普通文本、不抛错、不空白。
2. 图片地址改写：相对路径、白名单主机（→ 代理）、其他外链；API base 带尾部斜杠或为空 —— 预期规则正确、无双斜杠、非白名单主机不被代理。
3. 列表分页边界与并发：最后一页继续触底不再请求；加载中重复触底不重复追加；下拉刷新重置到第一页并替换列表。
4. 错误处理：网络失败、超时、404（文章不存在）、响应体缺少可读错误信息 —— 预期中文提示、可重试或返回，不白屏。
5. 站内链接识别：`/blog/<slug>` 与同 origin 文章链接跳详情页，外链与 `mailto:` 不跳转；搜索词含中文/特殊字符时 URL 编码正确。

---

### Task 1: 初始化 Taro 项目骨架、环境变量与测试配置

**Files:**
- Create: 整个仓库 `inkstack-miniprogram/`（Taro CLI 初始化）
- Modify: `project.config.json`、`.gitignore`、`package.json`（新增 `test` 脚本与 `vitest` 开发依赖）
- Create: `.env.development`、`.env.production`、`vitest.config.ts`

**Interfaces:**
- Produces: `npm run dev:weapp` / `npm run build:weapp` / `npm test` 可用；Taro 输出目录 `dist/`；`@` 别名指向 `src`。

- [ ] **Step 1: 初始化 Taro 工程**

在主仓库之外创建并初始化（若不存在的父目录已存在）：

```bash
cd /Users/xujian/souce-code/project-code
npx @tarojs/cli@4.3.3 init inkstack-miniprogram \
  --name inkstack-miniprogram \
  --description "墨栈博客微信小程序" \
  --typescript --framework react --compiler webpack5 --css sass --npm npm
```

若 CLI 进入交互模式，依次选择：默认模板、React、TypeScript、Webpack5、Sass、npm。成功后 `cd inkstack-miniprogram && git init`。

- [ ] **Step 2: 配置环境变量与项目配置**

- `.env.development`：`TARO_APP_API_BASE=http://localhost:3000`
- `.env.production`：`TARO_APP_API_BASE=https://blog.example.com`（占位，上线前替换为已备案域名；README 中说明）
- `project.config.json`：`appid` 改为 `"touristappid"`；`projectname` 为 `"inkstack-miniprogram"`；`setting.urlCheck` 为 `true`；保留 Taro 模板生成的 `miniprogramRoot: "dist/"`。
- `.gitignore` 至少包含：`node_modules/`、`dist/`、`.swc/`、`.temp/`、`.DS_Store`、`.env.local`。
- `package.json` 的 `scripts` 增加 `"test": "vitest run"`。

- [ ] **Step 3: 安装测试依赖并配置 vitest**

Run: `npm install -D vitest@^5.1.2`

创建 `vitest.config.ts`：

```ts
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: { include: ["src/**/*.test.ts"] },
});
```

- [ ] **Step 4: 验证初始构建**

Run: `npm install && npm run build:weapp`
Expected: 构建成功，生成 `dist/app.json` 与 `dist/app.js`。

- [ ] **Step 5: 提交**

```bash
git add -A
git commit -m "chore: scaffold Taro mini program project"
```

---

### Task 2: 接口类型与图片地址、站内链接工具

**Files:**
- Create: `src/types/api.ts`
- Create: `src/utils/image-url.ts`、`src/utils/image-url.test.ts`
- Create: `src/utils/link.ts`、`src/utils/link.test.ts`
- Create: `src/utils/format.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `src/types/api.ts`：`ApiTag`、`ApiTagWithCount`（`ApiTag & { description: string | null; postCount: number }`）、`ApiPostListItem`、`ApiPostDetail`、`ApiSite`、`ApiPagination`、`ApiListResponse<T> = { data: T[]; pagination: ApiPagination }`（字段与主仓库 `src/lib/api/serialize.ts` 完全一致：日期为 ISO 字符串，`publishedAt` 可为 `null`，`coverImage`/`excerpt`/`readingTime` 可为 `null`，`author` 结构 `{ name: string | null; image: string | null }`，详情 `author` 另含 `bio: string | null`）。
  - `src/utils/image-url.ts`：`ALLOWED_IMAGE_HOSTS`、`BLOB_HOST_SUFFIX`、`getApiBase(): string`、`isAllowedImageHost(hostname: string): boolean`、`resolveImageUrl(raw: string | null | undefined, apiBase?: string): string`
  - `src/utils/link.ts`：`extractInternalSlug(href: string, apiBase?: string): string | null`
  - `src/utils/format.ts`：`formatDate(value: string | null | undefined): string`（有效日期返回 `YYYY年MM月DD日`，空或非法返回 `"—"`）

- [ ] **Step 1: 写失败测试 `src/utils/image-url.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { isAllowedImageHost, resolveImageUrl } from "./image-url";

const BASE = "https://blog.example.com";

describe("isAllowedImageHost", () => {
  it("allows github avatars and vercel blob subdomains", () => {
    expect(isAllowedImageHost("avatars.githubusercontent.com")).toBe(true);
    expect(isAllowedImageHost("abc123.public.blob.vercel-storage.com")).toBe(true);
    expect(isAllowedImageHost("AVATARS.GITHUBUSERCONTENT.COM")).toBe(true);
  });

  it.each([
    "public.blob.vercel-storage.com",
    "evilpublic.blob.vercel-storage.com",
    "blob.vercel-storage.com.evil.com",
    "github.com",
    "127.0.0.1",
    "localhost",
  ])("rejects %s", (host) => {
    expect(isAllowedImageHost(host)).toBe(false);
  });
});

describe("resolveImageUrl", () => {
  it("returns empty string for empty input", () => {
    expect(resolveImageUrl(null, BASE)).toBe("");
    expect(resolveImageUrl("  ", BASE)).toBe("");
  });

  it("prefixes relative paths without double slashes", () => {
    expect(resolveImageUrl("/images/a.svg", "https://blog.example.com/")).toBe(
      "https://blog.example.com/images/a.svg",
    );
  });

  it("rewrites allowlisted hosts to the api proxy", () => {
    const cover = "https://abc.public.blob.vercel-storage.com/a.png";
    expect(resolveImageUrl(cover, BASE)).toBe(`${BASE}/api/v1/images?url=${encodeURIComponent(cover)}`);
    const avatar = "https://avatars.githubusercontent.com/u/1?v=4";
    expect(resolveImageUrl(avatar, BASE)).toBe(`${BASE}/api/v1/images?url=${encodeURIComponent(avatar)}`);
  });

  it("leaves other external urls unchanged", () => {
    expect(resolveImageUrl("https://cdn.example.net/a.png", BASE)).toBe("https://cdn.example.net/a.png");
  });

  it("does not rewrite when api base is empty", () => {
    const cover = "https://abc.public.blob.vercel-storage.com/a.png";
    expect(resolveImageUrl(cover, "")).toBe(cover);
    expect(resolveImageUrl("/images/a.svg", "")).toBe("/images/a.svg");
  });
});
```

- [ ] **Step 2: 写失败测试 `src/utils/link.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { extractInternalSlug } from "./link";

const BASE = "https://blog.example.com";

describe("extractInternalSlug", () => {
  it("recognizes relative blog links", () => {
    expect(extractInternalSlug("/blog/hello-world", BASE)).toBe("hello-world");
    expect(extractInternalSlug("/blog/hello-world?from=list#top", BASE)).toBe("hello-world");
  });

  it("recognizes same-origin absolute blog links", () => {
    expect(extractInternalSlug("https://blog.example.com/blog/hello", BASE)).toBe("hello");
  });

  it.each([
    "https://github.com/x/blog/hello",
    "https://blog.example.com.evil.com/blog/hello",
    "/tags/nextjs",
    "/blog/",
    "mailto:a@b.com",
    "",
  ])("rejects %j", (href) => {
    expect(extractInternalSlug(href, BASE)).toBeNull();
  });

  it("rejects absolute links when api base is unknown", () => {
    expect(extractInternalSlug("https://blog.example.com/blog/hello", "")).toBeNull();
  });
});
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npx vitest run src/utils/image-url.test.ts src/utils/link.test.ts`
Expected: FAIL，找不到 `./image-url` / `./link`。

- [ ] **Step 4: 实现类型与工具函数**

- `src/types/api.ts`：按 Interfaces 定义并导出全部类型（字段名与主仓库序列化输出逐字一致）。
- `src/utils/image-url.ts`：
  - `getApiBase()` 返回 `(process.env.TARO_APP_API_BASE ?? "").trim().replace(/\/+$/, "")`。
  - `isAllowedImageHost(hostname)`：小写后等于 `avatars.githubusercontent.com`，或 `endsWith(".public.blob.vercel-storage.com")` 且长度大于后缀长度。
  - `resolveImageUrl(raw, apiBase = getApiBase())`：trim 后为空 → `""`；`base = apiBase.trim().replace(/\/+$/, "")`；以 `/` 开头 → `base ? base + raw : raw`；`new URL(raw)` 成功且 `protocol === "https:"`、主机在白名单且 `base` 非空 → `${base}/api/v1/images?url=${encodeURIComponent(raw)}`；其他原样返回 raw。
- `src/utils/link.ts`：`extractInternalSlug(href, apiBase = getApiBase())`：trim，空 → `null`；以 `/` 开头时取 `href.split(/[?#]/)[0]` 匹配 `/^\/blog\/([^/]+)\/?$/` 并 `decodeURIComponent`（解码失败返回 `null`）；其他值仅在 `apiBase` 非空、`new URL(href)` 解析成功、协议为 http/https、且 `url.origin === new URL(apiBase).origin` 时用 `url.pathname` 做同样匹配；其余返回 `null`。
- `src/utils/format.ts`：`formatDate(value)` 用 `new Date(value)`，`Number.isNaN(date.getTime())` 或空值返回 `"—"`，否则用 `getFullYear()/getMonth()+1/getDate()` 补零拼接为 `YYYY年MM月DD日`。

- [ ] **Step 5: 运行测试确认通过**

Run: `npx vitest run src/utils/image-url.test.ts src/utils/link.test.ts`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add src/types/api.ts src/utils
git commit -m "feat: add api types and image/link/format utilities"
```

---

### Task 3: 请求层与接口服务

**Files:**
- Create: `src/services/request.ts`、`src/services/request.test.ts`
- Create: `src/services/api.ts`、`src/services/api.test.ts`

**Interfaces:**
- Consumes: `@tarojs/taro`（`Taro.request`）、Task 2 的 `src/types/api.ts`
- Produces:
  - `export class ApiError extends Error { status: number }`（`name = "ApiError"`）
  - `export async function request<T>(path: string, params?: Record<string, string | number | undefined>, baseUrl?: string): Promise<T>`
  - `export async function fetchSite(baseUrl?: string): Promise<ApiSite>`
  - `export async function fetchTags(baseUrl?: string): Promise<ApiTagWithCount[]>`
  - `export async function fetchPosts(params?: { page?: number; pageSize?: number; tag?: string; search?: string }, baseUrl?: string): Promise<{ items: ApiPostListItem[]; pagination: ApiPagination }>`
  - `export async function fetchPost(slug: string, baseUrl?: string): Promise<ApiPostDetail>`

- [ ] **Step 1: 写失败测试 `src/services/request.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { taroRequest } = vi.hoisted(() => ({ taroRequest: vi.fn() }));
vi.mock("@tarojs/taro", () => ({ default: { request: taroRequest } }));

import { ApiError, request } from "./request";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("request", () => {
  it("builds the url with encoded query params and skips empty values", async () => {
    taroRequest.mockResolvedValue({ statusCode: 200, data: { data: { ok: true } } });
    await expect(
      request("/api/v1/posts", { page: 1, tag: "nextjs", search: "缓存", empty: "" }, "https://blog.example.com/"),
    ).resolves.toEqual({ data: { ok: true } });
    expect(taroRequest).toHaveBeenCalledWith({
      url: `https://blog.example.com/api/v1/posts?page=1&tag=nextjs&search=${encodeURIComponent("缓存")}`,
      method: "GET",
      timeout: 10000,
    });
  });

  it("throws ApiError with the server error message and status", async () => {
    taroRequest.mockResolvedValue({ statusCode: 404, data: { error: "文章不存在" } });
    const error = await request("/api/v1/posts/x", undefined, "https://blog.example.com").catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toBe("文章不存在");
    expect(error.status).toBe(404);
  });

  it("falls back to a generic message for empty or non-object error bodies", async () => {
    taroRequest.mockResolvedValue({ statusCode: 500, data: undefined });
    const error = await request("/api/v1/posts", undefined, "https://blog.example.com").catch((e) => e);
    expect(error.message).toBe("请求失败");
    expect(error.status).toBe(500);
  });

  it("wraps network failures with status 0", async () => {
    taroRequest.mockRejectedValue(new Error("request:fail timeout"));
    const error = await request("/api/v1/posts", undefined, "https://blog.example.com").catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toBe("网络异常，请稍后重试");
    expect(error.status).toBe(0);
  });
});
```

- [ ] **Step 2: 写失败测试 `src/services/api.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("./request", () => ({ request }));

import { fetchPost, fetchPosts, fetchSite, fetchTags } from "./api";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("api service", () => {
  it("fetchPosts passes filters and unwraps items + pagination", async () => {
    const pagination = { page: 1, pageSize: 10, total: 1, totalPages: 1 };
    request.mockResolvedValue({ data: [{ id: "p1" }], pagination });
    await expect(
      fetchPosts({ page: 1, pageSize: 10, tag: "nextjs", search: "cache" }, "https://x"),
    ).resolves.toEqual({ items: [{ id: "p1" }], pagination });
    expect(request).toHaveBeenCalledWith(
      "/api/v1/posts",
      { page: 1, pageSize: 10, tag: "nextjs", search: "cache" },
      "https://x",
    );
  });

  it("fetchPost encodes the slug", async () => {
    request.mockResolvedValue({ data: { id: "p1" } });
    await expect(fetchPost("hello world", "https://x")).resolves.toEqual({ id: "p1" });
    expect(request).toHaveBeenCalledWith("/api/v1/posts/hello%20world", {}, "https://x");
  });

  it("fetchSite and fetchTags unwrap the data field", async () => {
    request.mockResolvedValueOnce({ data: { siteTitle: "墨栈博客" } });
    await expect(fetchSite("https://x")).resolves.toEqual({ siteTitle: "墨栈博客" });
    request.mockResolvedValueOnce({ data: [{ id: "t1" }] });
    await expect(fetchTags("https://x")).resolves.toEqual([{ id: "t1" }]);
  });
});
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npx vitest run src/services`
Expected: FAIL，找不到 `./request` / `./api`。

- [ ] **Step 4: 实现 `src/services/request.ts` 与 `src/services/api.ts`**

`request`：

- `base = (baseUrl ?? process.env.TARO_APP_API_BASE ?? "").trim().replace(/\/+$/, "")`。
- query：遍历 `params`，跳过 `undefined` 与空字符串，用 `encodeURIComponent(key)=encodeURIComponent(String(value))` 以 `&` 连接并前置 `?`。
- `const res = await Taro.request({ url: base + path + query, method: "GET", timeout: 10000 })`（放在 try 内）。
- `statusCode >= 200 && < 300` → 返回 `res.data as T`；否则从 `res.data` 中取字符串 `error` 字段作为消息，缺失则 `"请求失败"`，抛 `new ApiError(message, res.statusCode)`。
- catch：若已是 `ApiError` 直接重抛，否则抛 `new ApiError("网络异常，请稍后重试", 0)`。

`api.ts`：按 Interfaces 实现，`fetchPosts` 把参数对象 `{ page, pageSize, tag, search }` 原样传给 `request` 并解包 `{ items: body.data, pagination: body.pagination }`；`fetchPost` 对 slug 用 `encodeURIComponent`；其余解包 `body.data`。

- [ ] **Step 5: 运行测试确认通过**

Run: `npx vitest run src/services`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add src/services
git commit -m "feat: add request wrapper and read-only api service"
```

---

### Task 4: 代码高亮与 Markdown 解析（纯函数）

**Files:**
- Modify: `package.json`（新增依赖 `markdown-it`、`highlight.js`、`@types/markdown-it` 开发依赖）
- Create: `src/utils/code-highlight.ts`、`src/utils/code-highlight.test.ts`
- Create: `src/utils/markdown.ts`、`src/utils/markdown.test.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `export type CodeSegment = { text: string; className: string }`
  - `export function highlightCode(code: string, language: string): CodeSegment[]`
  - `src/utils/markdown.ts`：
    - `export type MdInline = { type: "text"; text: string; bold: boolean; italic: boolean; strike: boolean; code: boolean } | { type: "link"; href: string; children: MdInline[] } | { type: "image"; src: string; alt: string; title: string } | { type: "break" }`
    - `export type MdCalloutVariant = "info" | "warning" | "error" | "success"`
    - `export type MdBlock = { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; inlines: MdInline[] } | { type: "paragraph"; inlines: MdInline[] } | { type: "blockquote"; blocks: MdBlock[] } | { type: "list"; ordered: boolean; items: MdBlock[][] } | { type: "code"; language: string; code: string } | { type: "table"; head: MdInline[][]; rows: MdInline[][][] } | { type: "hr" } | { type: "image"; src: string; alt: string; title: string } | { type: "callout"; variant: MdCalloutVariant; blocks: MdBlock[] }`
    - `export function parseMarkdown(markdown: string): MdBlock[]`

- [ ] **Step 1: 安装依赖**

Run: `npm install markdown-it highlight.js && npm install -D @types/markdown-it`

- [ ] **Step 2: 写失败测试 `src/utils/code-highlight.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { highlightCode } from "./code-highlight";

describe("highlightCode", () => {
  it("returns classed segments for a known language", () => {
    const segments = highlightCode("const a = 1;", "ts");
    expect(segments.map((s) => s.text).join("")).toBe("const a = 1;");
    expect(segments.some((s) => s.className.includes("hljs-keyword"))).toBe(true);
  });

  it("decodes html entities back to plain text", () => {
    const code = "const s = '<div>';";
    const segments = highlightCode(code, "ts");
    expect(segments.map((s) => s.text).join("")).toBe(code);
    expect(segments.some((s) => s.text.includes("<div>"))).toBe(true);
  });

  it("falls back to a single plain segment for unknown or empty languages", () => {
    expect(highlightCode("a < b & c", "unknownlang")).toEqual([
      { text: "a < b & c", className: "" },
    ]);
    expect(highlightCode("plain", "")).toEqual([{ text: "plain", className: "" }]);
  });
});
```

- [ ] **Step 3: 写失败测试 `src/utils/markdown.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { parseMarkdown } from "./markdown";

describe("parseMarkdown", () => {
  it("returns an empty array for blank input", () => {
    expect(parseMarkdown("")).toEqual([]);
    expect(parseMarkdown("   \n\n ")).toEqual([]);
  });

  it("parses headings, paragraphs and inline marks", () => {
    const blocks = parseMarkdown("## 标题\n\n正文 **粗体** *斜体* ~~删除~~ `代码` 结束");
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toEqual({
      type: "heading",
      level: 2,
      inlines: [{ type: "text", text: "标题", bold: false, italic: false, strike: false, code: false }],
    });
    expect(blocks[1].type).toBe("paragraph");
    if (blocks[1].type !== "paragraph") return;
    expect(blocks[1].inlines).toContainEqual({
      type: "text",
      text: "粗体",
      bold: true,
      italic: false,
      strike: false,
      code: false,
    });
    expect(blocks[1].inlines).toContainEqual({
      type: "text",
      text: "斜体",
      bold: false,
      italic: true,
      strike: false,
      code: false,
    });
    expect(blocks[1].inlines).toContainEqual({
      type: "text",
      text: "删除",
      bold: false,
      italic: false,
      strike: true,
      code: false,
    });
    expect(blocks[1].inlines).toContainEqual({
      type: "text",
      text: "代码",
      bold: false,
      italic: false,
      strike: false,
      code: true,
    });
  });

  it("parses fenced code blocks with language", () => {
    expect(parseMarkdown("```ts\nconst a = 1;\n```")).toEqual([
      { type: "code", language: "ts", code: "const a = 1;" },
    ]);
    expect(parseMarkdown("```\nplain\n```")).toEqual([
      { type: "code", language: "text", code: "plain" },
    ]);
  });

  it("parses lists, blockquotes, tables, images, links and hr", () => {
    const blocks = parseMarkdown(
      [
        "- 第一项",
        "- 第二项",
        "",
        "> 引用内容",
        "",
        "| 列1 | 列2 |",
        "| --- | --- |",
        "| a | b |",
        "",
        "![封面](https://example.com/a.png \"标题\")",
        "",
        "[站内文章](/blog/hello)",
        "",
        "---",
      ].join("\n"),
    );

    expect(blocks.map((b) => b.type)).toEqual([
      "list",
      "blockquote",
      "table",
      "paragraph",
      "paragraph",
      "hr",
    ]);

    const list = blocks[0];
    if (list.type !== "list") return;
    expect(list.ordered).toBe(false);
    expect(list.items).toHaveLength(2);

    const table = blocks[2];
    if (table.type !== "table") return;
    expect(table.head).toHaveLength(2);
    expect(table.rows).toHaveLength(1);

    const imageParagraph = blocks[3];
    if (imageParagraph.type === "paragraph") {
      expect(imageParagraph.inlines).toContainEqual({
        type: "image",
        src: "https://example.com/a.png",
        alt: "封面",
        title: "标题",
      });
    }

    const linkParagraph = blocks[4];
    if (linkParagraph.type === "paragraph") {
      expect(linkParagraph.inlines).toContainEqual({
        type: "link",
        href: "/blog/hello",
        children: [
          { type: "text", text: "站内文章", bold: false, italic: false, strike: false, code: false },
        ],
      });
    }
  });

  it("parses Callout blocks with markdown inside", () => {
    const blocks = parseMarkdown(
      [
        "前文",
        "",
        '<Callout type="warning">',
        "注意 **重点**",
        "",
        "- 条目",
        "</Callout>",
        "",
        "后文",
      ].join("\n"),
    );
    expect(blocks.map((b) => b.type)).toEqual(["paragraph", "callout", "paragraph"]);
    const callout = blocks[1];
    if (callout.type !== "callout") return;
    expect(callout.variant).toBe("warning");
    expect(callout.blocks.map((b) => b.type)).toEqual(["paragraph", "list"]);
  });

  it("degrades unknown callout types, unclosed callouts and unknown MDX components to text", () => {
    const unknown = parseMarkdown('<Callout type="danger">x</Callout>');
    expect(unknown).toHaveLength(1);
    expect(unknown[0].type).toBe("paragraph");

    expect(() => parseMarkdown('<Callout type="info">\n未闭合')).not.toThrow();

    const mdx = parseMarkdown("<Tabs>foo</Tabs>");
    expect(mdx.length).toBeGreaterThan(0);
    expect(mdx.some((b) => b.type === "paragraph")).toBe(true);
  });
});
```

- [ ] **Step 4: 运行测试确认失败**

Run: `npx vitest run src/utils/code-highlight.test.ts src/utils/markdown.test.ts`
Expected: FAIL，找不到 `./code-highlight` / `./markdown`。

- [ ] **Step 5: 实现 `code-highlight.ts` 与 `markdown.ts`**

`src/utils/code-highlight.ts`：

- `import hljs from "highlight.js/lib/common"`。
- `highlightCode(code, language)`：`lang = language.trim().toLowerCase()`；若 `lang` 非空且 `hljs.getLanguage(lang)` 存在，取 `hljs.highlight(code, { language: lang }).value` 并把其中的 `<span class="...">` / `</span>` 与文本解析为扁平的 `{ text, className }[]`（文本需反转义 `&amp; &lt; &gt; &quot; &#x27; &#39;`；class 名保留完整属性值，如 `hljs-keyword`；嵌套时取最内层 class）；否则返回 `[{ text: code, className: "" }]`。过滤空文本段。

`src/utils/markdown.ts`：

- 使用 `new MarkdownIt({ html: false, linkify: false })`。
- `parseMarkdown(markdown)`：
  1. 用全局正则 `/<Callout\s+type=["'](info|warning|error|success)["']\s*>([\s\S]*?)<\/Callout>/g` 把文档按 Callout 切段：每段 Callout 之前的文本走 markdown-it token 解析；Callout 内部对 `match[2]` 递归 `parseMarkdown` 生成 `{ type: "callout", variant, blocks }`。未匹配的 `<Callout type="danger">`、未闭合标签、`<Tabs>` 等由 markdown-it（`html: false`）当作普通文本处理。
  2. token 转块：用索引递归解析 token 数组——`heading_open`（level 取 `tag[1]`）→ `inline`；`paragraph_open` → `inline`；`blockquote_open/close` 递归为 `blockquote.blocks`；`bullet_list_open`/`ordered_list_open` 收集 `list_item_open..list_item_close` 区间各自递归为 `MdBlock[]`；`fence`（language 取 `info.trim().split(/\s+/)[0] || "text"`）与 `code_block`（language `"text"`）→ `{ type: "code" }`，`code` 去掉末尾一个 `\n`；`table_open` 扫描到 `table_close`，`thead` 行作为 `head`、`tbody` 行作为 `rows`，单元格取 `inline` token；`hr` → `{ type: "hr" }`；无法识别的 token 跳过。
  3. `inline` token 的 `children` 转 `MdInline[]`：`text`；`strong_open/close`、`em_open/close`、`s_open/close` 维护样式栈并作用到其中的 `text`；`code_inline` 为 `code: true` 的 text；`link_open`（`attrGet("href") ?? ""`）..`link_close` 包成 `{ type: "link", href, children }`；`image` 取 `attrGet("src") ?? ""`、`children` 文本拼成 `alt`、`attrGet("title") ?? ""`；`softbreak` → `{ type: "text", text: " " }`；`hardbreak` → `{ type: "break" }`；`html_inline` 转为普通 text。
  4. 空输入返回 `[]`（无有效块时）。

- [ ] **Step 6: 运行测试确认通过**

Run: `npx vitest run src/utils/code-highlight.test.ts src/utils/markdown.test.ts`
Expected: PASS。

- [ ] **Step 7: 提交**

```bash
git add package.json package-lock.json src/utils
git commit -m "feat: add markdown parser, code highlighter and tests"
```

---

### Task 5: MarkdownView 组件

**Files:**
- Create: `src/components/MarkdownView/index.tsx`
- Create: `src/components/MarkdownView/index.scss`

**Interfaces:**
- Consumes: Task 4 `parseMarkdown`、`highlightCode`、`MdBlock`/`MdInline` 类型；Task 2 `resolveImageUrl`、`extractInternalSlug`、`getApiBase`
- Produces: `export default function MarkdownView(props: { content: string }): JSX.Element`

- [ ] **Step 1: 实现 `src/components/MarkdownView/index.tsx`**

- `const blocks = useMemo(() => parseMarkdown(content), [content])`。
- 组件树全部使用 `@tarojs/components`（`View`、`Text`、`Image`、`ScrollView`），禁止输出 HTML 字符串或 `<RichText>`。
- 块级渲染（递归函数）：`heading`（`Text` + `md-h1`..`md-h6`）、`paragraph`（`View` + `md-paragraph`）、`blockquote`（`View` + `md-blockquote`）、`list`（`View` + `md-list`，项为 `md-list-item`，无序前缀 `•`、有序前缀 `${index + 1}.`）、`code`（`ScrollView scrollX className="md-code-block"` 内含等宽 `Text`，语言非 `"text"` 时显示 `md-code-lang` 语言标签；代码用 `highlightCode(block.code, block.language)` 生成 `Text className={seg.className}` 片段）、`table`（横向 `ScrollView` + `View` 行列）、`hr`（`View className="md-hr"`）、`image`（`Image mode="widthFix" lazyLoad`，点击 `Taro.previewImage({ urls: [src], current: src })`，`onError` 时切换为该图片显示 `"图片加载失败"` 占位）、`callout`（`View` + `md-callout md-callout-<variant>`，前面显示 emoji：info 💡、warning ⚠️、error ❌、success ✅，内部递归渲染 `blocks`）。
- 行内渲染：`text` 按 `bold`/`italic`/`strike`/`code` 追加 `md-bold`/`md-italic`/`md-strike`/`md-inline-code`；`break` 渲染换行（`<Text>\n</Text>`）；`image` 同块级图片逻辑但内联展示；`link` 渲染为 `Text className="md-link"`，点击时：`extractInternalSlug(href, apiBase)` 非空 → `Taro.navigateTo({ url: `/pages/post/index?slug=${encodeURIComponent(slug)}` })`；以 `#` 开头 → 不处理；其他 → `Taro.setClipboardData({ data: href })` 并 `Taro.showToast({ title: "链接已复制", icon: "none" })`。
- 所有图片 `src` 都经 `resolveImageUrl(src, apiBase)`（`apiBase = getApiBase()`）。
- 样式（`index.scss`）给出清晰排版：标题字号、段落间距、引用左边框、列表缩进、代码块深色背景与等宽字体、行内代码背景、表格边框、Callout 四色背景/边框，以及 highlight.js 主题映射（至少定义 `hljs-keyword`、`hljs-string`、`hljs-comment`、`hljs-number`、`hljs-title`、`hljs-attr`、`hljs-built_in`、`hljs-literal`、`hljs-type`、`hljs-params` 的颜色）。

- [ ] **Step 2: 验证编译**

Run: `npm run build:weapp`
Expected: 构建成功无 TypeScript 报错。

- [ ] **Step 3: 提交**

```bash
git add src/components/MarkdownView
git commit -m "feat: add native Taro markdown renderer component"
```

---

### Task 6: 列表 hook、文章卡片、首页与 tabBar / 应用配置

**Files:**
- Create: `src/hooks/usePostList.ts`
- Create: `src/components/PostCard/index.tsx`、`index.scss`
- Modify: `src/pages/index/index.tsx`、`index.config.ts`、`index.scss`（替换 Taro 模板示例页）
- Modify: `src/app.config.ts`、`src/app.scss`（全局样式）
- Create: `scripts/generate-tabbar-icons.mjs` + 运行生成 `src/assets/tab-home.png`、`tab-home-active.png`、`tab-tags.png`、`tab-tags-active.png`

**Interfaces:**
- Consumes: Task 2 `resolveImageUrl`/`formatDate`、Task 3 `fetchPosts`/`fetchSite`/`ApiError`、`src/types/api.ts`
- Produces:
  - `export function usePostList(query: { tag?: string; search?: string; pageSize?: number } = {}): { items: ApiPostListItem[]; pagination: ApiPagination | null; loading: boolean; initialLoading: boolean; error: string | null; refresh: () => Promise<void>; loadMore: () => void; retry: () => void }`
  - `export default function PostCard(props: { post: ApiPostListItem }): JSX.Element`

- [ ] **Step 1: 生成 tabBar 占位图标**

创建 `scripts/generate-tabbar-icons.mjs` 并运行 `node scripts/generate-tabbar-icons.mjs`：用 `node:zlib` 的 `deflateSync` 写出 81×81 的纯色 PNG（IHDR + IDAT + IEND + CRC32），颜色：未选中 `#9ca3af`，选中 `#1f6feb`。生成 4 个文件到 `src/assets/`。

- [ ] **Step 2: 实现 `src/hooks/usePostList.ts`**

- `useState` 保存 `items`、`pagination`、`loading`、`error`；`initialLoading = loading && items.length === 0`。
- `fetchPage(page, mode: "replace" | "append")`：用递增的 `requestSeq` ref 校验响应是否过期；失败时 `error = e instanceof ApiError ? e.message : "加载失败，请稍后重试"`；成功时 replace 覆盖、append 追加，并更新 `pagination`。
- `refresh()`：重置到第 1 页并 replace 拉取；`loadMore()`：若 `loading`、无 `pagination`、`pagination.page >= pagination.totalPages` 或当前已有错误则直接返回，否则 `fetchPage(pagination.page + 1, "append")`；`retry()`：无数据时重拉第 1 页，否则重试 `loadMore()`。
- `useEffect` 在 `query.tag` / `query.search` / `query.pageSize` 变化时重置列表并拉第 1 页（默认 `pageSize = 10`）。

- [ ] **Step 3: 实现 `PostCard`、首页与全局配置**

- `PostCard`：点击 `Taro.navigateTo({ url: \`/pages/post/index?slug=${encodeURIComponent(post.slug)}\` })`；封面（`coverImage` 非空时 `Image mode="aspectFill"`，`resolveImageUrl(post.coverImage)`）、标题、摘要（`excerpt` 非空才显示）、日期 `formatDate(post.publishedAt ?? post.createdAt)`、`readingTime`（非空显示 `· N 分钟阅读`）、`浏览 N`、最多前 3 个标签、作者名与头像（`resolveImageUrl(post.author.image)`）。
- 首页 `pages/index/index.tsx`：`usePostList()`；顶部搜索框（`Input`，`confirmType="search"`，内容 trim 非空时 `Taro.navigateTo({ url: \`/pages/posts/index?search=${encodeURIComponent(q)}\` })`）；列表渲染 `PostCard`；底部显示「加载中...」/「没有更多了」；空状态「暂无文章」；错误状态显示消息与「重试」按钮（调 `retry`）。下拉刷新：`Taro.usePullDownRefresh(async () => { await refresh(); Taro.stopPullDownRefresh(); })`；触底加载：`Taro.useReachBottom(loadMore)`。首次加载成功后 `fetchSite().then((site) => Taro.setNavigationBarTitle({ title: site.siteTitle || "墨栈博客" })).catch(() => {})`。页面配置 `definePageConfig({ navigationBarTitleText: "墨栈博客", enablePullDownRefresh: true })`。
- `src/app.config.ts`：`pages` 为 `["pages/index/index", "pages/tags/index", "pages/posts/index", "pages/post/index"]`（后三个页面在 Task 7/8 创建；若此时构建校验要求页面文件存在，可在同一任务内先创建最小占位页面，Task 7/8 再补全）；`window`：`navigationBarTitleText: "墨栈博客"`、`navigationBarBackgroundColor: "#ffffff"`、`navigationBarTextStyle: "black"`、`backgroundColor: "#f5f6f8"`；`tabBar`：两项 `pages/index/index`（首页）与 `pages/tags/index`（标签），`iconPath` / `selectedIconPath` 指向 `assets/tab-*.png`，`color: "#666666"`、`selectedColor: "#1f6feb"`。

- [ ] **Step 4: 验证编译**

Run: `npm run build:weapp`
Expected: 构建成功；`dist/app.json` 含 tabBar 与 4 个页面。

- [ ] **Step 5: 提交**

```bash
git add -A
git commit -m "feat: add home page, post card, list hook and tab bar config"
```

---

### Task 7: 标签页与筛选/搜索列表页

**Files:**
- Create/Modify: `src/pages/tags/index.tsx`、`index.config.ts`、`index.scss`
- Create/Modify: `src/pages/posts/index.tsx`、`index.config.ts`、`index.scss`

**Interfaces:**
- Consumes: Task 3 `fetchTags`/`fetchPosts`/`ApiError`、Task 6 `usePostList`/`PostCard`
- Produces: 页面路由 `pages/tags/index`（tab）与 `pages/posts/index?tag=&search=`

- [ ] **Step 1: 实现标签页**

- 进入页面调用 `fetchTags()`；状态：加载中、失败（显示消息 + 重试）、空（「暂无标签」）。
- 每个标签一行：颜色圆点（`View` 用 `style={{ backgroundColor: tag.color }}`）、名称、`tag.postCount` 篇文章；点击 `Taro.navigateTo({ url: \`/pages/posts/index?tag=${encodeURIComponent(tag.slug)}\` })`。
- 页面配置 `definePageConfig({ navigationBarTitleText: "标签" })`。

- [ ] **Step 2: 实现筛选/搜索列表页**

- `const { tag, search } = useRouter().params;`；`const normalizedTag = tag?.trim() || undefined; const normalizedSearch = search?.trim() || undefined;`
- 列表用 `usePostList({ tag: normalizedTag, search: normalizedSearch })`；渲染 `PostCard`、底部加载状态；下拉刷新与触底加载同首页。
- 进入页面 `Taro.setNavigationBarTitle`：有 `search` 为 `搜索：${search}`，否则有 `tag` 为 `标签：${tag}`，否则 `文章列表`。
- 空状态文案：有 `search` 时「没有找到相关文章」，否则「该标签下暂无文章」；错误状态显示消息 + 「重试」。
- 页面配置 `definePageConfig({ navigationBarTitleText: "文章列表", enablePullDownRefresh: true })`。

- [ ] **Step 3: 验证编译**

Run: `npm run build:weapp`
Expected: 构建成功。

- [ ] **Step 4: 提交**

```bash
git add src/pages/tags src/pages/posts
git commit -m "feat: add tags page and filtered/search post list page"
```

---

### Task 8: 文章详情页

**Files:**
- Create/Modify: `src/pages/post/index.tsx`、`index.config.ts`、`index.scss`

**Interfaces:**
- Consumes: Task 2 `resolveImageUrl`/`formatDate`、Task 3 `fetchPost`/`ApiError`、Task 5 `MarkdownView`
- Produces: 页面路由 `pages/post/index?slug=`，支持分享

- [ ] **Step 1: 实现详情页**

- `const { slug = "" } = useRouter().params;`；`slug` 为空时直接展示「文章不存在」。
- 状态：`loading`、`post: ApiPostDetail | null`、`notFound: boolean`、`error: string | null`；请求失败时若 `error instanceof ApiError && error.status === 404` → `notFound = true`，否则显示 `error.message` + 「重试」。
- 渲染顺序：标题；元信息（`formatDate(post.publishedAt ?? post.createdAt)`、`readingTime` 非空时 `${readingTime} 分钟阅读`、`浏览 ${viewCount}`）；作者头像（`resolveImageUrl(post.author.image)`）+ 名称；封面（`coverImage` 非空时 `Image mode="widthFix"`，`resolveImageUrl(post.coverImage)`）；`<MarkdownView content={post.content} />`；标签（点击 `Taro.navigateTo({ url: \`/pages/posts/index?tag=${encodeURIComponent(tag.slug)}\` })`）；作者简介（`author.bio` 非空时显示）。
- 分享：`Taro.useShareAppMessage(() => ({ title: post?.title ?? "墨栈博客", path: \`/pages/post/index?slug=${encodeURIComponent(slug)}\` }))`。
- 页面配置 `definePageConfig({ navigationBarTitleText: "文章详情" })`。

- [ ] **Step 2: 验证编译**

Run: `npm run build:weapp`
Expected: 构建成功。

- [ ] **Step 3: 提交**

```bash
git add src/pages/post
git commit -m "feat: add post detail page with markdown rendering and share"
```

---

### Task 9: README 与最终验证

**Files:**
- Create: `README.md`

**Interfaces:**
- Consumes: Task 1–8 的全部工程配置与页面
- Produces: 仓库说明文档（本地开发、构建、域名配置、微信开发者工具导入与提审步骤）

- [ ] **Step 1: 编写 `README.md`**

内容包含：

- 项目简介：墨栈博客（InkStack）微信小程序，只读浏览已发布文章，Taro 4 + React + TypeScript。
- 后端：主仓库 `fullstack-blog` 的 `/api/v1` 接口（接口列表与设计文档路径）。
- 环境变量：`.env.development`（`TARO_APP_API_BASE=http://localhost:3000`）与 `.env.production`（替换为已备案域名）。
- 本地开发：先在主仓库执行 `npm run dev`；本仓库执行 `npm install && npm run dev:weapp`，用微信开发者工具导入项目并勾选「不校验合法域名」。
- 构建与测试：`npm test`、`npm run build:weapp`。
- 发布步骤：注册小程序（名称「墨栈博客」）→ 替换 `project.config.json` 的 `appid` → 在微信后台把已备案域名配置为 request 合法域名（图片经主站的 `/api/v1/images` 同域代理提供，无需 downloadFile 域名）→ 开发者工具上传 → 微信公众平台提交审核。

- [ ] **Step 2: 运行全部自动化检查**

Run: `npm test`
Expected: 所有 vitest 用例通过。

Run: `npm run build:weapp`
Expected: 构建成功。

- [ ] **Step 3: 微信开发者工具人工验证（需用户配合登录/提供 AppID）**

在微信开发者工具导入 `inkstack-miniprogram/`（本地联调时勾选「不校验合法域名」），逐项验证并在交付说明中如实报告结果：

1. 首页：列表首屏加载、下拉刷新、触底分页加载、最后一页不再请求、搜索中文关键词跳转结果页、空状态与断网重试。
2. 标签页：标签列表与文章数、点击进入对应标签列表页、无标签时的空状态。
3. 详情页：标题/日期/浏览量/作者/封面、Markdown 各元素（标题、段落、加粗/斜体/行内代码、列表、引用、表格、代码块横向滚动与高亮、Callout、图片预览、站内链接跳转、外链复制提示）、分享菜单、404 与网络错误提示。
4. 种子数据中的 `.svg` 封面/头像在 `<Image>` 中能否显示；不显示时记录现象（后续可回退默认封面或改用位图）。

- [ ] **Step 4: 提交**

```bash
git add README.md
git commit -m "docs: add mini program README and publish guide"
```
