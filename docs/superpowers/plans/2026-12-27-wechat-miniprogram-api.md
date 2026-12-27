# 微信小程序只读后端接口实现计划（主仓库）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在主仓库（fullstack-blog）新增 `/api/v1` 只读 JSON 接口（站点、标签、文章列表、文章详情、同域图片代理），供独立仓库的微信小程序调用。

**Architecture:** 纯函数（参数校验、图片 URL 归一化与白名单、响应序列化、图片代理处理）集中在 `src/lib/api/`，用 vitest 单测覆盖；Route Handler 只做薄封装；数据复用 `src/lib/posts.ts`、`src/lib/settings.ts`，用 `"use cache"` 辅助函数 + 现有缓存标签（`posts` / `site-settings`）缓存。

**Tech Stack:** Next.js 16.5.3 App Router（Cache Components）、Prisma 7、zod 4、Node 22、vitest 5.1.x

**Spec:** `docs/superpowers/specs/2026-12-27-wechat-miniprogram-design.md`（第 3、5、7、8 节；接口字段与规则以 spec 为准）

## Global Constraints

- 所有接口只读、免登录；成功返回 `{ "data": ... }`（列表额外带 `"pagination": { page, pageSize, total, totalPages }`），失败返回 `{ "error": "中文错误信息" }`；状态码使用 400 / 403 / 404 / 502 / 500。
- 只暴露 `published: true` 的文章；草稿或不存在的 slug 详情一律 404 `{ "error": "文章不存在" }`。
- 图片代理白名单主机仅 `*.public.blob.vercel-storage.com`（后缀匹配，必须带子域名）与 `avatars.githubusercontent.com`；代理地址为 `${NEXT_PUBLIC_APP_URL}/api/v1/images?url=${encodeURIComponent(url)}`；`NEXT_PUBLIC_APP_URL` 为空时后端不做任何改写。
- 不修改现有页面、Server Action、数据库 schema、已有依赖版本与 `build`/`dev`/`start`/`lint` 脚本；仅新增代码、新增 `vitest` 开发依赖与 `test` 脚本、更新 README。
- `"use cache"` 只能写在辅助函数体内（不能直接写在 Route Handler 体内），并调用 `cacheTag("posts")` 与 `cacheLife({ revalidate: 3600, stale: 3600, expire: 86400 })`。
- 每个任务结束后运行该任务的测试并提交一次；提交前确保 `npx tsc --noEmit` 通过（测试文件用显式 `import { describe, expect, it, vi } from "vitest"`，不依赖全局类型）。
- 写代码前如对 Next.js 16 API 有疑问，先读 `node_modules/next/dist/docs/` 下对应文档。

## Review Focus

1. 图片代理放行非白名单或畸形 URL：`http://`、非默认端口、含用户名/密码、含 hash、后缀伪装的域名（如 `evilpublic.blob.vercel-storage.com`）、IP 字面量 —— 预期 400 / 403，且不发起任何上游请求。
2. 上游返回重定向（3xx）、非 `image/*`、超过 5MB、超时或网络错误 —— 预期 502（上游 404 透传 404），且不向客户端返回上游内容。
3. `NEXT_PUBLIC_APP_URL` 未配置或带尾部斜杠时的图片地址归一化与代理改写 —— 预期无双斜杠；未配置时保持原值。
4. 草稿文章 slug 请求详情 —— 预期 404 且不返回内容；不存在的标签筛选 —— 预期空列表而不是报错；零发布文章数的标签不出现在 `/api/v1/tags`。
5. 详情接口 `viewCount` 的实时性：正文走缓存时 `viewCount` 必须请求时重新读取（累加前值），且 `incrementViewCount` 失败不影响响应。

---

### Task 1: 测试基础设施与查询参数校验

**Files:**
- Create: `vitest.config.ts`
- Modify: `package.json`（新增 devDependency `vitest`，新增 `"test": "vitest run"` 脚本）
- Create: `src/lib/api/params.ts`
- Test: `src/lib/api/params.test.ts`

**Interfaces:**
- Consumes: zod（项目已有依赖）
- Produces:
  - `export type PostListQuery = { page: number; pageSize: number; tag?: string; search?: string }`
  - `export type ParseResult<T> = { ok: true; data: T } | { ok: false; error: string }`
  - `export function parsePostListQuery(params: URLSearchParams): ParseResult<PostListQuery>`
  - `export function parsePostSlug(slug: string): ParseResult<string>`

- [ ] **Step 1: 安装 vitest 并创建配置**

Run: `npm install -D vitest@^5.1.2`

在 `package.json` 的 `scripts` 中加入 `"test": "vitest run"`（不改动其他脚本）。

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

- [ ] **Step 2: 写失败测试 `src/lib/api/params.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { parsePostListQuery, parsePostSlug } from "./params";

describe("parsePostListQuery", () => {
  it("applies defaults for empty params", () => {
    expect(parsePostListQuery(new URLSearchParams())).toEqual({
      ok: true,
      data: { page: 1, pageSize: 10 },
    });
  });

  it("treats blank tag/search as omitted", () => {
    expect(parsePostListQuery(new URLSearchParams("tag=%20&search="))).toEqual({
      ok: true,
      data: { page: 1, pageSize: 10 },
    });
  });

  it("parses page, pageSize, tag and search", () => {
    expect(
      parsePostListQuery(new URLSearchParams("page=2&pageSize=20&tag=nextjs&search=cache")),
    ).toEqual({ ok: true, data: { page: 2, pageSize: 20, tag: "nextjs", search: "cache" } });
  });

  it.each(["0", "-1", "1.5", "abc"])("rejects invalid page %s", (page) => {
    expect(parsePostListQuery(new URLSearchParams({ page })).ok).toBe(false);
  });

  it.each(["0", "21", "abc"])("rejects invalid pageSize %s", (pageSize) => {
    expect(parsePostListQuery(new URLSearchParams({ pageSize })).ok).toBe(false);
  });

  it("rejects invalid tag characters", () => {
    expect(parsePostListQuery(new URLSearchParams({ tag: "Next.js" })).ok).toBe(false);
    expect(parsePostListQuery(new URLSearchParams({ tag: "a".repeat(51) })).ok).toBe(false);
  });

  it("enforces the 100-char search limit after trimming", () => {
    expect(parsePostListQuery(new URLSearchParams({ search: "a".repeat(101) })).ok).toBe(false);
    expect(parsePostListQuery(new URLSearchParams({ search: ` ${"a".repeat(100)} ` })).ok).toBe(true);
  });
});

describe("parsePostSlug", () => {
  it("accepts a normal slug", () => {
    expect(parsePostSlug("nextjs-16-cache-components-guide")).toEqual({
      ok: true,
      data: "nextjs-16-cache-components-guide",
    });
  });

  it.each(["", "   ", "a".repeat(201)])("rejects invalid slug %j", (slug) => {
    expect(parsePostSlug(slug).ok).toBe(false);
  });
});
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npx vitest run src/lib/api/params.test.ts`
Expected: FAIL，报错找不到模块 `./params`。

