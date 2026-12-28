# 小程序内容发现 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为小程序补齐内容发现能力：首页「最新 / 热门 / 精选」切换与搜索历史、文章详情页相关文章、作者主页，对应 `/api/v1` 接口扩展。

**Architecture:** 主仓库 `fullstack-blog` 扩展 `parsePostListQuery`（sort/featured）与 `getPosts` 排序过滤，新增 `src/lib/api/discovery.ts`（相关文章 / 作者资料 / 作者文章查询）与 `serializeAuthorProfile`，新增 3 个公开路由；`ApiPostDetail.author` 增加 `id`。小程序扩展 `services/api.ts`、`usePostList`，新增 `search-history` 工具、`RelatedPosts` 组件与 `pages/author` 页面，首页加 tab 与搜索历史。

**Tech Stack:** Next.js 16 Route Handlers、Prisma 7、vitest；Taro 4 + React + TypeScript、vitest。

**Spec:** `docs/superpowers/specs/2026-12-28-miniprogram-discovery-design.md`

## Global Constraints

- 两个仓库：主仓库 `fullstack-blog/`（当前分支 `feat/miniprogram-discovery`）；小程序仓库 `../inkstack-miniprogram/`（分支 `feat/miniprogram`）。各任务提交命令在对应仓库执行。
- 不新增数据库迁移；`sort` / `featured` / 相关文章 / 作者接口全部实时查询或沿用现有缓存机制，Route Handler 不调用 `updateTag` / `revalidateTag`。
- **`GET /api/v1/posts` 默认行为不变**：不带 `sort` / `featured` 时不产生这两个键（保持现有测试断言与响应语义），仍按 `publishedAt` 倒序。
- 错误文案：`"sort 参数无效"`、`"featured 参数无效"`、`"limit 参数无效"`、`"无效的作者标识"`、`"作者不存在"`、`"文章不存在"`、`"无效的文章标识"`、分页沿用 `"page 参数无效"` / `"pageSize 取值范围为 1–20"`；意外异常 500 `{ error: "加载失败，请稍后重试" }`。
- 所有新接口为公开只读（不要求 Bearer）；只返回已发布文章。
- 相关文章：`limit` 默认 5，合法 1–10；当前文章无标签返回 `{ data: [] }`。
- 小程序：相关文章区块只在有数据时渲染（加载/失败静默）；作者主页未找到显示「作者不存在」；搜索历史存本地 key `inkstack_search_history`，最多 10 条，去重置顶。
- 每个任务只 `git add` 列出的文件，禁止 `git add -A`；commit message 以 `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>` 结尾。
- 小程序仓库开工前仍有未提交的无关文件（`babel.config.js`、`config/index.ts`、`project.config.json`、`src/pages/mine/index.config.ts`、`src/pages/mine/index.scss`、`design/`、`docs/`），不要动它们。

## Review Focus

- `sort` / `featured` 非法值返回 400 且不触发查询（Task 1 测试）。
- 相关文章不含当前文章本身、只含已发布文章；当前文章无标签返回空数组（Task 2 测试）。
- 作者不存在返回 404；作者文章列表只含已发布文章（Task 2、Task 3 测试）。
- 搜索历史去重、置顶、上限 10 条、清空、过滤非字符串项（Task 4 测试）。
- 现有列表接口默认行为不变：不带 sort/featured 时 `getCachedPosts` 收到的对象与现在一致（Task 1 既有 `routes.test` 断言保持通过）。

---

### Task 1: 列表接口 sort/featured 与参数解析扩展

**Files:**
- Modify: `src/lib/api/params.ts`
- Modify: `src/lib/api/params.test.ts`
- Modify: `src/lib/posts.ts`
- Modify: `src/lib/posts.public.test.ts`
- Modify: `src/app/api/v1/posts/route.ts`
- Modify: `src/lib/api/routes.test.ts`

**Interfaces:**
- Consumes: 现有 `parsePostListQuery`、`getPosts`、`getCachedPosts`。
- Produces:
  - `PostListQuery` 增加 `sort?: "latest" | "hot"`、`featured?: boolean`（仅当请求提供合法值时写入；缺省不出现在返回对象里）。
  - `export function parseRelatedLimit(params: URLSearchParams): ParseResult<number>`（缺省 5，合法 1–10）
  - `export function parseAuthorId(id: string): ParseResult<string>`（trim 非空且长度 ≤ 100）
  - `GetPostsOptions` 增加 `sort?: "latest" | "hot"; featured?: boolean`；`getPosts` 在 `sort === "hot"` 时 `orderBy: [{ viewCount: "desc" }, { publishedAt: "desc" }]`，否则 `{ publishedAt: "desc" }`；`featured === true` 时 `where` 增加 `featured: true`。
  - `/api/v1/posts` 路由把 `sort` / `featured` 透传给 `getCachedPosts`（有值才附带键）。

- [ ] **Step 1: Write failing params tests** — `src/lib/api/params.test.ts` 的 import 加入 `parseAuthorId, parseRelatedLimit`，新增：

```ts
describe("parsePostListQuery sort and featured", () => {
  it("accepts sort and featured values", () => {
    expect(
      parsePostListQuery(new URLSearchParams("sort=hot&featured=true")),
    ).toEqual({ ok: true, data: { page: 1, pageSize: 10, sort: "hot", featured: true } });
    expect(
      parsePostListQuery(new URLSearchParams("sort=latest&featured=false")),
    ).toEqual({ ok: true, data: { page: 1, pageSize: 10, sort: "latest", featured: false } });
  });

  it("omits sort and featured when absent", () => {
    expect(parsePostListQuery(new URLSearchParams())).toEqual({
      ok: true,
      data: { page: 1, pageSize: 10 },
    });
    expect(parsePostListQuery(new URLSearchParams("sort=%20&featured="))).toEqual({
      ok: true,
      data: { page: 1, pageSize: 10 },
    });
  });

  it.each(["bad", "HOT", "1"])("rejects invalid sort %s", (sort) => {
    expect(parsePostListQuery(new URLSearchParams({ sort })).ok).toBe(false);
  });

  it.each(["yes", "1", "TRUE"])("rejects invalid featured %s", (featured) => {
    expect(parsePostListQuery(new URLSearchParams({ featured })).ok).toBe(false);
  });
});

describe("parseRelatedLimit", () => {
  it("defaults to 5", () => {
    expect(parseRelatedLimit(new URLSearchParams())).toEqual({ ok: true, data: 5 });
  });

  it("parses valid limits", () => {
    expect(parseRelatedLimit(new URLSearchParams("limit=1"))).toEqual({ ok: true, data: 1 });
    expect(parseRelatedLimit(new URLSearchParams("limit=10"))).toEqual({ ok: true, data: 10 });
  });

  it.each(["0", "11", "1.5", "abc"])("rejects invalid limit %s", (limit) => {
    expect(parseRelatedLimit(new URLSearchParams({ limit })).ok).toBe(false);
  });
});

describe("parseAuthorId", () => {
  it("accepts a normal id", () => {
    expect(parseAuthorId("clxxxxxxxxxxxxxxxxx")).toEqual({
      ok: true,
      data: "clxxxxxxxxxxxxxxxxx",
    });
  });

  it.each(["", "   ", "a".repeat(101)])("rejects invalid author id %j", (id) => {
    expect(parseAuthorId(id).ok).toBe(false);
  });
});
```

