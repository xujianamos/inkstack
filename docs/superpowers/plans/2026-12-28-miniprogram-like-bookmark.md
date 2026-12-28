# 小程序点赞与收藏 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为小程序文章详情页新增点赞 / 收藏（乐观更新、失败回滚），在「我的」页新增「我的收藏」列表，并补齐对应的 `/api/v1` 接口与测试。

**Architecture:** 主仓库 `fullstack-blog` 新增 `src/lib/api/interactions.ts` 封装 `Like` / `Bookmark` 表读写，在详情接口返回实时互动字段，新增两个 toggle 路由与一个收藏列表路由（均复用 `getApiUser` Bearer 鉴权，无数据库迁移）。小程序 `inkstack-miniprogram` 扩展 `services/api.ts` 与类型，在详情页底部加固定操作栏，新增收藏列表页并复用 `PostCard` 与分页 hook。

**Tech Stack:** Next.js 16 Route Handlers、Prisma 7、zod、vitest；Taro 4 + React + TypeScript、vitest。

**Spec:** `docs/superpowers/specs/2026-12-28-miniprogram-like-bookmark-design.md`（本计划与 spec 都位于主仓库；小程序仓库与本计划中列出的 `../inkstack-miniprogram/*` 路径同名文件对应）

## Global Constraints

- 两个仓库：主仓库在 `fullstack-blog/`（本计划文件所在仓库）；小程序仓库与主仓库平级：`../inkstack-miniprogram/`。各任务的提交命令在对应仓库执行。
- 不新增 / 修改数据库表结构，复用现有 `Like`（无时间字段）与 `Bookmark`（有 `createdAt`）表。
- 响应约定：成功 `{ data }`，失败 `{ error }`；需登录接口 401 为 `{ error: "请先登录" }`（复用 `unauthorizedResponse()`）；文章不存在 / 未发布 404 为 `{ error: "文章不存在" }`；slug 非法 400 为 `{ error: "无效的文章标识" }`（`parsePostSlug`）；分页默认 `page=1` / `pageSize=10`，`pageSize` 范围 1–20，非法错误文案为 `"page 参数无效"` / `"pageSize 取值范围为 1–20"`。
- 详情接口的 Bearer 为可选鉴权：无 token、token 无效 / 过期都返回 200，`liked` / `bookmarked` 为 `false`，不返回 401。
- 互动字段与收藏列表必须实时查询，不得放进 `"use cache"`；Route Handler 中**不要**调用 `updateTag`（Next.js 16 只允许在 Server Action 中使用），本次也不需要任何缓存失效调用。
- toggle 接口忽略请求体（小程序以空 body POST）；P2002（并发创建冲突）视为成功，P2025（并发删除时记录已不存在）视为成功。
- 小程序端：未登录点击互动按钮弹窗引导 `Taro.switchTab({ url: "/pages/mine/index" })`；401 清除本地 token（`clearStoredToken()`）并提示「登录已失效，请重新登录」；乐观更新失败必须回滚状态与计数。
- 每个任务提交时只 `git add` 该任务列出的文件，禁止 `git add -A`。**小程序仓库开工前已有未提交改动**（`src/pages/mine/*` 我的页改版、`src/app.config.ts`、`README.md`、`babel.config.js`、`config/index.ts`、`project.config.json`、`design/`、`docs/`）；本计划不清理它们；Task 8 会连带提交 `src/app.config.ts` 与 `src/pages/mine/index.tsx` 里已有的未提交改动，这是可接受的。
- 所有 commit message 以 `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>` 结尾。

## Review Focus

- 并发双击点赞 / 收藏：同用户同文章并发创建触发 Prisma `P2002`、并发删除触发 `P2025`，用户预期是成功切换而不是 500（Task 1 测试）。
- 无效或过期 token 访问文章详情：用户预期仍能正常阅读文章，`liked` / `bookmarked` 为 `false`，不能因 token 失效阻塞阅读（Task 3 测试）。
- 「我的收藏」混入已取消发布或草稿文章：用户预期列表只出现已发布文章（Task 1 测试断言 `where.post.published: true`）。
- 不带请求体 / 空 body 的 POST toggle：小程序就是这样调用的，必须成功（Task 4 测试）。
- 分页边界：`pageSize` > 20 返回 400；`page` 超出总页数返回 200 且 `data: []`（Task 2、Task 5 测试）。

---

### Task 1: 互动数据访问封装

**Files:**
- Create: `src/lib/api/interactions.ts`
- Test: `src/lib/api/interactions.test.ts`

**Interfaces:**
- Consumes: `db` from `@/lib/db`；`PostListItemSource` from `./serialize`。
- Produces:
  - `export type PostInteractionState = { likeCount: number; bookmarkCount: number; liked: boolean; bookmarked: boolean }`
  - `export type LikeToggleResult = { liked: boolean; likeCount: number }`
  - `export type BookmarkToggleResult = { bookmarked: boolean; bookmarkCount: number }`
  - `export async function getPostInteractionState(postId: string, userId: string | null): Promise<PostInteractionState>`
  - `export async function togglePostLike(userId: string, postId: string): Promise<LikeToggleResult>`
  - `export async function togglePostBookmark(userId: string, postId: string): Promise<BookmarkToggleResult>`
  - `export async function getBookmarkedPosts(userId: string, options: { page: number; pageSize: number }): Promise<{ posts: PostListItemSource[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } }>`
  - `export async function findPublishedPostIdBySlug(slug: string): Promise<string | null>`

- [ ] **Step 1: Write the failing test** — create `src/lib/api/interactions.test.ts`

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { like, bookmark, post } = vi.hoisted(() => ({
  like: { count: vi.fn(), findUnique: vi.fn(), create: vi.fn(), delete: vi.fn() },
  bookmark: {
    count: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
    findMany: vi.fn(),
  },
  post: { findFirst: vi.fn() },
}));

vi.mock("@/lib/db", () => ({ db: { like, bookmark, post } }));

import {
  findPublishedPostIdBySlug,
  getBookmarkedPosts,
  getPostInteractionState,
  togglePostBookmark,
  togglePostLike,
} from "./interactions";