- [ ] **Step 4: 实现 `src/lib/api/params.ts`**

用 zod 校验，规则如下：

- `page`：参数缺失或 trim 后为空 → `1`；否则须为纯数字字符串（`/^\d+$/`）且 `>= 1`，失败错误信息 `"page 参数无效"`。
- `pageSize`：缺失或空 → `10`；须为纯数字字符串且 `1 <= n <= 20`，失败错误信息 `"pageSize 取值范围为 1–20"`。
- `tag`：trim 后为空 → `undefined`；否则须匹配 `/^[a-z0-9-]{1,50}$/`，失败错误信息 `"tag 参数无效"`。
- `search`：trim 后为空 → `undefined`；否则长度 `<= 100`，失败错误信息 `"search 长度不能超过 100 个字符"`。
- 返回的 `data` 只在 `tag`/`search` 有值时包含对应键（保证测试 `toEqual` 通过）。
- `parsePostSlug(slug)`：trim 后非空且长度 `<= 200`，否则 `{ ok: false, error: "无效的文章标识" }`。

- [ ] **Step 5: 运行测试确认通过**

Run: `npx vitest run src/lib/api/params.test.ts`
Expected: PASS（全部用例）。

- [ ] **Step 6: 提交**

```bash
git add vitest.config.ts package.json package-lock.json src/lib/api/params.ts src/lib/api/params.test.ts
git commit -m "feat: add vitest setup and api query param parsing"
```

---

### Task 2: 图片 URL 归一化与代理白名单校验

**Files:**
- Create: `src/lib/api/image-url.ts`
- Test: `src/lib/api/image-url.test.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `export const ALLOWED_IMAGE_HOSTS: readonly string[]`（值为 `["avatars.githubusercontent.com"]`）
  - `export const BLOB_HOST_SUFFIX = ".public.blob.vercel-storage.com"`
  - `export function isAllowedImageHost(hostname: string): boolean`
  - `export type ProxyUrlValidation = { ok: true; url: URL } | { ok: false; status: 400 | 403; error: string }`
  - `export function validateProxyImageUrl(raw: string | null | undefined): ProxyUrlValidation`
  - `export function normalizeImageUrl(value: string | null | undefined, baseUrl: string): string | null`

- [ ] **Step 1: 写失败测试 `src/lib/api/image-url.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { isAllowedImageHost, normalizeImageUrl, validateProxyImageUrl } from "./image-url";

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

describe("validateProxyImageUrl", () => {
  it("accepts an allowlisted https url", () => {
    const r = validateProxyImageUrl("https://abc.public.blob.vercel-storage.com/posts/a.png");
    expect(r.ok).toBe(true);
  });

  it.each([
    [null, 400],
    ["", 400],
    ["not a url", 400],
    ["http://abc.public.blob.vercel-storage.com/a.png", 400],
    ["https://abc.public.blob.vercel-storage.com:8443/a.png", 400],
    ["https://user:pass@abc.public.blob.vercel-storage.com/a.png", 400],
    ["https://abc.public.blob.vercel-storage.com/a.png#frag", 400],
    ["https://evilpublic.blob.vercel-storage.com/a.png", 403],
    ["https://avatars.githubusercontent.com.evil.com/a.png", 403],
    ["https://127.0.0.1/a.png", 403],
  ] as const)("rejects %j with status %i", (raw, status) => {
    expect(validateProxyImageUrl(raw)).toMatchObject({ ok: false, status });
  });
});