- [ ] **Step 2: Write failing getPosts tests** — 在 `src/lib/posts.public.test.ts` 的 `vi.mock("@/lib/db", ...)` 的 `post` mock 需要能接收 `findMany` / `count` 调用（现有 mock 已含 `findMany: vi.fn(), count: vi.fn()`），新增：

```ts
import { getPosts } from "./posts";

describe("getPosts sort and featured", () => {
  it("orders by viewCount desc for hot and filters featured", async () => {
    post.findMany.mockResolvedValue([]);
    post.count.mockResolvedValue(0);

    await getPosts({ published: true, sort: "hot", featured: true });

    const args = post.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ published: true, featured: true });
    expect(args.orderBy).toEqual([{ viewCount: "desc" }, { publishedAt: "desc" }]);
  });

  it("keeps the default latest ordering without sort", async () => {
    post.findMany.mockResolvedValue([]);
    post.count.mockResolvedValue(0);

    await getPosts({ published: true });

    const args = post.findMany.mock.calls[0][0];
    expect(args.orderBy).toEqual({ publishedAt: "desc" });
    expect(args.where).toEqual({ published: true });
  });
});
```

（`posts.public.test.ts` 顶部已有 `import { getPostViewCount, getPublicTags, getPublishedPostBySlug } from "./posts";`，把 `getPosts` 加进该 import。）

- [ ] **Step 3: Write failing route forwarding test** — 在 `src/lib/api/routes.test.ts` 的 `describe("GET /api/v1/posts")` 中新增：

```ts
it("forwards sort and featured filters", async () => {
  vi.mocked(getCachedPosts).mockResolvedValue({ posts: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 0 } });
  const res = await getPostsRoute(new Request(`${BASE}/api/v1/posts?sort=hot&featured=true`));
  expect(res.status).toBe(200);
  expect(getCachedPosts).toHaveBeenCalledWith({
    page: 1,
    pageSize: 10,
    tagSlug: undefined,
    search: undefined,
    published: true,
    sort: "hot",
    featured: true,
  });
});
```

Run: `npx vitest run src/lib/api/params.test.ts src/lib/posts.public.test.ts src/lib/api/routes.test.ts`
Expected: FAIL。

- [ ] **Step 4: Implement**

- `src/lib/api/params.ts`：`parsePostListQuery` 解析 `sort`（trim 后非空时仅接受 `latest` / `hot`，否则 `{ ok: false, error: "sort 参数无效" }`，合法写入 `data.sort`）与 `featured`（trim 后非空时仅接受 `true` / `false` 并转 boolean，否则 `{ ok: false, error: "featured 参数无效" }`，合法写入 `data.featured`）；新增 `parseRelatedLimit`（缺省 5；`intStringSchema` 校验，1–10，错误文案 `"limit 参数无效"`）与 `parseAuthorId`（trim 非空且长度 ≤ 100，错误文案 `"无效的作者标识"`）。
- `src/lib/posts.ts`：`GetPostsOptions` 增加 `sort?: "latest" | "hot"; featured?: boolean`；`getPosts` 的 `where` 增加 `...(featured ? { featured: true } : {})`；`orderBy: sort === "hot" ? [{ viewCount: "desc" }, { publishedAt: "desc" }] : { publishedAt: "desc" }`。
- `src/app/api/v1/posts/route.ts`：

```ts
const { page, pageSize, tag, search, sort, featured } = parsed.data;
const { posts, pagination } = await getCachedPosts({
  page,
  pageSize,
  tagSlug: tag,
  search,
  published: true,
  ...(sort ? { sort } : {}),
  ...(featured !== undefined ? { featured } : {}),
});
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run src/lib/api/params.test.ts src/lib/posts.public.test.ts src/lib/api/routes.test.ts`
Expected: PASS（既有用例全部保持通过）。

- [ ] **Step 6: Commit**