const createdAt = new Date("2026-12-01T00:00:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getPostInteractionState", () => {
  it("returns counts and false flags for guests without per-user queries", async () => {
    like.count.mockResolvedValue(5);
    bookmark.count.mockResolvedValue(2);

    await expect(getPostInteractionState("p1", null)).resolves.toEqual({
      likeCount: 5,
      bookmarkCount: 2,
      liked: false,
      bookmarked: false,
    });
    expect(like.findUnique).not.toHaveBeenCalled();
    expect(bookmark.findUnique).not.toHaveBeenCalled();
  });

  it("returns per-user flags when logged in", async () => {
    like.count.mockResolvedValue(5);
    bookmark.count.mockResolvedValue(2);
    like.findUnique.mockResolvedValue({ userId: "u1", postId: "p1" });
    bookmark.findUnique.mockResolvedValue(null);

    await expect(getPostInteractionState("p1", "u1")).resolves.toEqual({
      likeCount: 5,
      bookmarkCount: 2,
      liked: true,
      bookmarked: false,
    });
    expect(like.findUnique).toHaveBeenCalledWith({
      where: { userId_postId: { userId: "u1", postId: "p1" } },
    });
  });
});

describe("togglePostLike", () => {
  it("creates a like when missing", async () => {
    like.findUnique.mockResolvedValue(null);
    like.create.mockResolvedValue({});
    like.count.mockResolvedValue(1);

    await expect(togglePostLike("u1", "p1")).resolves.toEqual({ liked: true, likeCount: 1 });
    expect(like.create).toHaveBeenCalledWith({ data: { userId: "u1", postId: "p1" } });
  });

  it("deletes a like when present", async () => {
    like.findUnique.mockResolvedValue({ userId: "u1", postId: "p1" });
    like.delete.mockResolvedValue({});
    like.count.mockResolvedValue(0);

    await expect(togglePostLike("u1", "p1")).resolves.toEqual({ liked: false, likeCount: 0 });
    expect(like.delete).toHaveBeenCalledWith({
      where: { userId_postId: { userId: "u1", postId: "p1" } },
    });
  });

  it("treats a duplicate create (P2002) as liked", async () => {
    like.findUnique.mockResolvedValue(null);
    like.create.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
    like.count.mockResolvedValue(1);

    await expect(togglePostLike("u1", "p1")).resolves.toEqual({ liked: true, likeCount: 1 });
  });

  it("treats a missing delete (P2025) as not liked", async () => {
    like.findUnique.mockResolvedValue({ userId: "u1", postId: "p1" });
    like.delete.mockRejectedValue(Object.assign(new Error("missing"), { code: "P2025" }));
    like.count.mockResolvedValue(0);

    await expect(togglePostLike("u1", "p1")).resolves.toEqual({ liked: false, likeCount: 0 });
  });

  it("rethrows unexpected errors", async () => {
    like.findUnique.mockResolvedValue(null);
    like.create.mockRejectedValue(new Error("boom"));

    await expect(togglePostLike("u1", "p1")).rejects.toThrow("boom");
  });
});

describe("togglePostBookmark", () => {
  it("creates and deletes a bookmark", async () => {
    bookmark.findUnique.mockResolvedValue(null);
    bookmark.create.mockResolvedValue({});
    bookmark.count.mockResolvedValue(1);
    await expect(togglePostBookmark("u1", "p1")).resolves.toEqual({
      bookmarked: true,
      bookmarkCount: 1,
    });

    bookmark.findUnique.mockResolvedValue({ userId: "u1", postId: "p1" });
    bookmark.delete.mockResolvedValue({});
    bookmark.count.mockResolvedValue(0);
    await expect(togglePostBookmark("u1", "p1")).resolves.toEqual({
      bookmarked: false,
      bookmarkCount: 0,
    });
  });
});