describe("normalizeImageUrl", () => {
  it("returns null for empty values", () => {
    expect(normalizeImageUrl(null, BASE)).toBeNull();
    expect(normalizeImageUrl("  ", BASE)).toBeNull();
  });

  it("prefixes relative paths without double slashes", () => {
    expect(normalizeImageUrl("/images/cover-1.svg", "https://blog.example.com/")).toBe(
      "https://blog.example.com/images/cover-1.svg",
    );
  });

  it("rewrites allowlisted hosts to the proxy url", () => {
    const cover = "https://abc.public.blob.vercel-storage.com/cover.png";
    expect(normalizeImageUrl(cover, BASE)).toBe(`${BASE}/api/v1/images?url=${encodeURIComponent(cover)}`);
    const avatar = "https://avatars.githubusercontent.com/u/1?v=4";
    expect(normalizeImageUrl(avatar, BASE)).toBe(`${BASE}/api/v1/images?url=${encodeURIComponent(avatar)}`);
  });

  it("leaves other external urls unchanged", () => {
    expect(normalizeImageUrl("https://cdn.example.net/a.png", BASE)).toBe("https://cdn.example.net/a.png");
  });

  it("does not rewrite when base url is empty", () => {
    const cover = "https://abc.public.blob.vercel-storage.com/cover.png";
    expect(normalizeImageUrl(cover, "")).toBe(cover);
    expect(normalizeImageUrl("/images/a.svg", "")).toBe("/images/a.svg");
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/lib/api/image-url.test.ts`
Expected: FAIL，找不到模块 `./image-url`。

- [ ] **Step 3: 实现 `src/lib/api/image-url.ts`**

规则：

- `isAllowedImageHost`：先转小写；等于 `avatars.githubusercontent.com`，或 `endsWith(BLOB_HOST_SUFFIX)` 且长度大于后缀长度（必须有子域名标签）。
- `validateProxyImageUrl`：`raw` 为 null / trim 后为空 → 400 `"缺少 url 参数"`；`new URL` 抛错 → 400 `"图片地址无效"`；`protocol !== "https:"`、`username`/`password` 非空、`hash` 非空、`port` 非空 → 均 400 `"图片地址无效"`；`isAllowedImageHost(url.hostname)` 为 false → 403 `"不允许的图片域名"`；通过返回 `{ ok: true, url }`。
- `normalizeImageUrl`：`value` trim 后为空 / null → `null`；`base = baseUrl.trim().replace(/\/+$/, "")`；值以 `/` 开头 → `base ? base + value : value`；否则尝试 `new URL(value)`，若 `protocol === "https:"`、主机在白名单且 `base` 非空 → 返回 `${base}/api/v1/images?url=${encodeURIComponent(value)}`；其他一律原样返回值（含 base 为空的情况）。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run src/lib/api/image-url.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add src/lib/api/image-url.ts src/lib/api/image-url.test.ts
git commit -m "feat: add image url allowlist and proxy normalization helpers"
```

---

### Task 3: 响应序列化

**Files:**
- Create: `src/lib/api/serialize.ts`
- Test: `src/lib/api/serialize.test.ts`

**Interfaces:**
- Consumes: `normalizeImageUrl`（Task 2，`./image-url`）
- Produces:
  - `export type ApiTag = { id: string; name: string; slug: string; color: string }`
  - `export type PublicTag = { id: string; name: string; slug: string; description: string | null; color: string; postCount: number }`
  - `export type ApiPostListItem = { id: string; title: string; slug: string; excerpt: string | null; coverImage: string | null; publishedAt: string | null; createdAt: string; readingTime: number | null; viewCount: number; tags: ApiTag[]; author: { name: string | null; image: string | null } }`
  - `export type ApiPostDetail = { id: string; title: string; slug: string; content: string; excerpt: string | null; coverImage: string | null; publishedAt: string | null; createdAt: string; updatedAt: string; readingTime: number | null; viewCount: number; tags: ApiTag[]; author: { name: string | null; image: string | null; bio: string | null } }`
  - `export type ApiSite = { siteTitle: string; siteDescription: string; defaultCoverImage: string | null }`
  - `export type ApiTagWithCount = { id: string; name: string; slug: string; description: string | null; color: string; postCount: number }`
  - 输入源类型：`PostListItemSource`（同 `ApiPostListItem` 的字段，但 `publishedAt`/`createdAt` 为 `Date | null`/`Date`，`tags` 为 `{ tag: ApiTag }[]`）、`PostDetailSource`（字段同上 + `content`、`updatedAt: Date`、`author.bio`，`tags` 为 `{ tag: ApiTag }[]`）
  - `export function serializePostSummary(post: PostListItemSource, options: { baseUrl: string }): ApiPostListItem`
  - `export function serializePostDetail(post: PostDetailSource, options: { baseUrl: string; viewCount: number }): ApiPostDetail`
  - `export function serializeSite(settings: { siteTitle: string; siteDescription: string; defaultCoverImage: string | null }, options: { baseUrl: string }): ApiSite`
  - `export function serializeTag(tag: PublicTag): ApiTagWithCount`

- [ ] **Step 1: 写失败测试 `src/lib/api/serialize.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { serializePostDetail, serializePostSummary, serializeSite, serializeTag } from "./serialize";

const BASE = "https://blog.example.com";
const tag = { id: "t1", name: "Next.js", slug: "nextjs", color: "#000000", description: null };
const cover = "https://abc.public.blob.vercel-storage.com/c.png";
const createdAt = new Date("2026-12-01T00:00:00.000Z");

const summarySource = {
  id: "p1",
  title: "标题",
  slug: "hello",
  excerpt: null,
  coverImage: cover,
  publishedAt: new Date("2026-12-20T01:00:00.000Z"),
  createdAt,
  readingTime: 8,
  viewCount: 1280,
  tags: [{ tag }],
  author: { name: "陈博", image: "/images/avatar-admin.svg" },
};

describe("serializePostSummary", () => {
  it("maps fields, flattens tags and normalizes urls", () => {
    expect(serializePostSummary(summarySource, { baseUrl: BASE })).toEqual({
      id: "p1",
      title: "标题",
      slug: "hello",
      excerpt: null,
      coverImage: `${BASE}/api/v1/images?url=${encodeURIComponent(cover)}`,
      publishedAt: "2026-12-20T01:00:00.000Z",
      createdAt: "2026-12-01T00:00:00.000Z",
      readingTime: 8,
      viewCount: 1280,
      tags: [{ id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" }],
      author: { name: "陈博", image: `${BASE}/images/avatar-admin.svg` },
    });
  });

  it("keeps null publishedAt and null coverImage", () => {
    const result = serializePostSummary(
      { ...summarySource, coverImage: null, publishedAt: null, tags: [], author: { name: null, image: null } },
      { baseUrl: BASE },
    );
    expect(result.coverImage).toBeNull();
    expect(result.publishedAt).toBeNull();
    expect(result.tags).toEqual([]);
    expect(result.author).toEqual({ name: null, image: null });
  });
});

describe("serializePostDetail", () => {
  it("keeps raw markdown content and uses the live viewCount", () => {
    const content = '# 标题\n\n<Callout type="info">\n提示\n</Callout>';
    const detail = serializePostDetail(
      {
        id: "p1",
        title: "标题",
        slug: "hello",
        content,
        excerpt: "摘要",
        coverImage: null,
        publishedAt: null,
        createdAt,
        updatedAt: new Date("2026-12-21T00:00:00.000Z"),
        readingTime: 8,
        tags: [{ tag }],
        author: { name: "陈博", image: null, bio: "简介" },
      },
      { baseUrl: BASE, viewCount: 42 },
    );
    expect(detail.content).toBe(content);
    expect(detail.viewCount).toBe(42);
    expect(detail.publishedAt).toBeNull();
    expect(detail.updatedAt).toBe("2026-12-21T00:00:00.000Z");
    expect(detail.author).toEqual({ name: "陈博", image: null, bio: "简介" });
    expect(detail.tags).toEqual([{ id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" }]);
  });
});

describe("serializeSite", () => {
  it("normalizes the default cover and keeps title/description", () => {
    expect(
      serializeSite(
        { siteTitle: "墨栈 InkStack", siteDescription: "desc", defaultCoverImage: "/images/cover.svg" },
        { baseUrl: BASE },
      ),
    ).toEqual({
      siteTitle: "墨栈 InkStack",
      siteDescription: "desc",
      defaultCoverImage: `${BASE}/images/cover.svg`,
    });
  });
});

describe("serializeTag", () => {
  it("keeps description and postCount", () => {
    expect(serializeTag({ ...tag, description: "描述", postCount: 3 })).toEqual({
      id: "t1",
      name: "Next.js",
      slug: "nextjs",
      color: "#000000",
      description: "描述",
      postCount: 3,
    });
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/lib/api/serialize.test.ts`
Expected: FAIL，找不到模块 `./serialize`。

- [ ] **Step 3: 实现 `src/lib/api/serialize.ts`**

规则：

- `serializePostSummary`：`tags` 拍平为 `post.tags.map(({ tag }) => ({ id: tag.id, name: tag.name, slug: tag.slug, color: tag.color }))`；`coverImage`、`author.image` 走 `normalizeImageUrl(v, baseUrl)`；日期转 `toISOString()`，`publishedAt` 为 null 保持 null；`content` 不出现。
- `serializePostDetail`：在 summary 字段基础上加 `content`（原样输出，不做任何替换）与 `updatedAt`（ISO）；`viewCount` 使用 `options.viewCount`（覆盖缓存中的旧值）；`author` 含 `bio`。
- `serializeSite`：`defaultCoverImage` 走 `normalizeImageUrl(settings.defaultCoverImage, baseUrl)`。
- `serializeTag`：返回 `{ id, name, slug, description, color, postCount }`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run src/lib/api/serialize.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add src/lib/api/serialize.ts src/lib/api/serialize.test.ts
git commit -m "feat: add api response serializers"
```

---

### Task 4: 公开数据查询与缓存辅助函数

**Files:**
- Modify: `src/lib/posts.ts`（导出 `GetPostsOptions`；新增 `getPublicTags`、`getPublishedPostBySlug`、`getPostViewCount`）
- Create: `src/lib/api/queries.ts`
- Test: `src/lib/api/queries.test.ts`、`src/lib/posts.public.test.ts`

**Interfaces:**
- Consumes: `db`（`@/lib/db`）、React `cache`、Task 3 的 `PublicTag` 类型（仅 `import type`）、现有 `getPosts`（`@/lib/posts`）、`next/cache` 的 `cacheLife` / `cacheTag`
- Produces:
  - `src/lib/posts.ts`：
    - `export interface GetPostsOptions { page?: number; pageSize?: number; tagSlug?: string; search?: string; published?: boolean }`（与现有内部定义一致，仅加 `export`）
    - `export const getPublicTags: () => Promise<PublicTag[]>`（用 React `cache` 包裹）
    - `export const getPublishedPostBySlug: (slug: string) => Promise<{ id: string; title: string; slug: string; content: string; excerpt: string | null; coverImage: string | null; publishedAt: Date | null; createdAt: Date; updatedAt: Date; readingTime: number | null; tags: { tag: { id: string; name: string; slug: string; color: string } }[]; author: { name: string | null; image: string | null; bio: string | null } } | null>`（用 React `cache` 包裹；注意 SQL select 不取 `viewCount`、不取评论/点赞）
    - `export async function getPostViewCount(postId: string): Promise<number | null>`
  - `src/lib/api/queries.ts`：
    - `export async function getCachedPosts(options: GetPostsOptions)`
    - `export async function getCachedPublicTags(): Promise<PublicTag[]>`
    - `export async function getCachedPublishedPostBySlug(slug: string)`
    - 三者函数体第一行都是 `"use cache"`，调用 `cacheTag("posts")` 与 `cacheLife({ revalidate: 3600, stale: 3600, expire: 86400 })` 后转调对应非缓存函数。

- [ ] **Step 1: 写失败测试 `src/lib/posts.public.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany, findFirst, findUnique } = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  findUnique: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    tag: { findMany },
    post: { findFirst, findUnique, findMany: vi.fn(), count: vi.fn() },
  },
}));