```bash
git add src/lib/api/params.ts src/lib/api/params.test.ts src/lib/posts.ts src/lib/posts.public.test.ts src/app/api/v1/posts/route.ts src/lib/api/routes.test.ts
git commit -m "feat: support sort and featured filters on post list api" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 2: 作者 id 序列化与内容发现查询

**Files:**
- Modify: `src/lib/posts.ts`
- Modify: `src/lib/api/serialize.ts`
- Modify: `src/lib/api/serialize.test.ts`
- Modify: `src/lib/api/routes.test.ts`
- Create: `src/lib/api/discovery.ts`
- Test: `src/lib/api/discovery.test.ts`

**Interfaces:**
- Consumes: `db` from `@/lib/db`；`PostListItemSource` from `./serialize`。
- Produces:
  - `getPublishedPostBySlug` 的 author select 增加 `id: true`；`PostDetailSource.author` 与 `serializePostDetail` 输出的 author 增加 `id: string`。
  - `serialize.ts`：`export type AuthorProfile = { id: string; name: string | null; image: string | null; bio: string | null; postCount: number }`；`export function serializeAuthorProfile(profile: { id: string; name: string | null; image: string | null; bio: string | null; postCount: number }, options: { baseUrl: string }): AuthorProfile`（image 经 `normalizeImageUrl`）。
  - `discovery.ts`：
    - `export async function getRelatedPosts(postId: string, tagIds: string[], limit: number): Promise<PostListItemSource[]>`
    - `export async function getAuthorProfile(authorId: string): Promise<AuthorProfile | null>`
    - `export async function getAuthorPosts(authorId: string, options: { page: number; pageSize: number }): Promise<{ posts: PostListItemSource[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } }>`

- [ ] **Step 1: Update serializer tests to fail** — `src/lib/api/serialize.test.ts`：

- `serializePostDetail` 用例的 detail 源数据 `author` 改为 `{ id: "u1", name: "陈博", image: null, bio: "简介" }`，断言改为 `expect(detail.author).toEqual({ id: "u1", name: "陈博", image: null, bio: "简介" });`。
- 新增：

```ts
describe("serializeAuthorProfile", () => {
  it("normalizes the image and keeps fields", () => {
    expect(
      serializeAuthorProfile(
        { id: "u1", name: "陈博", image: "/images/avatar-admin.svg", bio: "简介", postCount: 3 },
        { baseUrl: BASE },
      ),
    ).toEqual({
      id: "u1",
      name: "陈博",
      image: `${BASE}/images/avatar-admin.svg`,
      bio: "简介",
      postCount: 3,
    });
  });
});
```

Run: `npx vitest run src/lib/api/serialize.test.ts`
Expected: FAIL。

- [ ] **Step 2: Implement serializer changes in `src/lib/api/serialize.ts`**

- `PostDetailSource.author` 类型改为 `{ id: string; name: string | null; image: string | null; bio: string | null }`；`serializePostDetail` 输出 `author: { id: post.author.id, name: ..., image: normalizeImageUrl(...), bio: ... }`。
- 新增 `AuthorProfile` 类型与 `serializeAuthorProfile`（如上）。
- 同步 `src/lib/posts.ts`：`getPublishedPostBySlug` 的 author select 改为 `{ select: { id: true, name: true, image: true, bio: true } }`。

Run: `npx vitest run src/lib/api/serialize.test.ts`
Expected: PASS。

- [ ] **Step 3: Update detail route test source** — `src/lib/api/routes.test.ts` 的 `detailSource.author` 改为 `{ id: "u1", name: "陈博", image: null, bio: null }`（现有断言用 `toMatchObject` / 字段级检查则无需改断言；如有 author 全等断言需同步）。

Run: `npx vitest run src/lib/api/routes.test.ts`
Expected: PASS。

- [ ] **Step 4: Write failing discovery tests** — 创建 `src/lib/api/discovery.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { postFindMany, postCount, userFindUnique } = vi.hoisted(() => ({
  postFindMany: vi.fn(),
  postCount: vi.fn(),
  userFindUnique: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    post: { findMany: postFindMany, count: postCount },
    user: { findUnique: userFindUnique },
  },
}));

import { getAuthorPosts, getAuthorProfile, getRelatedPosts } from "./discovery";

const createdAt = new Date("2026-12-01T00:00:00.000Z");

const postRow = {
  id: "p2",
  title: "相关文章",
  slug: "related-post",
  excerpt: null,
  coverImage: null,
  publishedAt: createdAt,
  createdAt,
  readingTime: 5,
  viewCount: 2,
  tags: [{ tag: { id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" } }],
  author: { name: "陈博", image: null },
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getRelatedPosts", () => {
  it("queries published posts sharing tags and excludes the current post", async () => {
    postFindMany.mockResolvedValue([postRow]);
    await expect(getRelatedPosts("p1", ["t1", "t2"], 5)).resolves.toEqual([postRow]);

    const args = postFindMany.mock.calls[0][0];
    expect(args.where).toEqual({
      published: true,
      id: { not: "p1" },
      tags: { some: { tagId: { in: ["t1", "t2"] } } },
    });
    expect(args.orderBy).toEqual({ publishedAt: "desc" });
    expect(args.take).toBe(5);
  });
});

describe("getAuthorProfile", () => {
  it("loads the user and counts published posts", async () => {
    userFindUnique.mockResolvedValue({ id: "u1", name: "陈博", image: "/images/a.svg", bio: "简介" });
    postCount.mockResolvedValue(3);

    await expect(getAuthorProfile("u1")).resolves.toEqual({
      id: "u1",
      name: "陈博",
      image: "/images/a.svg",
      bio: "简介",
      postCount: 3,
    });
    expect(userFindUnique).toHaveBeenCalledWith({
      where: { id: "u1" },
      select: { id: true, name: true, image: true, bio: true },
    });
    expect(postCount).toHaveBeenCalledWith({ where: { authorId: "u1", published: true } });
  });

  it("returns null when the user is missing", async () => {
    userFindUnique.mockResolvedValue(null);
    await expect(getAuthorProfile("missing")).resolves.toBeNull();
    expect(postCount).not.toHaveBeenCalled();
  });
});

describe("getAuthorPosts", () => {
  it("queries published posts by the author newest first", async () => {
    postFindMany.mockResolvedValue([postRow]);
    postCount.mockResolvedValue(1);

    await expect(getAuthorPosts("u1", { page: 2, pageSize: 10 })).resolves.toEqual({
      posts: [postRow],
      pagination: { page: 2, pageSize: 10, total: 1, totalPages: 1 },
    });

    const args = postFindMany.mock.calls[0][0];
    expect(args.where).toEqual({ authorId: "u1", published: true });
    expect(args.orderBy).toEqual({ publishedAt: "desc" });
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
  });
});
```

Run: `npx vitest run src/lib/api/discovery.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 5: Implement `src/lib/api/discovery.ts`**

- `getRelatedPosts(postId, tagIds, limit)`：`db.post.findMany({ where: { published: true, id: { not: postId }, tags: { some: { tagId: { in: tagIds } } } }, orderBy: { publishedAt: "desc" }, take: limit, include: { author: { select: { name: true, image: true } }, tags: { include: { tag: { select: { id: true, name: true, slug: true, color: true } } } } } })`，映射为 `PostListItemSource[]`（`id/title/slug/excerpt/coverImage/publishedAt/createdAt/readingTime/viewCount/tags/author`）。
- `getAuthorProfile(authorId)`：并行 `db.user.findUnique({ where: { id }, select: { id: true, name: true, image: true, bio: true } })` 与 `db.post.count({ where: { authorId, published: true } })`；user 为 null 返回 null，否则返回 profile。
- `getAuthorPosts(authorId, { page, pageSize })`：并行 `db.post.findMany({ where: { authorId, published: true }, orderBy: { publishedAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize, include: 同上 })` 与 `db.post.count({ where: { authorId, published: true } })`；返回映射 + pagination。

Run: `npx vitest run src/lib/api/discovery.test.ts src/lib/api/serialize.test.ts src/lib/api/routes.test.ts`
Expected: PASS。

- [ ] **Step 6: Commit**

```bash
git add src/lib/posts.ts src/lib/api/serialize.ts src/lib/api/serialize.test.ts src/lib/api/routes.test.ts src/lib/api/discovery.ts src/lib/api/discovery.test.ts
git commit -m "feat: add author id serialization and discovery queries" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 3: 相关文章与作者路由、主仓库文档

**Files:**
- Create: `src/app/api/v1/posts/[slug]/related/route.ts`
- Create: `src/app/api/v1/authors/[id]/route.ts`
- Create: `src/app/api/v1/authors/[id]/posts/route.ts`
- Test: `src/lib/api/discovery-routes.test.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: `parsePostSlug`、`parseRelatedLimit`、`parseAuthorId`、`parsePaginationQuery`（`@/lib/api/params`）；`getCachedPublishedPostBySlug`（`@/lib/api/queries`）；`getRelatedPosts`、`getAuthorProfile`、`getAuthorPosts`（`@/lib/api/discovery`）；`serializePostSummary`、`serializeAuthorProfile`（`@/lib/api/serialize`）。
- Produces:
  - `GET /api/v1/posts/[slug]/related?limit=` → 200 `{ data: ApiPostListItem[] }`；400 / 404 / 500
  - `GET /api/v1/authors/[id]` → 200 `{ data: AuthorProfile }`；400 / 404 / 500
  - `GET /api/v1/authors/[id]/posts?page=&pageSize=` → 200 `{ data: ApiPostListItem[], pagination }`；400 / 404 / 500

- [ ] **Step 1: Write failing route tests** — 创建 `src/lib/api/discovery-routes.test.ts`：

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));