describe("getBookmarkedPosts", () => {
  it("queries published bookmarks newest first and maps post summaries", async () => {
    bookmark.findMany.mockResolvedValue([
      {
        post: {
          id: "p1",
          title: "标题",
          slug: "hello",
          excerpt: null,
          coverImage: null,
          publishedAt: createdAt,
          createdAt,
          readingTime: 8,
          viewCount: 10,
          tags: [{ tag: { id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" } }],
          author: { name: "陈博", image: null },
        },
      },
    ]);
    bookmark.count.mockResolvedValue(11);

    await expect(getBookmarkedPosts("u1", { page: 2, pageSize: 10 })).resolves.toEqual({
      posts: [
        {
          id: "p1",
          title: "标题",
          slug: "hello",
          excerpt: null,
          coverImage: null,
          publishedAt: createdAt,
          createdAt,
          readingTime: 8,
          viewCount: 10,
          tags: [{ tag: { id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" } }],
          author: { name: "陈博", image: null },
        },
      ],
      pagination: { page: 2, pageSize: 10, total: 11, totalPages: 2 },
    });

    const args = bookmark.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ userId: "u1", post: { published: true } });
    expect(args.orderBy).toEqual({ createdAt: "desc" });
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
    expect(bookmark.count).toHaveBeenCalledWith({
      where: { userId: "u1", post: { published: true } },
    });
  });
});

describe("findPublishedPostIdBySlug", () => {
  it("looks up only published posts and returns the id or null", async () => {
    post.findFirst.mockResolvedValueOnce({ id: "p1" });
    await expect(findPublishedPostIdBySlug("hello")).resolves.toBe("p1");
    expect(post.findFirst).toHaveBeenCalledWith({
      where: { slug: "hello", published: true },
      select: { id: true },
    });

    post.findFirst.mockResolvedValueOnce(null);
    await expect(findPublishedPostIdBySlug("draft")).resolves.toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/api/interactions.test.ts`
Expected: FAIL（无法解析 `./interactions`）。

- [ ] **Step 3: Implement `src/lib/api/interactions.ts`**

实现要点：
- `getPostInteractionState`：并行 `like.count`、`bookmark.count`；`userId` 非空时再并行 `like.findUnique` / `bookmark.findUnique`（`where: { userId_postId: { userId, postId } }`），否则 `liked` / `bookmarked` 为 `false`。
- `togglePostLike` / `togglePostBookmark`：先 `findUnique`；不存在则 `create({ data: { userId, postId } })`（`liked` / `bookmarked = true`），存在则 `delete({ where: { userId_postId: { userId, postId } } })`（`false`）。内部辅助 `isPrismaErrorCode(error, code)` 判断 `error` 对象上的 `code` 属性：`create` 遇到 `P2002`、`delete` 遇到 `P2025` 时视为成功，其它错误重新抛出。最后 `count({ where: { postId } })` 作为返回值中的计数。
- `getBookmarkedPosts`：并行 `bookmark.findMany` 与 `bookmark.count`，`where = { userId, post: { published: true } }`，`orderBy: { createdAt: "desc" }`，`skip = (page - 1) * pageSize`，`take = pageSize`，`include.post.include` 为 `author: { select: { name: true, image: true } }` 与 `tags: { include: { tag: { select: { id: true, name: true, slug: true, color: true } } } }`；把每条 `bookmark.post` 映射为 `PostListItemSource`（`id/title/slug/excerpt/coverImage/publishedAt/createdAt/readingTime/viewCount/tags/author`）；`pagination.totalPages = Math.ceil(total / pageSize)`。
- `findPublishedPostIdBySlug`：`db.post.findFirst({ where: { slug, published: true }, select: { id: true } })`，返回 `row?.id ?? null`。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/api/interactions.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/lib/api/interactions.ts src/lib/api/interactions.test.ts
git commit -m "feat: add post interaction data helpers" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 2: 分页参数解析函数

**Files:**
- Modify: `src/lib/api/params.ts`
- Modify: `src/lib/api/params.test.ts`

**Interfaces:**
- Produces: `export type PaginationQuery = { page: number; pageSize: number }`；`export function parsePaginationQuery(params: URLSearchParams): ParseResult<PaginationQuery>`；`parsePostListQuery` 保持现有签名与行为并委托给 `parsePaginationQuery`。

- [ ] **Step 1: Write the failing test** — 在 `src/lib/api/params.test.ts` 的 import 中加入 `parsePaginationQuery`，并新增：

```ts
describe("parsePaginationQuery", () => {
  it("applies defaults", () => {
    expect(parsePaginationQuery(new URLSearchParams())).toEqual({
      ok: true,
      data: { page: 1, pageSize: 10 },
    });
  });

  it("parses valid values", () => {
    expect(parsePaginationQuery(new URLSearchParams("page=2&pageSize=20"))).toEqual({
      ok: true,
      data: { page: 2, pageSize: 20 },
    });
  });

  it.each(["0", "-1", "1.5", "abc"])("rejects invalid page %s", (page) => {
    expect(parsePaginationQuery(new URLSearchParams({ page })).ok).toBe(false);
  });

  it.each(["0", "21", "abc"])("rejects invalid pageSize %s", (pageSize) => {
    expect(parsePaginationQuery(new URLSearchParams({ pageSize })).ok).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/api/params.test.ts`
Expected: FAIL（`parsePaginationQuery` 未导出）。

- [ ] **Step 3: Implement in `src/lib/api/params.ts`**

把 `parsePostListQuery` 中 page / pageSize 的解析逻辑原样移入 `parsePaginationQuery(params)`（错误文案保持 `"page 参数无效"`、`"pageSize 取值范围为 1–20"`）；`parsePostListQuery` 先调用它，失败返回该结果，成功则返回 `{ ok: true, data: { ...pagination, ...(tag ? { tag } : {}), ...(search ? { search } : {}) } }`。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/api/params.test.ts`
Expected: PASS（原有 `parsePostListQuery` 用例也保持通过）。

- [ ] **Step 5: Commit**

```bash
git add src/lib/api/params.ts src/lib/api/params.test.ts
git commit -m "refactor: extract pagination query parser" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 3: 详情接口返回互动字段

**Files:**
- Modify: `src/lib/api/serialize.ts`
- Modify: `src/lib/api/serialize.test.ts`
- Modify: `src/app/api/v1/posts/[slug]/route.ts`
- Modify: `src/lib/api/routes.test.ts`

**Interfaces:**
- Consumes: `getPostInteractionState`（Task 1）、`getApiUser`（`@/lib/api/client-auth`）。
- Produces:
  - `ApiPostDetail` 新增 `likeCount: number; bookmarkCount: number; liked: boolean; bookmarked: boolean`
  - `serializePostDetail(post: PostDetailSource, options: { baseUrl: string; viewCount: number; likeCount: number; bookmarkCount: number; liked: boolean; bookmarked: boolean }): ApiPostDetail`
  - `GET /api/v1/posts/[slug]` 响应 `data` 新增上述四个字段。

- [ ] **Step 1: Update serializer test to fail** — `src/lib/api/serialize.test.ts` 的 `serializePostDetail` 用例：选项改为 `{ baseUrl: BASE, viewCount: 42, likeCount: 7, bookmarkCount: 3, liked: true, bookmarked: false }`，并追加断言：

```ts
expect(detail.likeCount).toBe(7);
expect(detail.bookmarkCount).toBe(3);
expect(detail.liked).toBe(true);
expect(detail.bookmarked).toBe(false);
```

Run: `npx vitest run src/lib/api/serialize.test.ts`
Expected: FAIL（字段为 `undefined`）。

- [ ] **Step 2: Implement serializer changes in `src/lib/api/serialize.ts`**

`ApiPostDetail` 类型加四个字段；`serializePostDetail` 的 options 加四个必填字段（`likeCount`、`bookmarkCount`、`liked`、`bookmarked`），返回值中原样带出。

Run: `npx vitest run src/lib/api/serialize.test.ts`
Expected: PASS。

- [ ] **Step 3: Update detail route tests to fail** — `src/lib/api/routes.test.ts`：

在文件顶部的 mock 区加入：

```ts
const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({
  getApiUser,
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));
const { getPostInteractionState } = vi.hoisted(() => ({ getPostInteractionState: vi.fn() }));
vi.mock("@/lib/api/interactions", () => ({ getPostInteractionState }));
```

在 `beforeEach` 中加入：

```ts
getApiUser.mockResolvedValue(null);
getPostInteractionState.mockResolvedValue({
  likeCount: 0,
  bookmarkCount: 0,
  liked: false,
  bookmarked: false,
});
```

在 `describe("GET /api/v1/posts/[slug]")` 末尾加入两个用例：

```ts
it("returns interaction counts and false flags for guests or invalid tokens", async () => {
  vi.mocked(getCachedPublishedPostBySlug).mockResolvedValue(detailSource);
  vi.mocked(getPostViewCount).mockResolvedValue(42);
  getPostInteractionState.mockResolvedValue({
    likeCount: 5,
    bookmarkCount: 2,
    liked: false,
    bookmarked: false,
  });

  const res = await getPostDetail(
    new Request(`${BASE}/api/v1/posts/hello`, {
      headers: { authorization: "Bearer invalid" },
    }),
    { params: Promise.resolve({ slug: "hello" }) },
  );
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.data).toMatchObject({
    likeCount: 5,
    bookmarkCount: 2,
    liked: false,
    bookmarked: false,
  });
  expect(getPostInteractionState).toHaveBeenCalledWith("p1", null);
});

it("returns the current user's like and bookmark state", async () => {
  vi.mocked(getCachedPublishedPostBySlug).mockResolvedValue(detailSource);
  vi.mocked(getPostViewCount).mockResolvedValue(42);
  getApiUser.mockResolvedValue({ id: "u1", name: "微信用户", image: null, phone: null, role: "USER" });
  getPostInteractionState.mockResolvedValue({
    likeCount: 5,
    bookmarkCount: 2,
    liked: true,
    bookmarked: true,
  });

  const res = await getPostDetail(new Request(`${BASE}/api/v1/posts/hello`), {
    params: Promise.resolve({ slug: "hello" }),
  });
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.data).toMatchObject({ liked: true, bookmarked: true });
  expect(getPostInteractionState).toHaveBeenCalledWith("p1", "u1");
});
```

Run: `npx vitest run src/lib/api/routes.test.ts`
Expected: FAIL（响应无互动字段，`getPostInteractionState` 未被调用）。

- [ ] **Step 4: Implement detail route changes in `src/app/api/v1/posts/[slug]/route.ts`**

- 参数 `_request` 改为 `request`；新增 imports：`getApiUser`（`@/lib/api/client-auth`）、`getPostInteractionState`（`@/lib/api/interactions`）。
- 在 `post` 存在性校验之后、`incrementViewCount` 之前：

```ts
const user = await getApiUser(request);
const [viewCountRow, interaction] = await Promise.all([
  getPostViewCount(post.id),
  getPostInteractionState(post.id, user?.id ?? null),
]);
const viewCount = viewCountRow ?? 0;
```

- 返回：`serializePostDetail(post, { baseUrl, viewCount, ...interaction })`。

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run src/lib/api/serialize.test.ts src/lib/api/routes.test.ts`
Expected: PASS。

- [ ] **Step 6: Commit**

```bash
git add src/lib/api/serialize.ts src/lib/api/serialize.test.ts src/app/api/v1/posts/\[slug\]/route.ts src/lib/api/routes.test.ts
git commit -m "feat: include like and bookmark state in post detail api" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 4: 点赞 / 收藏切换接口

**Files:**
- Create: `src/app/api/v1/posts/[slug]/like/route.ts`
- Create: `src/app/api/v1/posts/[slug]/bookmark/route.ts`
- Test: `src/lib/api/interaction-routes.test.ts`

**Interfaces:**
- Consumes: `getApiUser`、`unauthorizedResponse`（`@/lib/api/client-auth`）；`parsePostSlug`（`@/lib/api/params`）；`findPublishedPostIdBySlug`、`togglePostLike`、`togglePostBookmark`（`./interactions`）。
- Produces:
  - `POST /api/v1/posts/[slug]/like` → 200 `{ data: { liked: boolean, likeCount: number } }`；401 / 400 / 404 / 500 `{ error: "操作失败，请稍后重试" }`
  - `POST /api/v1/posts/[slug]/bookmark` → 200 `{ data: { bookmarked: boolean, bookmarkCount: number } }`；错误同上

- [ ] **Step 1: Write the failing test** — create `src/lib/api/interaction-routes.test.ts`

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({
  getApiUser,
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));

const { findPublishedPostIdBySlug, togglePostBookmark, togglePostLike } = vi.hoisted(() => ({
  findPublishedPostIdBySlug: vi.fn(),
  togglePostBookmark: vi.fn(),
  togglePostLike: vi.fn(),
}));
vi.mock("@/lib/api/interactions", () => ({
  findPublishedPostIdBySlug,
  togglePostBookmark,
  togglePostLike,
}));

import { POST as likeRoute } from "@/app/api/v1/posts/[slug]/like/route";
import { POST as bookmarkRoute } from "@/app/api/v1/posts/[slug]/bookmark/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER" };

function postRequest(path: string) {
  return new Request(`${BASE}${path}`, { method: "POST" });
}

function params(slug: string) {
  return { params: Promise.resolve({ slug }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  getApiUser.mockResolvedValue(USER);
});

describe("POST /api/v1/posts/[slug]/like", () => {
  it("returns 401 without a valid token and skips lookups", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await likeRoute(postRequest("/api/v1/posts/hello/like"), params("hello"));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "请先登录" });
    expect(findPublishedPostIdBySlug).not.toHaveBeenCalled();
  });

  it("rejects an invalid slug with 400", async () => {
    const res = await likeRoute(postRequest("/api/v1/posts/x/like"), params("a".repeat(201)));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的文章标识" });
  });

  it("returns 404 for missing or unpublished posts", async () => {
    findPublishedPostIdBySlug.mockResolvedValue(null);
    const res = await likeRoute(postRequest("/api/v1/posts/hello/like"), params("hello"));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "文章不存在" });
  });

  it("toggles the like with an empty request body", async () => {
    findPublishedPostIdBySlug.mockResolvedValue("p1");
    togglePostLike.mockResolvedValue({ liked: true, likeCount: 4 });
    const res = await likeRoute(postRequest("/api/v1/posts/hello/like"), params("hello"));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: { liked: true, likeCount: 4 } });
    expect(togglePostLike).toHaveBeenCalledWith("u1", "p1");
  });

  it("returns 500 when the toggle fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    findPublishedPostIdBySlug.mockResolvedValue("p1");
    togglePostLike.mockRejectedValue(new Error("db down"));
    const res = await likeRoute(postRequest("/api/v1/posts/hello/like"), params("hello"));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "操作失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});

describe("POST /api/v1/posts/[slug]/bookmark", () => {
  it("returns 401 without a valid token", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await bookmarkRoute(postRequest("/api/v1/posts/hello/bookmark"), params("hello"));
    expect(res.status).toBe(401);
  });

  it("returns 404 for missing or unpublished posts", async () => {
    findPublishedPostIdBySlug.mockResolvedValue(null);
    const res = await bookmarkRoute(postRequest("/api/v1/posts/hello/bookmark"), params("hello"));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "文章不存在" });
  });

  it("toggles the bookmark", async () => {
    findPublishedPostIdBySlug.mockResolvedValue("p1");
    togglePostBookmark.mockResolvedValue({ bookmarked: false, bookmarkCount: 2 });
    const res = await bookmarkRoute(postRequest("/api/v1/posts/hello/bookmark"), params("hello"));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: { bookmarked: false, bookmarkCount: 2 } });
    expect(togglePostBookmark).toHaveBeenCalledWith("u1", "p1");
  });

  it("returns 500 when the lookup throws", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    findPublishedPostIdBySlug.mockRejectedValue(new Error("db down"));
    const res = await bookmarkRoute(postRequest("/api/v1/posts/hello/bookmark"), params("hello"));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "操作失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/api/interaction-routes.test.ts`
Expected: FAIL（路由模块不存在）。

- [ ] **Step 3: Implement both routes**

两个路由结构相同（`POST(request: Request, { params }: { params: Promise<{ slug: string }> })`）：
1. `const user = await getApiUser(request); if (!user) return unauthorizedResponse();`
2. `const { slug } = await params;` → `parsePostSlug(slug)`，失败返回 400 `{ error: parsed.error }`。
3. `try { const postId = await findPublishedPostIdBySlug(parsed.data); if (!postId) return Response.json({ error: "文章不存在" }, { status: 404 }); return Response.json({ data: await togglePostLike(user.id, postId) }); } catch (error) { console.error(...); return Response.json({ error: "操作失败，请稍后重试" }, { status: 500 }); }`
4. bookmark 路由把 `togglePostLike` 换成 `togglePostBookmark`（日志前缀 `Failed to toggle bookmark:` / `Failed to toggle like:`）。
5. 不读取请求体、不调用任何 cache 失效函数。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/api/interaction-routes.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/app/api/v1/posts/\[slug\]/like/route.ts src/app/api/v1/posts/\[slug\]/bookmark/route.ts src/lib/api/interaction-routes.test.ts
git commit -m "feat: add like and bookmark toggle endpoints" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 5: 我的收藏接口与主仓库文档

**Files:**
- Create: `src/app/api/v1/me/bookmarks/route.ts`
- Test: `src/lib/api/bookmarks-route.test.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: `getApiUser`、`unauthorizedResponse`；`parsePaginationQuery`（Task 2）；`getBookmarkedPosts`（Task 1）；`serializePostSummary`（`@/lib/api/serialize`）。
- Produces: `GET /api/v1/me/bookmarks?page=&pageSize=` → 200 `{ data: ApiPostListItem[], pagination }`；401 / 400 / 500 `{ error: "加载失败，请稍后重试" }`。

- [ ] **Step 1: Write the failing test** — create `src/lib/api/bookmarks-route.test.ts`

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({
  getApiUser,
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));

const { getBookmarkedPosts } = vi.hoisted(() => ({ getBookmarkedPosts: vi.fn() }));
vi.mock("@/lib/api/interactions", () => ({ getBookmarkedPosts }));

import { GET as bookmarksRoute } from "@/app/api/v1/me/bookmarks/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER" };
const createdAt = new Date("2026-12-01T00:00:00.000Z");

const bookmarkPost = {
  id: "p1",
  title: "标题",
  slug: "hello",
  excerpt: null,
  coverImage: "/images/cover.svg",
  publishedAt: createdAt,
  createdAt,
  readingTime: 8,
  viewCount: 10,
  tags: [],
  author: { name: "陈博", image: null },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", BASE);
  getApiUser.mockResolvedValue(USER);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/v1/me/bookmarks", () => {
  it("returns 401 without a valid token", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await bookmarksRoute(new Request(`${BASE}/api/v1/me/bookmarks`));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "请先登录" });
    expect(getBookmarkedPosts).not.toHaveBeenCalled();
  });

  it("rejects invalid pagination with 400", async () => {
    const res = await bookmarksRoute(new Request(`${BASE}/api/v1/me/bookmarks?pageSize=21`));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "pageSize 取值范围为 1–20" });
    expect(getBookmarkedPosts).not.toHaveBeenCalled();
  });

  it("returns serialized bookmarks with pagination", async () => {
    getBookmarkedPosts.mockResolvedValue({
      posts: [bookmarkPost],
      pagination: { page: 2, pageSize: 5, total: 6, totalPages: 2 },
    });
    const res = await bookmarksRoute(
      new Request(`${BASE}/api/v1/me/bookmarks?page=2&pageSize=5`),
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: [
        {
          id: "p1",
          title: "标题",
          slug: "hello",
          excerpt: null,
          coverImage: `${BASE}/images/cover.svg`,
          publishedAt: "2026-12-01T00:00:00.000Z",
          createdAt: "2026-12-01T00:00:00.000Z",
          readingTime: 8,
          viewCount: 10,
          tags: [],
          author: { name: "陈博", image: null },
        },
      ],
      pagination: { page: 2, pageSize: 5, total: 6, totalPages: 2 },
    });
    expect(getBookmarkedPosts).toHaveBeenCalledWith("u1", { page: 2, pageSize: 5 });
  });

  it("returns an empty page past the last page", async () => {
    getBookmarkedPosts.mockResolvedValue({
      posts: [],
      pagination: { page: 5, pageSize: 10, total: 1, totalPages: 1 },
    });
    const res = await bookmarksRoute(new Request(`${BASE}/api/v1/me/bookmarks?page=5`));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ data: [] });
  });

  it("returns 500 when the query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getBookmarkedPosts.mockRejectedValue(new Error("db down"));
    const res = await bookmarksRoute(new Request(`${BASE}/api/v1/me/bookmarks`));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "加载失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/api/bookmarks-route.test.ts`
Expected: FAIL（路由模块不存在）。

- [ ] **Step 3: Implement `src/app/api/v1/me/bookmarks/route.ts`**

```ts
// 结构：鉴权 → 分页校验 → try { getBookmarkedPosts → 序列化返回 } catch { 500 }
```

1. `const user = await getApiUser(request); if (!user) return unauthorizedResponse();`
2. `const parsed = parsePaginationQuery(new URL(request.url).searchParams); if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });`
3. `try { const { posts, pagination } = await getBookmarkedPosts(user.id, parsed.data); const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? ""; return Response.json({ data: posts.map((post) => serializePostSummary(post, { baseUrl })), pagination }); } catch (error) { console.error("Failed to load bookmarks:", error); return Response.json({ error: "加载失败，请稍后重试" }, { status: 500 }); }`

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/api/bookmarks-route.test.ts`
Expected: PASS。

- [ ] **Step 5: Update `README.md`（主仓库）**

在「微信小程序（只读）」的接口表里：`GET /api/v1/posts/[slug]` 行说明补充「（含点赞数 / 收藏数及当前用户是否已赞 / 已收藏，Bearer 可选）」；接口表末尾追加：

```markdown
| `POST /api/v1/posts/[slug]/like` | 切换点赞（需 `Authorization: Bearer <token>`），返回 `{ liked, likeCount }` |
| `POST /api/v1/posts/[slug]/bookmark` | 切换收藏（需 Bearer），返回 `{ bookmarked, bookmarkCount }` |
| `GET /api/v1/me/bookmarks?page=&pageSize=` | 我的收藏分页列表（需 Bearer，仅返回已发布文章） |
```

- [ ] **Step 6: Run the full backend test suite and typecheck**

Run: `npm test && npx tsc --noEmit`
Expected: 全部 PASS，无类型错误。

- [ ] **Step 7: Commit**

```bash
git add src/app/api/v1/me/bookmarks/route.ts src/lib/api/bookmarks-route.test.ts README.md
git commit -m "feat: add my bookmarks api" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 6: 小程序接口层：类型与新增 API 函数

以下任务的工作目录为 `../inkstack-miniprogram`。

**Files:**
- Modify: `src/types/api.ts`
- Modify: `src/services/api.ts`
- Modify: `src/services/api.test.ts`

**Interfaces:**
- Consumes: `request`、`requestJson`（`./request`）；`ApiListResponse`、`ApiPagination`、`ApiPostDetail`、`ApiPostListItem`。
- Produces:
  - `ApiPostDetail` 新增 `likeCount: number; bookmarkCount: number; liked: boolean; bookmarked: boolean`
  - `export type ApiLikeResult = { liked: boolean; likeCount: number }`
  - `export type ApiBookmarkResult = { bookmarked: boolean; bookmarkCount: number }`
  - `export async function toggleLike(slug: string, baseUrl?: string): Promise<ApiLikeResult>`
  - `export async function toggleBookmark(slug: string, baseUrl?: string): Promise<ApiBookmarkResult>`
  - `export async function fetchMyBookmarks(params: { page?: number; pageSize?: number } = {}, baseUrl?: string): Promise<{ items: ApiPostListItem[]; pagination: ApiPagination }>`

- [ ] **Step 1: Update test to fail** — `src/services/api.test.ts`

- mock 区改为同时导出 `requestJson`：

```ts
const { request, requestJson } = vi.hoisted(() => ({ request: vi.fn(), requestJson: vi.fn() }));
vi.mock("./request", () => ({
  request,
  requestJson,
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
}));
```

- import 改为包含新函数：`import { fetchMyBookmarks, fetchPost, fetchPosts, fetchSite, fetchTags, toggleBookmark, toggleLike } from "./api";`
- 新增用例：

```ts
it("toggles like and bookmark with encoded slugs and no body", async () => {
  requestJson.mockResolvedValueOnce({ data: { liked: true, likeCount: 3 } });
  await expect(toggleLike("hello world", "https://x")).resolves.toEqual({ liked: true, likeCount: 3 });
  expect(requestJson).toHaveBeenCalledWith(
    "POST",
    "/api/v1/posts/hello%20world/like",
    undefined,
    "https://x",
  );

  requestJson.mockResolvedValueOnce({ data: { bookmarked: false, bookmarkCount: 1 } });
  await expect(toggleBookmark("hello", "https://x")).resolves.toEqual({
    bookmarked: false,
    bookmarkCount: 1,
  });
  expect(requestJson).toHaveBeenCalledWith(
    "POST",
    "/api/v1/posts/hello/bookmark",
    undefined,
    "https://x",
  );
});

it("rejects malformed interaction payloads", async () => {
  requestJson.mockResolvedValueOnce({ data: { liked: "yes", likeCount: 3 } });
  const likeError = await toggleLike("hello", "https://x").catch((e) => e);
  expect(likeError).toBeInstanceOf(ApiError);
  expect(likeError.message).toBe("数据格式异常，请稍后重试");

  requestJson.mockResolvedValueOnce({ data: { bookmarked: true } });
  const bookmarkError = await toggleBookmark("hello", "https://x").catch((e) => e);
  expect(bookmarkError).toBeInstanceOf(ApiError);
  expect(bookmarkError.status).toBe(502);
});

it("fetchMyBookmarks passes pagination and unwraps items + pagination", async () => {
  const pagination = { page: 2, pageSize: 5, total: 6, totalPages: 2 };
  request.mockResolvedValue({ data: [{ id: "p1" }], pagination });
  await expect(fetchMyBookmarks({ page: 2, pageSize: 5 }, "https://x")).resolves.toEqual({
    items: [{ id: "p1" }],
    pagination,
  });
  expect(request).toHaveBeenCalledWith(
    "/api/v1/me/bookmarks",
    { page: 2, pageSize: 5 },
    "https://x",
  );

  request.mockResolvedValueOnce({ data: "nope", pagination: undefined });
  const error = await fetchMyBookmarks({}, "https://x").catch((e) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error.message).toBe("数据格式异常，请稍后重试");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/services/api.test.ts`
Expected: FAIL（`toggleLike` 等未导出）。

- [ ] **Step 3: Implement types and service**

- `src/types/api.ts`：`ApiPostDetail` 加四个字段；新增 `ApiLikeResult`、`ApiBookmarkResult`。
- `src/services/api.ts`：从 `./request` 追加导入 `requestJson`。
  - `toggleLike`：`requestJson<{ data: ApiLikeResult }>("POST", \`/api/v1/posts/${encodeURIComponent(slug)}/like\`, undefined, baseUrl)`；校验 `body?.data` 存在、`typeof liked === "boolean"`、`typeof likeCount === "number"`，否则 `throw malformedPayload()`；返回 `body.data`。
  - `toggleBookmark`：同上，路径 `/bookmark`，校验 `bookmarked` / `bookmarkCount`。
  - `fetchMyBookmarks`：`request<ApiListResponse<ApiPostListItem>>("/api/v1/me/bookmarks", { page: params.page, pageSize: params.pageSize }, baseUrl)`；校验条件与 `fetchPosts` 相同（`Array.isArray(body.data)`、`body.pagination.totalPages` 为 number）；返回 `{ items: body.data, pagination: body.pagination }`。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/services/api.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**（在小程序仓库）

```bash
git add src/types/api.ts src/services/api.ts src/services/api.test.ts
git commit -m "feat: add like and bookmark api service" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 7: 详情页底部点赞 / 收藏操作栏

**Files:**
- Modify: `src/pages/post/index.tsx`
- Modify: `src/pages/post/index.scss`

**Interfaces:**
- Consumes: `toggleLike`、`toggleBookmark`（Task 6）；`getStoredToken`、`clearStoredToken`（`@/utils/auth-storage`）；`ApiError`。
- Produces: 无导出接口（页面组件）。

- [ ] **Step 1: Implement action bar in `src/pages/post/index.tsx`**

- import `toggleLike, toggleBookmark`；import `getStoredToken, clearStoredToken`。
- 新增两个忙碌状态：`const [likeBusy, setLikeBusy] = useState(false);` 与 `const [bookmarkBusy, setBookmarkBusy] = useState(false);`（两个按钮互不阻塞，各自防连点）。
- 新增 `requireLogin(action: "点赞" | "收藏")`：`Taro.showModal({ title: "需要登录", content: \`登录后才能${action}\`, confirmText: "去登录", success: (res) => { if (res.confirm) Taro.switchTab({ url: "/pages/mine/index" }); } })`。
- `handleToggleLike`（`handleToggleBookmark` 同构，把 `liked/likeCount/toggleLike/likeBusy/setLikeBusy` 换成 `bookmarked/bookmarkCount/toggleBookmark/bookmarkBusy/setBookmarkBusy`）：
  1. `if (!post || likeBusy) return;`
  2. `if (!getStoredToken()) { requireLogin("点赞"); return; }`
  3. 记录 `previous = { liked: post.liked, likeCount: post.likeCount }`，乐观更新 `setPost((prev) => prev ? { ...prev, liked: !prev.liked, likeCount: prev.likeCount + (prev.liked ? -1 : 1) } : prev)`，`setLikeBusy(true)`。
  4. `try { const res = await toggleLike(slug); setPost((prev) => (prev ? { ...prev, liked: res.liked, likeCount: res.likeCount } : prev)); }`
  5. `catch (e)`：回滚 `setPost((prev) => (prev ? { ...prev, ...previous } : prev))`；若 `e instanceof ApiError && e.status === 401` → `clearStoredToken()` + `Taro.showToast({ title: "登录已失效，请重新登录", icon: "none" })`；否则 `Taro.showToast({ title: e instanceof ApiError ? e.message : "操作失败，请稍后重试", icon: "none" })`。
  6. `finally { setLikeBusy(false); }`
- 把现有 `{!loading && post ? (<View className="post-article">...</View>) : null}` 分支改为 `<>...</>` Fragment：`post-article` 结束后在同一 Fragment 内渲染操作栏：

```tsx
<View className="post-action-bar">
  <View className="post-action" onClick={() => void handleToggleLike()}>
    <Text className={`post-action-icon${post.liked ? " post-action-icon--liked" : ""}`}>
      {post.liked ? "♥" : "♡"}
    </Text>
    <Text className={`post-action-text${post.liked ? " post-action-text--liked" : ""}`}>
      点赞 {post.likeCount}
    </Text>
  </View>
  <View className="post-action" onClick={() => void handleToggleBookmark()}>
    <Text className={`post-action-icon${post.bookmarked ? " post-action-icon--bookmarked" : ""}`}>
      {post.bookmarked ? "★" : "☆"}
    </Text>
    <Text className={`post-action-text${post.bookmarked ? " post-action-text--bookmarked" : ""}`}>
      收藏 {post.bookmarkCount}
    </Text>
  </View>
</View>
```

- 详情加载中 / 404 / 加载失败时操作栏不渲染（沿用现有条件分支）。

- [ ] **Step 2: Add styles in `src/pages/post/index.scss`**

- `.post-article` 的 `padding-bottom` 改为 `calc(140px + env(safe-area-inset-bottom))`，避免内容被操作栏遮挡。
- 新增：`.post-action-bar`（`position: fixed; left: 0; right: 0; bottom: 0; z-index: 10; display: flex; flex-direction: row; background-color: #ffffff; border-top: 1px solid #f1f5f9; padding: 16px 24px calc(16px + env(safe-area-inset-bottom)); box-sizing: border-box;`）、`.post-action`（`flex: 1; display: flex; flex-direction: row; align-items: center; justify-content: center; padding: 12px 0;`）、`.post-action-icon`（`font-size: 40px; color: #6b7280; margin-right: 8px;`）、`.post-action-text`（`font-size: 26px; color: #6b7280;`）；选中态 `.post-action-icon--liked` / `.post-action-text--liked` 用 `#e11d48`，选中态收藏用 `#d97706`。

- [ ] **Step 3: Run tests and build to verify**

Run（小程序仓库）：`npm test && npm run build:weapp`
Expected: 测试全部 PASS，构建成功。

- [ ] **Step 4: Commit**（在小程序仓库）

```bash
git add src/pages/post/index.tsx src/pages/post/index.scss
git commit -m "feat: add like and bookmark bar to post detail page" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 8: 我的收藏页、列表 hook 扩展与「我的」入口

**Files:**
- Modify: `src/hooks/usePostList.ts`
- Modify: `src/hooks/usePostList.test.ts`
- Create: `src/pages/bookmarks/index.tsx`
- Create: `src/pages/bookmarks/index.config.ts`
- Create: `src/pages/bookmarks/index.scss`
- Modify: `src/pages/mine/index.tsx`
- Modify: `src/app.config.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: `fetchMyBookmarks`（Task 6）、`PostCard`、`getStoredToken`、`clearStoredToken`、`ApiError`。
- Produces:
  - `export type PostListFetcher = (params: { page: number; pageSize: number; tag?: string; search?: string }) => Promise<{ items: ApiPostListItem[]; pagination: ApiPagination }>`
  - `export function usePostList(query: PostListQuery = {}, fetcher: PostListFetcher = fetchPosts)`；返回值新增 `errorStatus: number | null`（`ApiError` 的 `status`，非 `ApiError` 为 `0`，无错误为 `null`）。

- [ ] **Step 1: Add failing hook tests** — `src/hooks/usePostList.test.ts` 末尾新增：

```ts
it("uses a custom fetcher when provided", async () => {
  const fetcher = vi.fn().mockResolvedValue(page(1, 1, ["b1"]));
  const { result } = renderHook(() => usePostList({}, fetcher));
  await waitFor(() => expect(result.current.items).toHaveLength(1));
  expect(fetcher).toHaveBeenCalledWith({
    page: 1,
    pageSize: 10,
    tag: undefined,
    search: undefined,
  });
  expect(fetchPosts).not.toHaveBeenCalled();
});

it("exposes the ApiError status on failure and clears it on retry", async () => {
  fetchPosts
    .mockRejectedValueOnce(new ApiError("请先登录", 401))
    .mockResolvedValueOnce(page(1, 1, ["p1"]));
  const { result } = renderHook(() => usePostList());
  await waitFor(() => expect(result.current.errorStatus).toBe(401));
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.errorStatus).toBeNull());
});
```

Run: `npx vitest run src/hooks/usePostList.test.ts`
Expected: FAIL。

- [ ] **Step 2: Implement hook changes in `src/hooks/usePostList.ts`**

- 导出 `PostListFetcher` 类型；`usePostList(query: PostListQuery = {}, fetcher: PostListFetcher = fetchPosts)`。
- `const [errorStatus, setErrorStatus] = useState<number | null>(null);`
- `fetchPage` 中：请求开始 `setErrorStatus(null)`；catch 中 `setErrorStatus(e instanceof ApiError ? e.status : 0)`；依赖数组加入 `fetcher`；调用 `await fetcher({ page, pageSize, tag, search })`。
- 返回值加入 `errorStatus`。

Run: `npx vitest run src/hooks/usePostList.test.ts`
Expected: PASS（原有测试全部保持通过）。

- [ ] **Step 3: Create bookmarks page**

`src/pages/bookmarks/index.config.ts`：

```ts
export default definePageConfig({
  navigationBarTitleText: "我的收藏",
  enablePullDownRefresh: true,
});
```

`src/pages/bookmarks/index.tsx`（结构要点）：

- 外层 `BookmarksPage`：`const [loggedIn, setLoggedIn] = useState(() => getStoredToken() !== null);`
  - `!loggedIn` → `<View className="bookmarks-page"><View className="bookmarks-state"><Text className="bookmarks-state-text">登录后查看收藏</Text><Text className="bookmarks-login" onClick={() => Taro.switchTab({ url: "/pages/mine/index" })}>去登录</Text></View></View>`。
  - 已登录 → `<BookmarksList onAuthExpired={() => { clearStoredToken(); setLoggedIn(false); Taro.showToast({ title: "登录已失效，请重新登录", icon: "none" }); }} />`。
- 内层 `BookmarksList({ onAuthExpired }: { onAuthExpired: () => void })`：
  - `const { items, pagination, loading, initialLoading, error, errorStatus, refresh, loadMore, retry } = usePostList({}, fetchMyBookmarks);`
  - `useEffect(() => { if (errorStatus === 401) onAuthExpired(); }, [errorStatus, onAuthExpired]);`（`onAuthExpired` 需 `useCallback` 稳定引用，或在父组件用 `useCallback` 包裹）。
  - `Taro.usePullDownRefresh(async () => { await refresh(); Taro.stopPullDownRefresh(); }); Taro.useReachBottom(loadMore);`
  - 渲染结构与 `src/pages/posts/index.tsx` 相同（初始加载中、初始失败 + 重试、空列表「还没有收藏的文章」、`items.map(post => <PostCard key={post.id} post={post} />)`、底部加载中 / 加载失败重试 / 没有更多了），类名用 `bookmarks-page`、`bookmarks-state`、`bookmarks-state-text`、`bookmarks-retry`、`bookmarks-list`、`bookmarks-footer`。
- `src/pages/bookmarks/index.scss`：参照 `src/pages/posts/index.scss` 写同名结构（前缀 `bookmarks-`），`.bookmarks-page` 的背景色 `#f5f6f8`、`min-height: 100vh`、`padding: 24px`、`box-sizing: border-box`；`.bookmarks-login` 字号 28px、颜色 `#1f6feb`。

- [ ] **Step 4: Register page and add mine entry**

- `src/app.config.ts`：`pages` 数组在 `"pages/post/index"` 后加入 `"pages/bookmarks/index"`。
- `src/pages/mine/index.tsx`：已登录态的 `mine-card mine-card--menu` 中，在「退出登录」那一行之前加入：

```tsx
<View
  className="mine-menu-row"
  onClick={() => Taro.navigateTo({ url: "/pages/bookmarks/index" })}
>
  <Text className="mine-menu-text">我的收藏</Text>
  <Text className="mine-menu-arrow">›</Text>
</View>
```

- [ ] **Step 5: Update `README.md`（小程序仓库）**

在登录与「我的」说明处补充一句：文章详情页底部可点赞 / 收藏（未登录会引导到「我的」登录），「我的」页有「我的收藏」入口。

- [ ] **Step 6: Run tests and build to verify**

Run（小程序仓库）：`npm test && npm run build:weapp && npm run smoke:runtime`
Expected: 测试 PASS、构建成功、冒烟检查通过。

- [ ] **Step 7: Commit**（在小程序仓库）

```bash
git add src/hooks/usePostList.ts src/hooks/usePostList.test.ts src/pages/bookmarks src/pages/mine/index.tsx src/app.config.ts README.md
git commit -m "feat: add my bookmarks page" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

> 注意：`src/pages/mine/index.tsx`、`src/app.config.ts`、`README.md` 开工前已有未提交改动（我的页改版等），本次提交会一并包含，这是预期行为。

---

## 最终验证（全部任务完成后）

- 主仓库：`npm test && npx tsc --noEmit && npm run build` 全部通过。
- 小程序仓库：`npm test && npm run build:weapp && npm run smoke:runtime` 全部通过。
- 微信开发者工具人工验证（spec 第 7 节）：未登录点赞弹窗 → 去登录到「我的」tab；登录后点赞 / 收藏状态与计数切换，重进详情保持；取消切换恢复；接口失败回滚并 toast；「我的」→「我的收藏」分页、下拉刷新、空状态、点击进入文章；收藏后去详情取消，回列表刷新消失；清掉 token 后点互动按钮弹登录引导。