import { getPostViewCount, getPublicTags, getPublishedPostBySlug } from "./posts";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getPublicTags", () => {
  it("drops tags without published posts and sorts by postCount desc then name asc", async () => {
    findMany.mockResolvedValue([
      { id: "t1", name: "React", slug: "react", description: null, color: "#0ea5e9", posts: [{ postId: "p1" }] },
      { id: "t2", name: "CSS", slug: "css", description: "样式", color: "#db2777", posts: [{ postId: "p2" }, { postId: "p3" }] },
      { id: "t3", name: "草稿标签", slug: "draft-only", description: null, color: "#000000", posts: [] },
      { id: "t4", name: "Axios", slug: "axios", description: null, color: "#111111", posts: [{ postId: "p4" }] },
    ]);

    const result = await getPublicTags();

    expect(result).toEqual([
      { id: "t2", name: "CSS", slug: "css", description: "样式", color: "#db2777", postCount: 2 },
      { id: "t4", name: "Axios", slug: "axios", description: null, color: "#111111", postCount: 1 },
      { id: "t1", name: "React", slug: "react", description: null, color: "#0ea5e9", postCount: 1 },
    ]);
    const args = findMany.mock.calls[0][0];
    expect(args.select.posts.where).toEqual({ post: { published: true } });
  });
});