const { getCachedPublishedPostBySlug } = vi.hoisted(() => ({
  getCachedPublishedPostBySlug: vi.fn(),
}));
vi.mock("@/lib/api/queries", () => ({ getCachedPublishedPostBySlug }));

const { getRelatedPosts, getAuthorProfile, getAuthorPosts } = vi.hoisted(() => ({
  getRelatedPosts: vi.fn(),
  getAuthorProfile: vi.fn(),
  getAuthorPosts: vi.fn(),
}));
vi.mock("@/lib/api/discovery", () => ({ getRelatedPosts, getAuthorProfile, getAuthorPosts }));

import { GET as relatedRoute } from "@/app/api/v1/posts/[slug]/related/route";
import { GET as authorRoute } from "@/app/api/v1/authors/[id]/route";
import { GET as authorPostsRoute } from "@/app/api/v1/authors/[id]/posts/route";

const BASE = "https://blog.example.com";
const createdAt = new Date("2026-12-01T00:00:00.000Z");

const cachedPost = {
  id: "p1",
  title: "标题",
  slug: "hello",
  content: "# hi",
  excerpt: null,
  coverImage: null,
  publishedAt: createdAt,
  createdAt,
  updatedAt: createdAt,
  readingTime: 8,
  tags: [{ tag: { id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" } }],
  author: { id: "u1", name: "陈博", image: null, bio: null },
};

const relatedPost = {
  id: "p2",
  title: "相关文章",
  slug: "related-post",
  excerpt: null,
  coverImage: "/images/cover.svg",
  publishedAt: createdAt,
  createdAt,
  readingTime: 5,
  viewCount: 2,
  tags: [],
  author: { name: "陈博", image: null },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", BASE);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/v1/posts/[slug]/related", () => {
  it("rejects an invalid slug with 400", async () => {
    const res = await relatedRoute(new Request(`${BASE}/api/v1/posts/x/related`), {
      params: Promise.resolve({ slug: "a".repeat(201) }),
    });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的文章标识" });
  });

  it("rejects an invalid limit with 400 before querying", async () => {
    const res = await relatedRoute(new Request(`${BASE}/api/v1/posts/hello/related?limit=11`), {
      params: Promise.resolve({ slug: "hello" }),
    });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "limit 参数无效" });
    expect(getCachedPublishedPostBySlug).not.toHaveBeenCalled();
  });

  it("returns 404 for missing or unpublished posts", async () => {
    getCachedPublishedPostBySlug.mockResolvedValue(null);
    const res = await relatedRoute(new Request(`${BASE}/api/v1/posts/hello/related`), {
      params: Promise.resolve({ slug: "hello" }),
    });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "文章不存在" });
  });

  it("returns an empty list when the post has no tags", async () => {
    getCachedPublishedPostBySlug.mockResolvedValue({ ...cachedPost, tags: [] });
    const res = await relatedRoute(new Request(`${BASE}/api/v1/posts/hello/related`), {
      params: Promise.resolve({ slug: "hello" }),
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: [] });
    expect(getRelatedPosts).not.toHaveBeenCalled();
  });

  it("returns serialized related posts", async () => {
    getCachedPublishedPostBySlug.mockResolvedValue(cachedPost);
    getRelatedPosts.mockResolvedValue([relatedPost]);
    const res = await relatedRoute(new Request(`${BASE}/api/v1/posts/hello/related?limit=3`), {
      params: Promise.resolve({ slug: "hello" }),
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: [
        {
          id: "p2",
          title: "相关文章",
          slug: "related-post",
          excerpt: null,
          coverImage: `${BASE}/images/cover.svg`,
          publishedAt: "2026-12-01T00:00:00.000Z",
          createdAt: "2026-12-01T00:00:00.000Z",
          readingTime: 5,
          viewCount: 2,
          tags: [],
          author: { name: "陈博", image: null },
        },
      ],
    });
    expect(getRelatedPosts).toHaveBeenCalledWith("p1", ["t1"], 3);
  });

  it("returns 500 when the query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getCachedPublishedPostBySlug.mockResolvedValue(cachedPost);
    getRelatedPosts.mockRejectedValue(new Error("db down"));
    const res = await relatedRoute(new Request(`${BASE}/api/v1/posts/hello/related`), {
      params: Promise.resolve({ slug: "hello" }),
    });
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "加载失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});

describe("GET /api/v1/authors/[id]", () => {
  it("rejects an invalid id with 400", async () => {
    const res = await authorRoute(new Request(`${BASE}/api/v1/authors/x`), {
      params: Promise.resolve({ id: "   " }),
    });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的作者标识" });
  });

  it("returns 404 when the author is missing", async () => {
    getAuthorProfile.mockResolvedValue(null);
    const res = await authorRoute(new Request(`${BASE}/api/v1/authors/u-missing`), {
      params: Promise.resolve({ id: "u-missing" }),
    });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "作者不存在" });
  });

  it("returns the serialized author profile", async () => {
    getAuthorProfile.mockResolvedValue({
      id: "u1",
      name: "陈博",
      image: "/images/a.svg",
      bio: "简介",
      postCount: 3,
    });
    const res = await authorRoute(new Request(`${BASE}/api/v1/authors/u1`), {
      params: Promise.resolve({ id: "u1" }),
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: {
        id: "u1",
        name: "陈博",
        image: `${BASE}/images/a.svg`,
        bio: "简介",
        postCount: 3,
      },
    });
  });

  it("returns 500 when the query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getAuthorProfile.mockRejectedValue(new Error("db down"));
    const res = await authorRoute(new Request(`${BASE}/api/v1/authors/u1`), {
      params: Promise.resolve({ id: "u1" }),
    });
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "加载失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});

describe("GET /api/v1/authors/[id]/posts", () => {
  it("rejects invalid pagination with 400", async () => {
    const res = await authorPostsRoute(new Request(`${BASE}/api/v1/authors/u1/posts?pageSize=21`), {
      params: Promise.resolve({ id: "u1" }),
    });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "pageSize 取值范围为 1–20" });
    expect(getAuthorProfile).not.toHaveBeenCalled();
    expect(getAuthorPosts).not.toHaveBeenCalled();
  });

  it("returns 404 when the author is missing", async () => {
    getAuthorProfile.mockResolvedValue(null);
    const res = await authorPostsRoute(new Request(`${BASE}/api/v1/authors/u-missing/posts`), {
      params: Promise.resolve({ id: "u-missing" }),
    });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "作者不存在" });
    expect(getAuthorPosts).not.toHaveBeenCalled();
  });

  it("returns serialized author posts with pagination", async () => {
    getAuthorProfile.mockResolvedValue({ id: "u1", name: "陈博", image: null, bio: null, postCount: 1 });
    getAuthorPosts.mockResolvedValue({
      posts: [relatedPost],
      pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
    });
    const res = await authorPostsRoute(new Request(`${BASE}/api/v1/authors/u1/posts`), {
      params: Promise.resolve({ id: "u1" }),
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: [
        {
          id: "p2",
          title: "相关文章",
          slug: "related-post",
          excerpt: null,
          coverImage: `${BASE}/images/cover.svg`,
          publishedAt: "2026-12-01T00:00:00.000Z",
          createdAt: "2026-12-01T00:00:00.000Z",
          readingTime: 5,
          viewCount: 2,
          tags: [],
          author: { name: "陈博", image: null },
        },
      ],
      pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
    });
    expect(getAuthorPosts).toHaveBeenCalledWith("u1", { page: 1, pageSize: 10 });
  });

  it("returns 500 when the query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getAuthorProfile.mockResolvedValue({ id: "u1", name: "陈博", image: null, bio: null, postCount: 1 });
    getAuthorPosts.mockRejectedValue(new Error("db down"));
    const res = await authorPostsRoute(new Request(`${BASE}/api/v1/authors/u1/posts`), {
      params: Promise.resolve({ id: "u1" }),
    });
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "加载失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
```

（各用例直接内联 `{ params: Promise.resolve({ ... }) }`。）

Run: `npx vitest run src/lib/api/discovery-routes.test.ts`
Expected: FAIL（路由模块不存在）。

- [ ] **Step 2: Implement the three routes**

- `related/route.ts`：

```ts
export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const parsedSlug = parsePostSlug(slug);
  if (!parsedSlug.ok) return Response.json({ error: parsedSlug.error }, { status: 400 });
  const parsedLimit = parseRelatedLimit(new URL(request.url).searchParams);
  if (!parsedLimit.ok) return Response.json({ error: parsedLimit.error }, { status: 400 });

  try {
    const post = await getCachedPublishedPostBySlug(parsedSlug.data);
    if (!post) return Response.json({ error: "文章不存在" }, { status: 404 });
    const tagIds = post.tags.map(({ tag }) => tag.id);
    if (tagIds.length === 0) return Response.json({ data: [] });
    const related = await getRelatedPosts(post.id, tagIds, parsedLimit.data);
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    return Response.json({
      data: related.map((item) => serializePostSummary(item, { baseUrl })),
    });
  } catch (error) {
    console.error("Failed to load related posts:", error);
    return Response.json({ error: "加载失败，请稍后重试" }, { status: 500 });
  }
}
```

- `authors/[id]/route.ts`：`parseAuthorId(id)`（400）→ try：`getAuthorProfile`（null → 404 `"作者不存在"`）→ `serializeAuthorProfile(profile, { baseUrl })` → 200 `{ data }`；catch 500。
- `authors/[id]/posts/route.ts`：`parseAuthorId(id)`（400）→ `parsePaginationQuery`（400）→ try：`getAuthorProfile(authorId)`（null → 404）→ `getAuthorPosts(authorId, parsed.data)` → `serializePostSummary` 映射 → 200 `{ data, pagination }`；catch 500。

Run: `npx vitest run src/lib/api/discovery-routes.test.ts`
Expected: PASS。

- [ ] **Step 3: Update `README.md`（主仓库）**

接口表 `GET /api/v1/posts` 行说明补充「支持 `sort=latest|hot`（hot 按浏览量倒序）与 `featured=true|false` 过滤」，并在表末追加：

```markdown
| `GET /api/v1/posts/[slug]/related?limit=` | 同标签相关文章（默认 5 篇，最多 10 篇，公开） |
| `GET /api/v1/authors/[id]` | 作者资料与已发布文章数（公开） |
| `GET /api/v1/authors/[id]/posts?page=&pageSize=` | 作者已发布文章分页列表（公开） |
```

- [ ] **Step 4: Run the full backend suite and typecheck**

Run: `npm test && npx tsc --noEmit`
Expected: 全部 PASS，无类型错误。

- [ ] **Step 5: Commit**

```bash
git add 'src/app/api/v1/posts/[slug]/related/route.ts' 'src/app/api/v1/authors/[id]/route.ts' 'src/app/api/v1/authors/[id]/posts/route.ts' src/lib/api/discovery-routes.test.ts README.md
git commit -m "feat: add related posts and author endpoints" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 4: 小程序接口层与搜索历史工具

以下任务的工作目录为 `../inkstack-miniprogram`。

**Files:**
- Create: `src/utils/search-history.ts`
- Test: `src/utils/search-history.test.ts`
- Modify: `src/types/api.ts`
- Modify: `src/services/api.ts`
- Modify: `src/services/api.test.ts`
- Modify: `src/hooks/usePostList.ts`
- Modify: `src/hooks/usePostList.test.ts`

**Interfaces:**
- Consumes: `request`（`./request`）；`Taro` storage。
- Produces:
  - `search-history.ts`：`export const SEARCH_HISTORY_KEY = "inkstack_search_history"`；`export const MAX_SEARCH_HISTORY = 10`；`export function getSearchHistory(): string[]`；`export function addSearchHistory(term: string): string[]`；`export function clearSearchHistory(): void`
  - `types/api.ts`：`ApiPostDetail.author` 增加 `id: string`；新增 `export type ApiAuthorProfile = { id: string; name: string | null; image: string | null; bio: string | null; postCount: number }`；新增 `export type ApiPostSort = "latest" | "hot"`
  - `services/api.ts`：`fetchPosts` 参数增加 `sort?: ApiPostSort; featured?: boolean`；`export async function fetchRelatedPosts(slug: string, baseUrl?: string): Promise<ApiPostListItem[]>`；`export async function fetchAuthor(id: string, baseUrl?: string): Promise<ApiAuthorProfile>`；`export async function fetchAuthorPosts(id: string, params: { page?: number; pageSize?: number } = {}, baseUrl?: string): Promise<{ items: ApiPostListItem[]; pagination: ApiPagination }>`
  - `usePostList.ts`：`PostListQuery` 与 `PostListFetcher` 的 params 增加 `sort?: ApiPostSort; featured?: boolean`，调用 fetcher 时透传（键始终存在，值可为 undefined；`toEqual` 会忽略 undefined 值，既有断言不变）。

- [ ] **Step 1: Write failing search-history tests** — 创建 `src/utils/search-history.test.ts`（mock `@tarojs/taro`，模式参照 `auth-storage.test.ts`）：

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
  SEARCH_HISTORY_KEY,
  addSearchHistory,
  clearSearchHistory,
  getSearchHistory,
} from "./search-history";

beforeEach(() => {
  storage.clear();
});

describe("search history", () => {
  it("returns an empty history initially and ignores invalid stored values", () => {
    expect(getSearchHistory()).toEqual([]);
    storage.set(SEARCH_HISTORY_KEY, "not-an-array");
    expect(getSearchHistory()).toEqual([]);
    storage.set(SEARCH_HISTORY_KEY, ["a", 1, " ", "b"]);
    expect(getSearchHistory()).toEqual(["a", "b"]);
  });

  it("adds terms with dedupe, most-recent first, capped at 10", () => {
    let history = addSearchHistory("next");
    expect(history).toEqual(["next"]);
    history = addSearchHistory(" react ");
    expect(history).toEqual(["react", "next"]);
    history = addSearchHistory("next");
    expect(history).toEqual(["next", "react"]);
    expect(addSearchHistory("   ")).toEqual(history);

    for (let i = 0; i < 12; i += 1) {
      history = addSearchHistory(`term-${i}`);
    }
    expect(history).toHaveLength(10);
    expect(history[0]).toBe("term-11");
    expect(getSearchHistory()).toEqual(history);
    expect(storage.get(SEARCH_HISTORY_KEY)).toEqual(history);
  });

  it("clears the history", () => {
    addSearchHistory("next");
    clearSearchHistory();
    expect(getSearchHistory()).toEqual([]);
    expect(storage.has(SEARCH_HISTORY_KEY)).toBe(false);
  });
});
```

Run: `npx vitest run src/utils/search-history.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 2: Implement `src/utils/search-history.ts`**