describe("getPublishedPostBySlug", () => {
  it("filters by slug and published: true", async () => {
    findFirst.mockResolvedValue(null);
    await getPublishedPostBySlug("frontend-trends-2027-draft");
    expect(findFirst.mock.calls[0][0].where).toEqual({
      slug: "frontend-trends-2027-draft",
      published: true,
    });
  });
});

describe("getPostViewCount", () => {
  it("returns the stored count or null when the post is missing", async () => {
    findUnique.mockResolvedValueOnce({ viewCount: 42 });
    await expect(getPostViewCount("p1")).resolves.toBe(42);
    findUnique.mockResolvedValueOnce(null);
    await expect(getPostViewCount("missing")).resolves.toBeNull();
  });
});
```

- [ ] **Step 2: 写失败测试 `src/lib/api/queries.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { cacheLife, cacheTag } = vi.hoisted(() => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
}));
vi.mock("next/cache", () => ({ cacheLife, cacheTag }));

const { getPosts, getPublicTags, getPublishedPostBySlug } = vi.hoisted(() => ({
  getPosts: vi.fn(),
  getPublicTags: vi.fn(),
  getPublishedPostBySlug: vi.fn(),
}));
vi.mock("@/lib/posts", () => ({ getPosts, getPublicTags, getPublishedPostBySlug }));

import {
  getCachedPosts,
  getCachedPublishedPostBySlug,
  getCachedPublicTags,
} from "./queries";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("cached query wrappers", () => {
  it("getCachedPosts forwards options and tags the posts cache", async () => {
    const result = { posts: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 0 } };
    getPosts.mockResolvedValue(result);

    await expect(
      getCachedPosts({ page: 1, pageSize: 10, tagSlug: "nextjs", search: "cache", published: true }),
    ).resolves.toBe(result);
    expect(getPosts).toHaveBeenCalledWith({
      page: 1,
      pageSize: 10,
      tagSlug: "nextjs",
      search: "cache",
      published: true,
    });
    expect(cacheTag).toHaveBeenCalledWith("posts");
    expect(cacheLife).toHaveBeenCalledWith({ revalidate: 3600, stale: 3600, expire: 86400 });
  });

  it("getCachedPublicTags and getCachedPublishedPostBySlug tag the posts cache", async () => {
    getPublicTags.mockResolvedValue([]);
    getPublishedPostBySlug.mockResolvedValue(null);

    await getCachedPublicTags();
    await getCachedPublishedPostBySlug("hello");

    expect(getPublicTags).toHaveBeenCalledTimes(1);
    expect(getPublishedPostBySlug).toHaveBeenCalledWith("hello");
    expect(cacheTag).toHaveBeenCalledTimes(2);
    expect(cacheTag).toHaveBeenNthCalledWith(1, "posts");
    expect(cacheTag).toHaveBeenNthCalledWith(2, "posts");
  });
});
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npx vitest run src/lib/posts.public.test.ts src/lib/api/queries.test.ts`
Expected: FAIL，缺少 `getPublicTags` / 找不到 `./queries`。

- [ ] **Step 4: 实现 `src/lib/posts.ts` 增补与 `src/lib/api/queries.ts`**

`src/lib/posts.ts`（只做新增，不改现有函数行为）：

- 给现有 `interface GetPostsOptions` 加 `export`。
- `getPublicTags = cache(async () => { ... })`：`db.tag.findMany({ select: { id: true, name: true, slug: true, description: true, color: true, posts: { where: { post: { published: true } }, select: { postId: true } } }, orderBy: { name: "asc" } })`；映射为 `PublicTag`（`postCount: posts.length`）；过滤 `postCount > 0`；按 `postCount` 降序、`name` 升序（用 `localeCompare` 或字典序）排序。
- `getPublishedPostBySlug = cache(async (slug: string) => db.post.findFirst({ where: { slug, published: true }, select: { ... } }))`：select 字段为 `id, title, slug, content, excerpt, coverImage, publishedAt, createdAt, updatedAt, readingTime`，`tags: { include: { tag: { select: { id: true, name: true, slug: true, color: true } } } }`，`author: { select: { name: true, image: true, bio: true } }`；不要取 `viewCount`、comments、likes、bookmarks。
- `getPostViewCount(postId)`：`db.post.findUnique({ where: { id: postId }, select: { viewCount: true } })`，返回 `row?.viewCount ?? null`。
- `PublicTag` 通过 `import type { PublicTag } from "@/lib/api/serialize";` 引入（仅类型导入，避免运行时循环依赖）。

`src/lib/api/queries.ts`：三个 `"use cache"` 辅助函数，函数体内依次 `cacheTag("posts"); cacheLife({ revalidate: 3600, stale: 3600, expire: 86400 });` 后 `return getPosts(options)` / `getPublicTags()` / `getPublishedPostBySlug(slug)`。

- [ ] **Step 5: 运行测试确认通过**

Run: `npx vitest run src/lib/posts.public.test.ts src/lib/api/queries.test.ts`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add src/lib/posts.ts src/lib/posts.public.test.ts src/lib/api/queries.ts src/lib/api/queries.test.ts
git commit -m "feat: add public post/tag queries and cached api query helpers"
```

---

### Task 5: 只读接口 Route Handlers（site / tags / posts / posts/[slug]）