```ts
import Taro from "@tarojs/taro";

export const SEARCH_HISTORY_KEY = "inkstack_search_history";
export const MAX_SEARCH_HISTORY = 10;

export function getSearchHistory(): string[] {
  const value = Taro.getStorageSync(SEARCH_HISTORY_KEY);
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim() !== "");
}

export function addSearchHistory(term: string): string[] {
  const trimmed = term.trim();
  const current = getSearchHistory();
  if (trimmed === "") return current;
  const next = [trimmed, ...current.filter((item) => item !== trimmed)].slice(0, MAX_SEARCH_HISTORY);
  Taro.setStorageSync(SEARCH_HISTORY_KEY, next);
  return next;
}

export function clearSearchHistory(): void {
  Taro.removeStorageSync(SEARCH_HISTORY_KEY);
}
```

Run: `npx vitest run src/utils/search-history.test.ts`
Expected: PASS。

- [ ] **Step 3: Write failing service / hook tests**

- `src/services/api.test.ts`（import 加入 `fetchAuthor, fetchAuthorPosts, fetchRelatedPosts`）：

```ts
it("fetches related posts with an encoded slug", async () => {
  const post = { id: "p2", title: "相关文章", slug: "related-post" };
  request.mockResolvedValue({ data: [post] });
  await expect(fetchRelatedPosts("hello world", "https://x")).resolves.toEqual([post]);
  expect(request).toHaveBeenCalledWith("/api/v1/posts/hello%20world/related", {}, "https://x");

  request.mockResolvedValueOnce({ data: [{ id: "p2" }] });
  const error = await fetchRelatedPosts("hello", "https://x").catch((e) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error.message).toBe("数据格式异常，请稍后重试");
});

it("fetches the author profile and author posts", async () => {
  const profile = { id: "u 1", name: "陈博", image: null, bio: "简介", postCount: 3 };
  request.mockResolvedValueOnce({ data: profile });
  await expect(fetchAuthor("u 1", "https://x")).resolves.toEqual(profile);
  expect(request).toHaveBeenCalledWith("/api/v1/authors/u%201", {}, "https://x");

  const pagination = { page: 1, pageSize: 10, total: 1, totalPages: 1 };
  request.mockResolvedValueOnce({ data: [{ id: "p1", title: "标题", slug: "hello" }], pagination });
  await expect(fetchAuthorPosts("u 1", { page: 1 }, "https://x")).resolves.toEqual({
    items: [{ id: "p1", title: "标题", slug: "hello" }],
    pagination,
  });
  expect(request).toHaveBeenCalledWith(
    "/api/v1/authors/u%201/posts",
    { page: 1, pageSize: undefined },
    "https://x",
  );

  request.mockResolvedValueOnce({ data: { id: "u1" } });
  await expect(fetchAuthor("u1", "https://x")).rejects.toBeInstanceOf(ApiError);
});

it("passes sort and featured filters to the posts endpoint", async () => {
  request.mockResolvedValue({ data: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 0 } });
  await fetchPosts({ page: 1, pageSize: 10, sort: "hot", featured: true }, "https://x");
  expect(request).toHaveBeenCalledWith(
    "/api/v1/posts",
    { page: 1, pageSize: 10, tag: undefined, search: undefined, sort: "hot", featured: "true" },
    "https://x",
  );

  await fetchPosts({ page: 1, pageSize: 10, sort: "latest", featured: false }, "https://x");
  expect(request).toHaveBeenLastCalledWith(
    "/api/v1/posts",
    { page: 1, pageSize: 10, tag: undefined, search: undefined, sort: "latest", featured: "false" },
    "https://x",
  );
});
```