**Files:**
- Create: `src/app/api/v1/site/route.ts`
- Create: `src/app/api/v1/tags/route.ts`
- Create: `src/app/api/v1/posts/route.ts`
- Create: `src/app/api/v1/posts/[slug]/route.ts`
- Test: `src/lib/api/routes.test.ts`

**Interfaces:**
- Consumes: Task 1 `parsePostListQuery` / `parsePostSlug`、Task 2/3 序列化函数、Task 4 `getCachedPosts` / `getCachedPublicTags` / `getCachedPublishedPostBySlug` / `getPostViewCount` / `incrementViewCount`、`getSiteSettings`（`@/lib/settings`）、`connection`（`next/server`）
- Produces（HTTP 契约，小程序端依赖）:
  - `GET /api/v1/site` → 200 `{ data: ApiSite }`
  - `GET /api/v1/tags` → 200 `{ data: ApiTagWithCount[] }`
  - `GET /api/v1/posts` → 200 `{ data: ApiPostListItem[], pagination }` 或 400 `{ error }`
  - `GET /api/v1/posts/[slug]` → 200 `{ data: ApiPostDetail }`、400 `{ error }`、404 `{ error: "文章不存在" }`
  - 所有 handler 的 `baseUrl` 取 `process.env.NEXT_PUBLIC_APP_URL ?? ""`。

- [ ] **Step 1: 写失败测试 `src/lib/api/routes.test.ts`**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));
vi.mock("@/lib/settings", () => ({ getSiteSettings: vi.fn() }));
vi.mock("@/lib/api/queries", () => ({
  getCachedPosts: vi.fn(),
  getCachedPublicTags: vi.fn(),
  getCachedPublishedPostBySlug: vi.fn(),
}));
vi.mock("@/lib/posts", () => ({
  getPostViewCount: vi.fn(),
  incrementViewCount: vi.fn(async () => {}),
}));

import { GET as getPostDetail } from "@/app/api/v1/posts/[slug]/route";
import { GET as getPostsRoute } from "@/app/api/v1/posts/route";
import { GET as getSiteRoute } from "@/app/api/v1/site/route";
import { GET as getTagsRoute } from "@/app/api/v1/tags/route";
import { getCachedPosts, getCachedPublishedPostBySlug, getCachedPublicTags } from "@/lib/api/queries";
import { getPostViewCount, incrementViewCount } from "@/lib/posts";
import { getSiteSettings } from "@/lib/settings";

const BASE = "https://blog.example.com";
const createdAt = "2026-12-01T00:00:00.000Z";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", BASE);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/v1/site", () => {
  it("returns serialized site settings", async () => {
    vi.mocked(getSiteSettings).mockResolvedValue({
      siteTitle: "墨栈 InkStack",
      siteDescription: "desc",
      defaultCoverImage: "/images/cover.svg",
      navLinks: [{ label: "首页", href: "/" }],
    });
    const res = await getSiteRoute();
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: {
        siteTitle: "墨栈 InkStack",
        siteDescription: "desc",
        defaultCoverImage: `${BASE}/images/cover.svg`,
      },
    });
  });
});

describe("GET /api/v1/tags", () => {
  it("returns tags with counts", async () => {
    vi.mocked(getCachedPublicTags).mockResolvedValue([
      { id: "t1", name: "Next.js", slug: "nextjs", description: null, color: "#000000", postCount: 2 },
    ]);
    const res = await getTagsRoute();
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: [{ id: "t1", name: "Next.js", slug: "nextjs", description: null, color: "#000000", postCount: 2 }],
    });
  });
});

describe("GET /api/v1/posts", () => {
  it("rejects invalid query with 400 without querying", async () => {
    const res = await getPostsRoute(new Request(`${BASE}/api/v1/posts?pageSize=21`));
    expect(res.status).toBe(400);
    expect(getCachedPosts).not.toHaveBeenCalled();
  });

  it("forwards filters and returns serialized list with pagination", async () => {
    vi.mocked(getCachedPosts).mockResolvedValue({
      posts: [
        {
          id: "p1",
          title: "标题",
          slug: "hello",
          excerpt: null,
          coverImage: "/images/cover.svg",
          publishedAt: new Date("2026-12-20T01:00:00.000Z"),
          createdAt: new Date(createdAt),
          readingTime: 8,
          viewCount: 10,
          tags: [{ tag: { id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" } }],
          author: { id: "u1", name: "陈博", image: null },
          _count: { comments: 0, likes: 0 },
        },
      ],
      pagination: { page: 2, pageSize: 5, total: 6, totalPages: 2 },
    } as never);

    const res = await getPostsRoute(
      new Request(`${BASE}/api/v1/posts?page=2&pageSize=5&tag=nextjs&search=cache`),
    );

    expect(res.status).toBe(200);
    expect(getCachedPosts).toHaveBeenCalledWith({
      page: 2,
      pageSize: 5,
      tagSlug: "nextjs",
      search: "cache",
      published: true,
    });
    const body = await res.json();
    expect(body.pagination).toEqual({ page: 2, pageSize: 5, total: 6, totalPages: 2 });
    expect(body.data[0]).toMatchObject({
      id: "p1",
      slug: "hello",
      coverImage: `${BASE}/images/cover.svg`,
      createdAt,
      tags: [{ id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" }],
      author: { name: "陈博", image: null },
    });
  });
});

describe("GET /api/v1/posts/[slug]", () => {
  const detailSource = {
    id: "p1",
    title: "标题",
    slug: "hello",
    content: "# 标题\n\n正文",
    excerpt: "摘要",
    coverImage: null,
    publishedAt: new Date("2026-12-20T01:00:00.000Z"),
    createdAt: new Date(createdAt),
    updatedAt: new Date("2026-12-21T00:00:00.000Z"),
    readingTime: 8,
    tags: [],
    author: { name: "陈博", image: null, bio: null },
  };

  it("returns 404 for missing or draft posts without incrementing views", async () => {
    vi.mocked(getCachedPublishedPostBySlug).mockResolvedValue(null);
    const res = await getPostDetail(
      new Request(`${BASE}/api/v1/posts/frontend-trends-2027-draft`),
      { params: Promise.resolve({ slug: "frontend-trends-2027-draft" }) },
    );
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "文章不存在" });
    expect(incrementViewCount).not.toHaveBeenCalled();
  });

  it("returns live pre-increment viewCount and increments asynchronously", async () => {
    vi.mocked(getCachedPublishedPostBySlug).mockResolvedValue(detailSource);
    vi.mocked(getPostViewCount).mockResolvedValue(42);

    const res = await getPostDetail(new Request(`${BASE}/api/v1/posts/hello`), {
      params: Promise.resolve({ slug: "hello" }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.content).toBe(detailSource.content);
    expect(body.data.viewCount).toBe(42);
    expect(incrementViewCount).toHaveBeenCalledWith("p1");
  });

  it("still returns 200 when incrementViewCount fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getCachedPublishedPostBySlug).mockResolvedValue(detailSource);
    vi.mocked(getPostViewCount).mockResolvedValue(42);
    vi.mocked(incrementViewCount).mockRejectedValueOnce(new Error("db down"));

    const res = await getPostDetail(new Request(`${BASE}/api/v1/posts/hello`), {
      params: Promise.resolve({ slug: "hello" }),
    });

    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(errorSpy).toHaveBeenCalled());
    errorSpy.mockRestore();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/lib/api/routes.test.ts`
Expected: FAIL，找不到 route 模块。

- [ ] **Step 3: 实现 4 个 Route Handler**

- `src/app/api/v1/site/route.ts`：`GET()` 调 `getSiteSettings()` → `Response.json({ data: serializeSite(settings, { baseUrl }) })`。
- `src/app/api/v1/tags/route.ts`：`GET()` 调 `getCachedPublicTags()` → `Response.json({ data: tags.map(serializeTag) })`。
- `src/app/api/v1/posts/route.ts`：`GET(request: Request)` 用 `new URL(request.url).searchParams` 调 `parsePostListQuery`；失败返回 `Response.json({ error }, { status: 400 })`；成功调 `getCachedPosts({ page, pageSize, tagSlug: tag, search, published: true })` → `Response.json({ data: posts.map((p) => serializePostSummary(p, { baseUrl })), pagination })`。
- `src/app/api/v1/posts/[slug]/route.ts`：签名 `export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> })`；`const { slug } = await params`；`parsePostSlug` 失败 → 400；`await connection()`；`getCachedPublishedPostBySlug(slug)` 为 null → `Response.json({ error: "文章不存在" }, { status: 404 })`；`const viewCount = (await getPostViewCount(post.id)) ?? 0`；`incrementViewCount(post.id).catch((error) => console.error("Failed to increment view count:", error))`（不 await）；返回 `Response.json({ data: serializePostDetail(post, { baseUrl, viewCount }) })`。
- 四个文件里的 `baseUrl` 统一写 `process.env.NEXT_PUBLIC_APP_URL ?? ""`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run src/lib/api/routes.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add src/app/api/v1 src/lib/api/routes.test.ts
git commit -m "feat: add read-only /api/v1 routes for site, tags and posts"
```

---

### Task 6: 同域图片代理接口

**Files:**
- Create: `src/lib/api/proxy.ts`
- Create: `src/app/api/v1/images/route.ts`
- Test: `src/lib/api/proxy.test.ts`

**Interfaces:**
- Consumes: Task 2 `validateProxyImageUrl`（`./image-url`）
- Produces:
  - `export const PROXY_TIMEOUT_MS = 8000`
  - `export const PROXY_MAX_BYTES = 5 * 1024 * 1024`
  - `export const PROXY_CACHE_CONTROL = "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400"`
  - `export async function handleProxyImage(rawUrl: string | null, fetchImpl?: typeof fetch): Promise<Response>`
  - `GET /api/v1/images?url=<encoded>` → 200 图片字节；400 / 403 / 404 / 502 `{ error }`

- [ ] **Step 1: 写失败测试 `src/lib/api/proxy.test.ts`**

```ts
import { describe, expect, it, vi } from "vitest";
import { GET as getImageRoute } from "@/app/api/v1/images/route";
import { handleProxyImage, PROXY_CACHE_CONTROL } from "./proxy";

const OK_URL = "https://abc.public.blob.vercel-storage.com/c.png";

function imageResponse(bytes = new Uint8Array([1, 2, 3]), headers: Record<string, string> = {}) {
  return new Response(bytes, { status: 200, headers: { "content-type": "image/png", ...headers } });
}

describe("handleProxyImage", () => {
  it("rejects missing or invalid urls without fetching", async () => {
    const fetchImpl = vi.fn();
    expect((await handleProxyImage(null, fetchImpl as unknown as typeof fetch)).status).toBe(400);
    expect((await handleProxyImage("https://evil.com/a.png", fetchImpl as unknown as typeof fetch)).status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns image bytes with content type, cache and nosniff headers", async () => {
    const fetchImpl = vi.fn(async () => imageResponse());
    const res = await handleProxyImage(OK_URL, fetchImpl as unknown as typeof fetch);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe(PROXY_CACHE_CONTROL);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(fetchImpl).toHaveBeenCalledWith(
      new URL(OK_URL),
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it("rejects redirects, non-image responses and upstream errors with 502", async () => {
    const redirect = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://evil.com/x" } }));
    expect((await handleProxyImage(OK_URL, redirect as unknown as typeof fetch)).status).toBe(502);
    const html = vi.fn(async () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } }));
    expect((await handleProxyImage(OK_URL, html as unknown as typeof fetch)).status).toBe(502);
    const err = vi.fn(async () => new Response("nope", { status: 500 }));
    expect((await handleProxyImage(OK_URL, err as unknown as typeof fetch)).status).toBe(502);
  });

  it("passes through upstream 404", async () => {
    const notFound = vi.fn(async () => new Response(null, { status: 404 }));
    expect((await handleProxyImage(OK_URL, notFound as unknown as typeof fetch)).status).toBe(404);
  });

  it("rejects bodies larger than 5MB", async () => {
    const big = vi.fn(async () => imageResponse(new Uint8Array(5 * 1024 * 1024 + 1)));
    expect((await handleProxyImage(OK_URL, big as unknown as typeof fetch)).status).toBe(502);
  });

  it("returns 502 when fetch throws (network error or timeout)", async () => {
    const boom = vi.fn(async () => {
      throw new Error("timeout");
    });
    expect((await handleProxyImage(OK_URL, boom as unknown as typeof fetch)).status).toBe(502);
  });
});

describe("GET /api/v1/images", () => {
  it("returns 400 when url param is missing", async () => {
    const res = await getImageRoute(new Request("https://blog.example.com/api/v1/images"));
    expect(res.status).toBe(400);
  });

  it("returns 403 for a non-allowlisted host", async () => {
    const res = await getImageRoute(
      new Request("https://blog.example.com/api/v1/images?url=https%3A%2F%2Fevil.com%2Fa.png"),
    );
    expect(res.status).toBe(403);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/lib/api/proxy.test.ts`
Expected: FAIL，找不到模块 `./proxy` 与 `@/app/api/v1/images/route`。

- [ ] **Step 3: 实现 `src/lib/api/proxy.ts` 与 `src/app/api/v1/images/route.ts`**

`handleProxyImage(rawUrl, fetchImpl = fetch)` 行为：

1. `validateProxyImageUrl(rawUrl)` 失败 → `Response.json({ error }, { status })`（400 / 403）。
2. `fetchImpl(url, { redirect: "manual", signal: AbortSignal.timeout(PROXY_TIMEOUT_MS), headers: { Accept: "image/*" } })`；抛错 → 502 `{ error: "图片获取失败" }`。
3. 状态码 3xx 或非 200：`404` → 404 `{ error: "图片不存在" }`；其他 → 502 `{ error: "图片获取失败" }`。
4. `content-type` 小写后不以 `image/` 开头 → 502 `{ error: "上游返回的不是图片" }`。
5. 读取 `arrayBuffer()`；字节数 `> PROXY_MAX_BYTES` → 502 `{ error: "图片过大" }`。
6. 返回 `new Response(buffer, { status: 200, headers: { "Content-Type": contentType, "Cache-Control": PROXY_CACHE_CONTROL, "X-Content-Type-Options": "nosniff" } })`。

`src/app/api/v1/images/route.ts`：`GET(request: Request)` 取 `new URL(request.url).searchParams.get("url")` 传给 `handleProxyImage`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run src/lib/api/proxy.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add src/lib/api/proxy.ts src/lib/api/proxy.test.ts src/app/api/v1/images/route.ts
git commit -m "feat: add same-origin image proxy endpoint"
```

---

### Task 7: README 与整体验证

**Files:**
- Modify: `README.md`

**Interfaces:**
- Consumes: Task 1–6 的全部接口
- Produces: 主仓库文档中的接口说明与小程序仓库指引

- [ ] **Step 1: 更新 `README.md`**

在「目录结构」之后、部署章节之前（或文档末尾同级标题）新增「## 微信小程序（只读）」小节，内容包含：

- 小程序仓库：与主仓库平级的独立仓库 `inkstack-miniprogram`（Taro + React + TypeScript），设计文档：`docs/superpowers/specs/2026-12-27-wechat-miniprogram-design.md`。
- 接口列表表格：

| 接口 | 说明 |
| --- | --- |
| `GET /api/v1/site` | 站点标题、描述、默认封面（图片已归一化） |
| `GET /api/v1/tags` | 有已发布文章的标签及文章数 |
| `GET /api/v1/posts?page=&pageSize=&tag=&search=` | 已发布文章列表（分页、标签、搜索） |
| `GET /api/v1/posts/[slug]` | 已发布文章详情（原始 Markdown 正文，调用后累加浏览量） |
| `GET /api/v1/images?url=` | 同域图片代理（白名单：Vercel Blob、GitHub 头像） |

- 说明：接口缓存沿用 `posts` / `site-settings` 缓存标签；生产环境需配置 `NEXT_PUBLIC_APP_URL=https://<已备案域名>`，接口返回的封面/头像才会被改写为同域代理地址。

- [ ] **Step 2: 运行全部自动化检查**

Run: `npm test`
Expected: 所有测试文件通过。

Run: `npm run lint`
Expected: 无错误。

Run: `npx tsc --noEmit`
Expected: 无类型错误。

Run: `npm run build`
Expected: 构建成功（`prisma migrate deploy && next build` 正常完成）。

- [ ] **Step 3: 本地 curl 冒烟验证**

先在有数据库的本地环境启动 `npm run dev`（另开终端），然后：

```bash
curl -s http://localhost:3000/api/v1/site
curl -s http://localhost:3000/api/v1/tags
curl -s "http://localhost:3000/api/v1/posts?page=1&pageSize=2"
curl -s -o /dev/null -w "%{http_code}\n" "http://localhost:3000/api/v1/posts?pageSize=21"          # 期望 400
curl -s http://localhost:3000/api/v1/posts/nextjs-16-cache-components-guide | head -c 400           # 期望含 data.content 原始 Markdown
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/v1/posts/frontend-trends-2027-draft  # 期望 404
curl -s -o /dev/null -w "%{http_code}\n" "http://localhost:3000/api/v1/images?url=https%3A%2F%2Fevil.com%2Fa.png"  # 期望 403
```

再验证：连续请求两次详情接口，`viewCount` 应变化（累加前的实时值）；在后台修改文章标题或站点设置后，对应接口返回新值（缓存标签失效生效）。

- [ ] **Step 4: 提交**

```bash
git add README.md
git commit -m "docs: document read-only mini program api"
```