- `src/hooks/usePostList.test.ts` 新增：

```ts
it("forwards sort and featured query params when set", async () => {
  fetchPosts.mockResolvedValue(page(1, 1, ["p1"]));
  const { result } = renderHook(() => usePostList({ sort: "hot", featured: true }));
  await waitFor(() => expect(result.current.items).toHaveLength(1));
  expect(fetchPosts).toHaveBeenCalledWith({
    page: 1,
    pageSize: 10,
    tag: undefined,
    search: undefined,
    sort: "hot",
    featured: true,
  });
});
```

Run: `npx vitest run src/services/api.test.ts src/hooks/usePostList.test.ts`
Expected: FAIL。

- [ ] **Step 4: Implement types / services / hook changes**

- `src/types/api.ts`：`ApiPostDetail.author` 改为 `{ id: string; name: string | null; image: string | null }`；新增 `ApiAuthorProfile`、`ApiPostSort`。
- `src/services/api.ts`：
  - `fetchPosts` 的 params 类型增加 `sort?: ApiPostSort; featured?: boolean`，`request` 参数对象增加 `sort: params.sort, featured: params.featured === undefined ? undefined : params.featured ? "true" : "false"`。
  - `fetchRelatedPosts`：`request<{ data: ... }>("/api/v1/posts/${encodeURIComponent(slug)}/related", {}, baseUrl)`；校验 `Array.isArray(body?.data)` 且每项 `id/title/slug` 为 string，否则 `malformedPayload()`；返回数组。
  - `fetchAuthor`：`request<{ data: ApiAuthorProfile }>(\`/api/v1/authors/${encodeURIComponent(id)}\`, {}, baseUrl)`；校验 `id` string、`postCount` number、`name/image/bio` 为 string 或 null（`image` 同），否则 `malformedPayload()`。
  - `fetchAuthorPosts`：`request<ApiListResponse<ApiPostListItem>>(\`/api/v1/authors/${encodeURIComponent(id)}/posts\`, { page: params.page, pageSize: params.pageSize }, baseUrl)`；校验同 `fetchPosts`；返回 `{ items, pagination }`。
- `src/hooks/usePostList.ts`：`PostListQuery` 增加 `sort?: ApiPostSort; featured?: boolean`；`PostListFetcher` params 类型增加同名字段；`fetchPage` 调 `fetcher({ page, pageSize, tag, search, sort, featured })`（`sort` / `featured` 为 undefined 时键仍存在但值为 undefined，`toEqual` 断言忽略）；依赖数组加入 `sort, featured`。

Run: `npx vitest run src/services/api.test.ts src/hooks/usePostList.test.ts src/utils/search-history.test.ts`
Expected: PASS（既有用例全部保持通过）。

- [ ] **Step 5: Commit**（在小程序仓库）

```bash
git add src/utils/search-history.ts src/utils/search-history.test.ts src/types/api.ts src/services/api.ts src/services/api.test.ts src/hooks/usePostList.ts src/hooks/usePostList.test.ts
git commit -m "feat: add discovery api service and search history" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 5: 首页 tab 与搜索历史、相关文章、作者主页

**Files:**
- Modify: `src/pages/index/index.tsx`
- Modify: `src/pages/index/index.scss`
- Create: `src/components/RelatedPosts/index.tsx`
- Create: `src/components/RelatedPosts/index.scss`
- Modify: `src/pages/post/index.tsx`
- Create: `src/pages/author/index.tsx`
- Create: `src/pages/author/index.config.ts`
- Create: `src/pages/author/index.scss`
- Modify: `src/app.config.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: `fetchRelatedPosts`、`fetchAuthor`、`fetchAuthorPosts`、`usePostList`、`addSearchHistory`、`clearSearchHistory`、`getSearchHistory`（Task 4）；`PostCard`；`decodeParam`；`formatDate`；`resolveImageUrl`；`ApiError`。
- Produces: `export default function RelatedPosts({ slug }: { slug: string })`；作者页面（无导出接口）。

- [ ] **Step 1: Home page tabs and search history**（`src/pages/index/index.tsx` + `index.scss`）

- 状态：`const [tab, setTab] = useState<"latest" | "hot" | "featured">("latest");`、`const [history, setHistory] = useState<string[]>(() => getSearchHistory());`
- `usePostList({ sort: tab === "hot" ? "hot" : undefined, featured: tab === "featured" ? true : undefined })`。
- 搜索框下新增 tabs 行：

```tsx
<View className="home-tabs">
  {(
    [
      { key: "latest", label: "最新" },
      { key: "hot", label: "热门" },
      { key: "featured", label: "精选" },
    ] as const
  ).map((item) => (
    <Text
      key={item.key}
      className={`home-tab${tab === item.key ? " home-tab--active" : ""}`}
      onClick={() => setTab(item.key)}
    >
      {item.label}
    </Text>
  ))}
</View>
```

- 搜索历史区块（`history.length > 0` 时渲染，位于 tabs 下方、列表上方）：

```tsx
<View className="home-history">
  <View className="home-history-head">
    <Text className="home-history-title">搜索历史</Text>
    <Text
      className="home-history-clear"
      onClick={() => {
        clearSearchHistory();
        setHistory([]);
      }}
    >
      清空
    </Text>
  </View>
  <View className="home-history-list">
    {history.map((term) => (
      <Text
        key={term}
        className="home-history-item"
        onClick={() =>
          Taro.navigateTo({ url: `/pages/posts/index?search=${encodeURIComponent(term)}` })
        }
      >
        {term}
      </Text>
    ))}
  </View>
</View>
```

- `submitSearch` 改为：`const q = keyword.trim(); if (!q) return; setHistory(addSearchHistory(q)); Taro.navigateTo(...)`。
- 样式（`index.scss`）：`home-tabs` 横向排列、间距 32px；`home-tab` 28px `#6b7280`，`home-tab--active` `#1f6feb` 加粗 + 底部 4rpx 下划线；`home-history` 卡片式（白底圆角、内边距）；chips 灰底圆角、可横向 `flex-wrap`；「清空」26px `#9ca3af`。具体尺寸自定。

- [ ] **Step 2: RelatedPosts component**（`src/components/RelatedPosts/index.tsx` + `index.scss`）

```tsx
import { useCallback, useEffect, useState } from "react";
import { Text, View } from "@tarojs/components";
import Taro from "@tarojs/taro";
import { fetchRelatedPosts } from "@/services/api";
import type { ApiPostListItem } from "@/types/api";
import { formatDate } from "@/utils/format";
import "./index.scss";

export default function RelatedPosts({ slug }: { slug: string }) {
  const [items, setItems] = useState<ApiPostListItem[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    setLoaded(false);
    try {
      setItems(await fetchRelatedPosts(slug));
    } catch {
      // 相关文章加载失败时静默隐藏区块
    } finally {
      setLoaded(true);
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!loaded || items.length === 0) return null;

  return (
    <View className="related-posts">
      <Text className="related-posts-title">相关文章</Text>
      {items.map((post) => (
        <View
          key={post.id}
          className="related-posts-item"
          onClick={() =>
            Taro.navigateTo({ url: `/pages/post/index?slug=${encodeURIComponent(post.slug)}` })
          }
        >
          <Text className="related-posts-item-title">{post.title}</Text>
          <Text className="related-posts-item-date">
            {formatDate(post.publishedAt ?? post.createdAt)}
          </Text>
        </View>
      ))}
    </View>
  );
}
```

- `index.scss`：上边距与分隔线（参照 `comment-section`）、标题 30px 加粗、条目白底圆角行（标题 28px `#111827` 单行截断 `text-overflow: ellipsis`、日期 22px `#9ca3af`）。
- `src/pages/post/index.tsx`：`import RelatedPosts from "@/components/RelatedPosts";`，在 `</View>`（post-article 结束）与 `<CommentSection slug={slug} />` 之间插入 `<RelatedPosts slug={slug} />`。
- 作者区域可点击：把现有 `<View className="post-author">` 加 `onClick={() => Taro.navigateTo({ url: \`/pages/author/index?id=${encodeURIComponent(post.author.id)}\` })}`，作者名后加 `<Text className="post-author-more">›</Text>`（`post-author-more` 样式：26px `#9ca3af`，margin-left 8px）。

- [ ] **Step 3: Author page**（`src/pages/author/index.tsx` + `index.config.ts` + `index.scss`）

- `index.config.ts`：`navigationBarTitleText: "作者主页"`（不开下拉刷新，资料失败需重试按钮即可；如实现者希望支持下拉刷新可自行开启并处理 stop）。
- `index.tsx`：

```tsx
import { useCallback, useEffect, useState } from "react";
import { Image, Text, View } from "@tarojs/components";
import Taro, { useRouter } from "@tarojs/taro";
import PostCard from "@/components/PostCard";
import { usePostList } from "@/hooks/usePostList";
import { fetchAuthor, fetchAuthorPosts } from "@/services/api";
import { ApiError } from "@/services/request";
import type { ApiAuthorProfile } from "@/types/api";
import { decodeParam } from "@/utils/params";
import { resolveImageUrl } from "@/utils/image-url";
import "./index.scss";
```

- 读取 `const { id: rawId } = useRouter().params; const id = decodeParam(rawId) ?? "";`
- 资料状态：`profile` / `loading` / `error` / `notFound`；`loadProfile = useCallback(async () => { ... fetchAuthor(id) ... }, [id])`（404 → `notFound`；其它错误 → `error`；成功 → `setProfile`）；`useEffect` 调用。渲染：`!id || notFound` → 「作者不存在」；`loading` → 「加载中...」；`error` → 文案 + 「重试」；有 profile → 头部卡片（头像 `resolveImageUrl(profile.image)`，占位圆点；昵称 `profile.name?.trim() || "微信用户"`；简介有则显示；`文章 ${profile.postCount}`）+ 文章列表（`const fetcher = useCallback((params) => fetchAuthorPosts(id, params), [id]);` `usePostList({}, fetcher)`；`PostCard` 列表；下拉刷新 / 触底加载 / 初始错误重试 / 空列表「还没有发布文章」/ 没有更多了；类名前缀 `author-`）。
- `index.scss`：头部白底圆角卡片（头像 96px 圆形、昵称 32px、简介 26px `#6b7280`、文章数 24px `#9ca3af`）+ 列表区 `#f5f6f8` 背景（参照 `likes` 页）。
- `src/app.config.ts`：`pages` 注册 `"pages/author/index"`（放在 `"pages/posts/index"` 之后即可）。

- [ ] **Step 4: Update `README.md`（小程序仓库）**

在功能说明区追加：

```markdown
- 内容发现：首页支持「最新 / 热门 / 精选」切换与本地搜索历史（最多 10 条，可清空）；文章详情页底部展示同标签相关文章，点击作者可进入作者主页查看资料与文章列表。
```

- [ ] **Step 5: Run tests and build to verify**

Run（小程序仓库）：`npm test && npm run build:weapp && npm run smoke:runtime`
Expected: 测试 PASS、构建成功、`APP_LOADED_OK`。

- [ ] **Step 6: Commit**（在小程序仓库）

```bash
git add src/pages/index src/components/RelatedPosts src/pages/post/index.tsx src/pages/author src/app.config.ts README.md
git commit -m "feat: add discovery surfaces to mini program" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## 最终验证（全部任务完成后）

- 主仓库：`npm test && npx tsc --noEmit && npm run build` 全部通过。
- 小程序仓库：`npm test && npm run build:weapp && npm run smoke:runtime` 全部通过。
- 微信开发者工具人工验证（spec 第 7 节）：首页切换「最新 / 热门 / 精选」列表变化；搜索后首页出现搜索历史、点击可再次搜索、清空后消失、重复搜索置顶；详情页底部显示相关文章并可进入；点击作者进入作者主页，展示资料与文章列表，分页 / 下拉刷新正常；不存在的作者显示「作者不存在」。
