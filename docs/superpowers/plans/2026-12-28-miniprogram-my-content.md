# 小程序「我的内容」Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为小程序新增「我的点赞」与「我的评论」两个页面与对应 `/api/v1/me/*` 接口，给 `Like` 增加 `createdAt` 迁移以按点赞时间倒序。

**Architecture:** 主仓库 `fullstack-blog` 给 `Like` 增加 `createdAt`（Prisma 迁移），新增 `src/lib/api/my-content.ts` 查询封装与 `serializeMyComment`，新增 `GET /api/v1/me/likes` 与 `GET /api/v1/me/comments` 两个 Bearer 鉴权路由。小程序 `inkstack-miniprogram` 扩展类型 / `services/api.ts`，新增 `useMyCommentList` hook、`pages/likes` 与 `pages/comments` 两个页面，并在「我的」页加菜单入口。

**Tech Stack:** Next.js 16 Route Handlers、Prisma 7、vitest；Taro 4 + React + TypeScript、vitest。

**Spec:** `docs/superpowers/specs/2026-12-28-miniprogram-my-content-design.md`

## Global Constraints

- 两个仓库：主仓库 `fullstack-blog/`（当前分支 `feat/miniprogram-my-content`）；小程序仓库 `../inkstack-miniprogram/`（分支 `feat/miniprogram`）。各任务提交命令在对应仓库执行。
- 数据库迁移只新增 `Like.createdAt DateTime @default(now())`，非空带默认值，向后兼容；不改其他模型。
- 两个新接口均需 Bearer（`getApiUser` / `unauthorizedResponse()`，未登录 401 `{ error: "请先登录" }`）。
- 分页复用 `parsePaginationQuery`（默认 `page=1` / `pageSize=10`，范围 1–20，非法 400 `"page 参数无效"` / `"pageSize 取值范围为 1–20"`）。
- 响应约定：成功 `{ data, pagination }`，失败 `{ error }`；意外异常 500 `{ error: "加载失败，请稍后重试" }`；文章封面 / 作者头像经 `serializePostSummary` 的 `normalizeImageUrl` 归一化（`NEXT_PUBLIC_APP_URL`）。
- 我的点赞：`where: { userId, post: { published: true } }`，按 `like.createdAt` 倒序，映射为 `ApiPostListItem[]`。
- 我的评论：`where: { authorId: userId, approved: true, post: { published: true } }`，按评论 `createdAt` 倒序；返回 `ApiMyComment = { id, content, createdAt, parentId, post: { slug, title } }`，不返回作者信息、`postId`、`approved`。
- 实时查询，不放进 `"use cache"`；Route Handler 不调用 `updateTag` / `revalidateTag`。
- 小程序端：未登录显示「登录后查看…」+「去登录」（`Taro.switchTab({ url: "/pages/mine/index" })`）；401 时 `clearStoredToken()`、回到未登录态、toast「登录已失效，请重新登录」；删除评论二次确认后调已存在的 `deleteComment(id)`，成功本地移除。
- 每个任务只 `git add` 列出的文件，禁止 `git add -A`；commit message 以 `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>` 结尾。
- 小程序仓库开工前仍有未提交的无关文件（`babel.config.js`、`config/index.ts`、`project.config.json`、`src/pages/mine/index.config.ts`、`src/pages/mine/index.scss`、`design/`、`docs/`），不要动它们。

## Review Focus

- 「我的点赞」中文章被取消发布后不应出现（`where.post.published: true`）（Task 2 测试）。
- 「我的评论」中被后台隐藏（`approved: false`）或所属文章取消发布的评论不应出现（Task 2 测试）。
- 两个新接口无 token 返回 401、`pageSize > 20` 返回 400、`page` 超出总页数返回 200 且 `data: []`（Task 3 测试）。
- `Like.createdAt` 迁移为非空且带默认值，已有记录回填（Task 1 迁移 SQL 检查 + `prisma migrate status`）。
- 我的评论删除后本地移除、401 时清 token 回到未登录态（Task 5 hook 测试 + 页面实现）。

---

### Task 1: `Like.createdAt` 数据库迁移

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_add_like_created_at/migration.sql`

**Interfaces:**
- Produces: `Like.createdAt: Date`（Prisma 客户端类型自动更新，后续任务按 `like.createdAt` 排序和查询）。

- [ ] **Step 1: Update the Prisma model**

`prisma/schema.prisma` 的 `model Like` 改为：

```prisma
model Like {
  userId    String
  postId    String
  createdAt DateTime @default(now())

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
  post Post @relation(fields: [postId], references: [id], onDelete: Cascade)

  @@id([userId, postId])
  @@map("likes")
}
```

- [ ] **Step 2: Generate and apply the migration**

Run: `npx prisma migrate dev --name add_like_created_at`
Expected: 生成 `prisma/migrations/<timestamp>_add_like_created_at/migration.sql` 并应用成功。

若该命令因 shadow database 权限等原因无法执行，改为手写迁移文件（目录名使用当前时间戳，如 `20261228120000_add_like_created_at`），`migration.sql` 内容：

```sql
-- AlterTable
ALTER TABLE "likes" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
```

然后执行 `npx prisma migrate deploy && npx prisma generate`。

- [ ] **Step 3: Verify the migration**

Run: `npx prisma migrate status` → 显示数据库 schema 已是最新（无 pending migrations）。
检查生成的 `migration.sql` 包含 `ADD COLUMN "createdAt"` 且为 `NOT NULL DEFAULT CURRENT_TIMESTAMP`。
Run: `npm test && npx tsc --noEmit` → 全部 PASS、无类型错误。

- [ ] **Step 4: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat: add createdAt to likes table" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 2: 我的内容查询与序列化

**Files:**
- Create: `src/lib/api/my-content.ts`
- Create: `src/lib/api/my-content.test.ts`
- Modify: `src/lib/api/serialize.ts`
- Modify: `src/lib/api/serialize.test.ts`

**Interfaces:**
- Consumes: `db` from `@/lib/db`；`PostListItemSource` from `./serialize`。
- Produces:
  - `my-content.ts`：
    - `export type MyCommentRecord = { id: string; content: string; createdAt: Date; parentId: string | null; post: { slug: string; title: string } }`
    - `export type LikedPostsPage = { posts: PostListItemSource[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } }`
    - `export type MyCommentsPage = { comments: MyCommentRecord[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } }`
    - `export async function getLikedPosts(userId: string, options: { page: number; pageSize: number }): Promise<LikedPostsPage>`
    - `export async function getMyComments(userId: string, options: { page: number; pageSize: number }): Promise<MyCommentsPage>`
  - `serialize.ts`：
    - `export type ApiMyComment = { id: string; content: string; createdAt: string; parentId: string | null; post: { slug: string; title: string } }`
    - `export function serializeMyComment(comment: MyCommentRecord): ApiMyComment`

- [ ] **Step 1: Write failing serializer test** — 在 `src/lib/api/serialize.test.ts` 的 import 中加入 `serializeMyComment`，新增：

```ts
describe("serializeMyComment", () => {
  it("serializes dates and keeps parentId and post info", () => {
    const createdAt = new Date("2026-12-02T00:00:00.000Z");
    expect(
      serializeMyComment({
        id: "c1",
        content: "你好",
        createdAt,
        parentId: "c0",
        post: { slug: "hello", title: "标题" },
      }),
    ).toEqual({
      id: "c1",
      content: "你好",
      createdAt: "2026-12-02T00:00:00.000Z",
      parentId: "c0",
      post: { slug: "hello", title: "标题" },
    });
  });
});
```

Run: `npx vitest run src/lib/api/serialize.test.ts`
Expected: FAIL（`serializeMyComment` 未导出）。

- [ ] **Step 2: Implement `serializeMyComment` in `src/lib/api/serialize.ts`**

```ts
export type ApiMyComment = {
  id: string;
  content: string;
  createdAt: string;
  parentId: string | null;
  post: { slug: string; title: string };
};

export function serializeMyComment(comment: {
  id: string;
  content: string;
  createdAt: Date;
  parentId: string | null;
  post: { slug: string; title: string };
}): ApiMyComment {
  return {
    id: comment.id,
    content: comment.content,
    createdAt: comment.createdAt.toISOString(),
    parentId: comment.parentId,
    post: { slug: comment.post.slug, title: comment.post.title },
  };
}
```

Run: `npx vitest run src/lib/api/serialize.test.ts`
Expected: PASS。

- [ ] **Step 3: Write failing data tests** — 创建 `src/lib/api/my-content.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { likeFindMany, likeCount, commentFindMany, commentCount } = vi.hoisted(() => ({
  likeFindMany: vi.fn(),
  likeCount: vi.fn(),
  commentFindMany: vi.fn(),
  commentCount: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    like: { findMany: likeFindMany, count: likeCount },
    comment: { findMany: commentFindMany, count: commentCount },
  },
}));

import { getLikedPosts, getMyComments } from "./my-content";

const createdAt = new Date("2026-12-01T00:00:00.000Z");
const commentAt = new Date("2026-12-02T00:00:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getLikedPosts", () => {
  it("queries published liked posts newest like first and maps post summaries", async () => {
    likeFindMany.mockResolvedValue([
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
    likeCount.mockResolvedValue(11);

    await expect(getLikedPosts("u1", { page: 2, pageSize: 10 })).resolves.toEqual({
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

    const args = likeFindMany.mock.calls[0][0];
    expect(args.where).toEqual({ userId: "u1", post: { published: true } });
    expect(args.orderBy).toEqual({ createdAt: "desc" });
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
    expect(likeCount).toHaveBeenCalledWith({
      where: { userId: "u1", post: { published: true } },
    });
  });
});

describe("getMyComments", () => {
  it("queries approved comments on published posts newest first", async () => {
    const rows = [
      {
        id: "c1",
        content: "你好",
        createdAt: commentAt,
        parentId: null,
        post: { slug: "hello", title: "标题" },
      },
    ];
    commentFindMany.mockResolvedValue(rows);
    commentCount.mockResolvedValue(5);

    await expect(getMyComments("u1", { page: 1, pageSize: 10 })).resolves.toEqual({
      comments: rows,
      pagination: { page: 1, pageSize: 10, total: 5, totalPages: 1 },
    });

    const args = commentFindMany.mock.calls[0][0];
    expect(args.where).toEqual({
      authorId: "u1",
      approved: true,
      post: { published: true },
    });
    expect(args.orderBy).toEqual({ createdAt: "desc" });
    expect(args.skip).toBe(0);
    expect(args.take).toBe(10);
    expect(args.select).toEqual({
      id: true,
      content: true,
      createdAt: true,
      parentId: true,
      post: { select: { slug: true, title: true } },
    });
    expect(commentCount).toHaveBeenCalledWith({
      where: { authorId: "u1", approved: true, post: { published: true } },
    });
  });
});
```

Run: `npx vitest run src/lib/api/my-content.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 4: Implement `src/lib/api/my-content.ts`**

- `getLikedPosts(userId, { page, pageSize })`：并行 `db.like.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize, include: { post: { include: { author: { select: { name: true, image: true } }, tags: { include: { tag: { select: { id: true, name: true, slug: true, color: true } } } } } } } })` 与 `db.like.count({ where })`，`where = { userId, post: { published: true } }`；把每条 `like.post` 映射为 `PostListItemSource`（`id/title/slug/excerpt/coverImage/publishedAt/createdAt/readingTime/viewCount/tags/author`）。
- `getMyComments(userId, { page, pageSize })`：并行 `db.comment.findMany({ where, orderBy: { createdAt: "desc" }, skip, take, select: { id: true, content: true, createdAt: true, parentId: true, post: { select: { slug: true, title: true } } } })` 与 `db.comment.count({ where })`，`where = { authorId: userId, approved: true, post: { published: true } }`。
- 两个函数都返回 `pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) }`。

Run: `npx vitest run src/lib/api/my-content.test.ts src/lib/api/serialize.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/lib/api/my-content.ts src/lib/api/my-content.test.ts src/lib/api/serialize.ts src/lib/api/serialize.test.ts
git commit -m "feat: add my likes and my comments queries" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 3: 我的点赞 / 我的评论接口与主仓库文档

**Files:**
- Create: `src/app/api/v1/me/likes/route.ts`
- Create: `src/app/api/v1/me/comments/route.ts`
- Test: `src/lib/api/my-content-routes.test.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: `getApiUser` / `unauthorizedResponse`（`@/lib/api/client-auth`）；`parsePaginationQuery`（`@/lib/api/params`）；`getLikedPosts` / `getMyComments`（`@/lib/api/my-content`）；`serializePostSummary` / `serializeMyComment`（`@/lib/api/serialize`）。
- Produces:
  - `GET /api/v1/me/likes?page=&pageSize=` → 200 `{ data: ApiPostListItem[], pagination }`；401 / 400 / 500 `{ error: "加载失败，请稍后重试" }`
  - `GET /api/v1/me/comments?page=&pageSize=` → 200 `{ data: ApiMyComment[], pagination }`；401 / 400 / 500 同上

- [ ] **Step 1: Write failing route tests** — 创建 `src/lib/api/my-content-routes.test.ts`：

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({
  getApiUser,
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));

const { getLikedPosts, getMyComments } = vi.hoisted(() => ({
  getLikedPosts: vi.fn(),
  getMyComments: vi.fn(),
}));
vi.mock("@/lib/api/my-content", () => ({ getLikedPosts, getMyComments }));

import { GET as getMyLikesRoute } from "@/app/api/v1/me/likes/route";
import { GET as getMyCommentsRoute } from "@/app/api/v1/me/comments/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER", wechatOpenId: "o-1" };
const createdAt = new Date("2026-12-01T00:00:00.000Z");

const likedPost = {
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

describe("GET /api/v1/me/likes", () => {
  it("returns 401 without a valid token", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await getMyLikesRoute(new Request(`${BASE}/api/v1/me/likes`));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "请先登录" });
    expect(getLikedPosts).not.toHaveBeenCalled();
  });

  it("rejects invalid pagination with 400", async () => {
    const res = await getMyLikesRoute(new Request(`${BASE}/api/v1/me/likes?pageSize=21`));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "pageSize 取值范围为 1–20" });
    expect(getLikedPosts).not.toHaveBeenCalled();
  });

  it("returns serialized liked posts with pagination", async () => {
    getLikedPosts.mockResolvedValue({
      posts: [likedPost],
      pagination: { page: 2, pageSize: 5, total: 6, totalPages: 2 },
    });
    const res = await getMyLikesRoute(new Request(`${BASE}/api/v1/me/likes?page=2&pageSize=5`));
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
    expect(getLikedPosts).toHaveBeenCalledWith("u1", { page: 2, pageSize: 5 });
  });

  it("returns an empty page past the last page", async () => {
    getLikedPosts.mockResolvedValue({
      posts: [],
      pagination: { page: 5, pageSize: 10, total: 1, totalPages: 1 },
    });
    const res = await getMyLikesRoute(new Request(`${BASE}/api/v1/me/likes?page=5`));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ data: [] });
  });

  it("returns 500 when the query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getLikedPosts.mockRejectedValue(new Error("db down"));
    const res = await getMyLikesRoute(new Request(`${BASE}/api/v1/me/likes`));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "加载失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});

describe("GET /api/v1/me/comments", () => {
  it("returns 401 without a valid token", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await getMyCommentsRoute(new Request(`${BASE}/api/v1/me/comments`));
    expect(res.status).toBe(401);
    expect(getMyComments).not.toHaveBeenCalled();
  });

  it("rejects invalid pagination with 400", async () => {
    const res = await getMyCommentsRoute(new Request(`${BASE}/api/v1/me/comments?page=0`));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "page 参数无效" });
    expect(getMyComments).not.toHaveBeenCalled();
  });

  it("returns serialized my comments with pagination", async () => {
    getMyComments.mockResolvedValue({
      comments: [
        {
          id: "c1",
          content: "你好",
          createdAt: new Date("2026-12-02T00:00:00.000Z"),
          parentId: null,
          post: { slug: "hello", title: "标题" },
        },
      ],
      pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
    });
    const res = await getMyCommentsRoute(new Request(`${BASE}/api/v1/me/comments`));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: [
        {
          id: "c1",
          content: "你好",
          createdAt: "2026-12-02T00:00:00.000Z",
          parentId: null,
          post: { slug: "hello", title: "标题" },
        },
      ],
      pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
    });
    expect(getMyComments).toHaveBeenCalledWith("u1", { page: 1, pageSize: 10 });
  });

  it("returns 500 when the query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getMyComments.mockRejectedValue(new Error("db down"));
    const res = await getMyCommentsRoute(new Request(`${BASE}/api/v1/me/comments`));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "加载失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
```

Run: `npx vitest run src/lib/api/my-content-routes.test.ts`
Expected: FAIL（路由模块不存在）。

- [ ] **Step 2: Implement both routes**

两个路由结构相同：
1. `const user = await getApiUser(request); if (!user) return unauthorizedResponse();`
2. `const parsed = parsePaginationQuery(new URL(request.url).searchParams); if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });`
3. `try` 内调查询函数（`getLikedPosts` / `getMyComments`），`baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? ""`，映射序列化后返回 `{ data, pagination }`；catch 打日志（`Failed to load my likes:` / `Failed to load my comments:`）返回 500 `"加载失败，请稍后重试"`。
- likes：`data: posts.map((post) => serializePostSummary(post, { baseUrl }))`
- comments：`data: comments.map((comment) => serializeMyComment(comment))`

Run: `npx vitest run src/lib/api/my-content-routes.test.ts`
Expected: PASS。

- [ ] **Step 3: Update `README.md`（主仓库）**

在「微信小程序（只读）」接口表的 `DELETE /api/v1/comments/[id]` 行后追加：

```markdown
| `GET /api/v1/me/likes?page=&pageSize=` | 我的点赞分页列表（需 Bearer，仅返回已发布文章，按点赞时间倒序） |
| `GET /api/v1/me/comments?page=&pageSize=` | 我的评论分页列表（需 Bearer，仅返回已通过审核且文章已发布的评论，按时间倒序） |
```

- [ ] **Step 4: Run the full backend suite and typecheck**

Run: `npm test && npx tsc --noEmit`
Expected: 全部 PASS，无类型错误。

- [ ] **Step 5: Commit**

```bash
git add src/app/api/v1/me/likes/route.ts src/app/api/v1/me/comments/route.ts src/lib/api/my-content-routes.test.ts README.md
git commit -m "feat: add my likes and my comments endpoints" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 4: 小程序「我的内容」接口层

以下任务的工作目录为 `../inkstack-miniprogram`。

**Files:**
- Modify: `src/types/api.ts`
- Modify: `src/services/api.ts`
- Modify: `src/services/api.test.ts`

**Interfaces:**
- Consumes: `request`、`requestJson`（`./request`）；`ApiPagination`、`ApiPostListItem`、`ApiListResponse`。
- Produces:
  - `export type ApiMyComment = { id: string; content: string; createdAt: string; parentId: string | null; post: { slug: string; title: string } }`
  - `export async function fetchMyLikes(params: { page?: number; pageSize?: number } = {}, baseUrl?: string): Promise<{ items: ApiPostListItem[]; pagination: ApiPagination }>`
  - `export async function fetchMyComments(params: { page?: number; pageSize?: number } = {}, baseUrl?: string): Promise<{ items: ApiMyComment[]; pagination: ApiPagination }>`

- [ ] **Step 1: Add failing tests** — `src/services/api.test.ts` 的 import 加入 `fetchMyComments, fetchMyLikes`，新增：

```ts
it("fetches my likes with pagination", async () => {
  const pagination = { page: 2, pageSize: 5, total: 6, totalPages: 2 };
  request.mockResolvedValue({ data: [{ id: "p1" }], pagination });
  await expect(fetchMyLikes({ page: 2, pageSize: 5 }, "https://x")).resolves.toEqual({
    items: [{ id: "p1" }],
    pagination,
  });
  expect(request).toHaveBeenCalledWith(
    "/api/v1/me/likes",
    { page: 2, pageSize: 5 },
    "https://x",
  );

  request.mockResolvedValueOnce({ data: "nope", pagination: undefined });
  await expect(fetchMyLikes({}, "https://x")).rejects.toBeInstanceOf(ApiError);
});

it("fetches my comments and validates their shape", async () => {
  const comment = {
    id: "c1",
    content: "你好",
    createdAt: "2026-12-02T00:00:00.000Z",
    parentId: null,
    post: { slug: "hello", title: "标题" },
  };
  const pagination = { page: 1, pageSize: 10, total: 1, totalPages: 1 };
  request.mockResolvedValue({ data: [comment], pagination });
  await expect(fetchMyComments({}, "https://x")).resolves.toEqual({
    items: [comment],
    pagination,
  });
  expect(request).toHaveBeenCalledWith("/api/v1/me/comments", { page: undefined, pageSize: undefined }, "https://x");

  request.mockResolvedValueOnce({ data: [{ id: "c1", content: "你好" }], pagination });
  const error = await fetchMyComments({}, "https://x").catch((e) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error.message).toBe("数据格式异常，请稍后重试");

  request.mockResolvedValueOnce({ data: [comment], pagination: undefined });
  await expect(fetchMyComments({}, "https://x")).rejects.toBeInstanceOf(ApiError);
});
```

Run: `npx vitest run src/services/api.test.ts`
Expected: FAIL（函数未导出）。

- [ ] **Step 2: Implement types and service**

- `src/types/api.ts`：新增 `ApiMyComment`（如上）。
- `src/services/api.ts`：
  - `fetchMyLikes`：`request<ApiListResponse<ApiPostListItem>>("/api/v1/me/likes", { page: params.page, pageSize: params.pageSize }, baseUrl)`；校验与 `fetchPosts` 相同（`Array.isArray(body.data)`、`body.pagination.totalPages` 为 number），返回 `{ items: body.data, pagination: body.pagination }`。
  - `fetchMyComments`：`request<ApiListResponse<ApiMyComment>>("/api/v1/me/comments", { page: params.page, pageSize: params.pageSize }, baseUrl)`；校验 `body.data` 为数组、`pagination.totalPages` 为 number，且每项满足：`id/content/createdAt` 为 string、`parentId` 为 string 或 null、`post` 为对象且 `slug/title` 为 string；否则抛 `malformedPayload()`；返回 `{ items, pagination }`。

- [ ] **Step 3: Run tests to verify they pass**

Run: `npx vitest run src/services/api.test.ts`
Expected: PASS。

- [ ] **Step 4: Commit**（在小程序仓库）

```bash
git add src/types/api.ts src/services/api.ts src/services/api.test.ts
git commit -m "feat: add my likes and my comments api service" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 5: 小程序「我的点赞」「我的评论」页面与入口

**Files:**
- Create: `src/hooks/useMyCommentList.ts`
- Create: `src/hooks/useMyCommentList.test.ts`
- Create: `src/pages/likes/index.tsx`
- Create: `src/pages/likes/index.config.ts`
- Create: `src/pages/likes/index.scss`
- Create: `src/pages/comments/index.tsx`
- Create: `src/pages/comments/index.config.ts`
- Create: `src/pages/comments/index.scss`
- Modify: `src/pages/mine/index.tsx`
- Modify: `src/app.config.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: `fetchMyLikes`、`fetchMyComments`（Task 4）；`deleteComment`（已有）；`usePostList`（已有）；`PostCard`；`getStoredToken` / `clearStoredToken`；`ApiError`；`formatDate`。
- Produces: `export function useMyCommentList(pageSize?: number)` 返回 `{ items, pagination, loading, initialLoading, error, errorStatus, refresh, loadMore, retry }`（与 `usePostList` 同名同义，`items: ApiMyComment[]`，内部调用 `fetchMyComments`）。

- [ ] **Step 1: Write failing hook tests** — 创建 `src/hooks/useMyCommentList.test.ts`（`// @vitest-environment jsdom`，mock `@/services/api` 的 `fetchMyComments` 与 `@/services/request` 的 `ApiError`，模式参照 `usePostList.test.ts`）：

```ts
// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchMyComments } = vi.hoisted(() => ({ fetchMyComments: vi.fn() }));
vi.mock("@/services/api", () => ({ fetchMyComments }));
vi.mock("@/services/request", () => ({
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
}));

import { ApiError } from "@/services/request";
import { useMyCommentList } from "./useMyCommentList";

function page(pageNumber: number, totalPages: number, ids: string[]) {
  return {
    items: ids.map((id) => ({ id })),
    pagination: { page: pageNumber, pageSize: 10, total: totalPages * 10, totalPages },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useMyCommentList", () => {
  it("loads the first page on mount and appends on loadMore", async () => {
    fetchMyComments.mockResolvedValueOnce(page(1, 2, ["c1"])).mockResolvedValueOnce(page(2, 2, ["c2"]));
    const { result } = renderHook(() => useMyCommentList());
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    expect(fetchMyComments).toHaveBeenCalledWith({ page: 1, pageSize: 10 });

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.items.map((item) => item.id)).toEqual(["c1", "c2"]));
  });

  it("exposes the ApiError status and clears it on retry", async () => {
    fetchMyComments
      .mockRejectedValueOnce(new ApiError("请先登录", 401))
      .mockResolvedValueOnce(page(1, 1, ["c1"]));
    const { result } = renderHook(() => useMyCommentList());
    await waitFor(() => expect(result.current.errorStatus).toBe(401));

    act(() => result.current.retry());
    await waitFor(() => expect(result.current.errorStatus).toBeNull());
    expect(result.current.items.map((item) => item.id)).toEqual(["c1"]);
  });

  it("replaces the list with page 1 on refresh", async () => {
    fetchMyComments.mockResolvedValueOnce(page(1, 2, ["c1"])).mockResolvedValueOnce(page(1, 2, ["c9"]));
    const { result } = renderHook(() => useMyCommentList());
    await waitFor(() => expect(result.current.items).toHaveLength(1));

    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.items.map((item) => item.id)).toEqual(["c9"]);
  });
});
```

Run: `npx vitest run src/hooks/useMyCommentList.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 2: Implement `src/hooks/useMyCommentList.ts`**

参照 `src/hooks/usePostList.ts` 的分页 / 请求序号 / `loadingRef` / `errorStatus` 逻辑：
- `export function useMyCommentList(pageSize = 10)`
- `fetchPage(page, mode)` 调 `fetchMyComments({ page, pageSize })`，与 `usePostList` 相同的 `requestSeq` 防过期、`error`、`errorStatus`（`e instanceof ApiError ? e.status : 0`）、`loading` 处理。
- 返回 `{ items, pagination, loading, initialLoading: loading && items.length === 0, error, errorStatus, refresh, loadMore, retry }`。

Run: `npx vitest run src/hooks/useMyCommentList.test.ts`
Expected: PASS。

- [ ] **Step 3: Create the likes page**

- `src/pages/likes/index.config.ts`：

```ts
export default definePageConfig({
  navigationBarTitleText: "我的点赞",
  enablePullDownRefresh: true,
});
```

- `src/pages/likes/index.tsx`：结构参照 `src/pages/bookmarks/index.tsx`：
  - 外层 `loggedIn`（初始 `getStoredToken() !== null`）；未登录显示「登录后查看点赞」+「去登录」（`Taro.switchTab({ url: "/pages/mine/index" })`）。
  - 已登录渲染内层列表组件：`usePostList({}, fetchMyLikes)`；`Taro.usePullDownRefresh` + `Taro.useReachBottom(loadMore)`；`errorStatus === 401` 时调用 `onAuthExpired`（清 token、切回未登录、toast「登录已失效，请重新登录」）；列表复用 `PostCard`；加载中 / 初始错误+重试 / 空列表「还没有点赞的文章」/ 没有更多了；类名前缀 `likes-`。
- `src/pages/likes/index.scss`：参照 `src/pages/bookmarks/index.scss`，类名 `likes-page`、`likes-state`、`likes-state-text`、`likes-login`、`likes-retry`、`likes-list`、`likes-footer`。

- [ ] **Step 4: Create the comments page**

- `src/pages/comments/index.config.ts`：

```ts
export default definePageConfig({
  navigationBarTitleText: "我的评论",
  enablePullDownRefresh: true,
});
```

- `src/pages/comments/index.tsx`：
  - 外层 `loggedIn`（初始 `getStoredToken() !== null`）；未登录显示「登录后查看评论」+「去登录」。
  - 内层列表组件：`const { items, pagination, loading, initialLoading, error, errorStatus, refresh, loadMore, retry } = useMyCommentList();`；`Taro.usePullDownRefresh` + `Taro.useReachBottom(loadMore)`；`errorStatus === 401` → `onAuthExpired`。
  - 状态：初始加载中「加载中...」；初始错误（且 `errorStatus !== 401`）+「重试」；空列表「还没有评论」；底部加载中 / 加载失败点击重试 / 没有更多了。
  - 列表项（`items.map`）：`<View className="comments-item" onClick={() => Taro.navigateTo({ url: \`/pages/post/index?slug=${encodeURIComponent(item.post.slug)}\` })}>`：
    - 文章标题 `<Text className="comments-item-post">{item.post.title}</Text>`
    - 正文 `<Text className="comments-item-content">{item.content}</Text>`
    - 底部行：时间 `<Text className="comments-item-time">{formatDate(item.createdAt)}</Text>` + 删除 `<Text className="comments-item-delete" onClick={(e) => { e.stopPropagation(); void handleDelete(item); }}>删除</Text>`（`stopPropagation` 避免同时触发进入文章；若 Taro 事件对象无 `stopPropagation`，可把删除按钮放在行外层并用外层布局处理点击冒泡——以构建/运行时验证为准）。
  - `handleDelete(item)`：`if (deletingId) return;` → `Taro.showModal({ title: "删除评论", content: "确定删除这条评论吗？", confirmColor: "#ef4444" })`，取消直接返回；确认后 `setDeletingId(item.id)` → `await deleteComment(item.id)` → `setItems` 无直接 setter 时：通过 hook 暴露 `removeItem(id)`（在 `useMyCommentList` 返回值中增加 `removeItem: (id: string) => void`，使用 `setItems((prev) => prev.filter((i) => i.id !== id))`；给 hook 增加一个测试：调用 `removeItem("c1")` 后 `items` 不含 `c1`）→ toast「评论已删除」；401 走 `onAuthExpired`；其它错误 toast `ApiError.message`；finally `setDeletingId(null)`。
  - 注：`removeItem` 为 hook 新增返回字段，Step 2 实现时一并加入，Step 1 测试中同时覆盖该行为（在第一个用例追加：`act(() => result.current.removeItem("c1")); expect(result.current.items).toEqual([])`）。
- `src/pages/comments/index.scss`：页面容器 + 状态样式（参照 `bookmarks`）+ 列表项卡片（白底圆角、标题 28px `#111827`、正文 26px `#4b5563` `white-space: pre-wrap`、时间 22px `#9ca3af`、删除 24px `#ef4444`）。

- [ ] **Step 5: Add mine entries and register pages**

- `src/pages/mine/index.tsx`：在已登录态菜单卡片中「我的收藏」行之后依次加入：

```tsx
<View
  className="mine-menu-row"
  onClick={() => Taro.navigateTo({ url: "/pages/likes/index" })}
>
  <Text className="mine-menu-text">我的点赞</Text>
  <Text className="mine-menu-arrow">›</Text>
</View>
<View
  className="mine-menu-row"
  onClick={() => Taro.navigateTo({ url: "/pages/comments/index" })}
>
  <Text className="mine-menu-text">我的评论</Text>
  <Text className="mine-menu-arrow">›</Text>
</View>
```

- `src/app.config.ts`：`pages` 中注册 `"pages/likes/index"` 与 `"pages/comments/index"`（放在 `"pages/bookmarks/index"` 之后）。

- [ ] **Step 6: Update `README.md`（小程序仓库）**

在「我的收藏」相关说明附近补充：

```markdown
- 我的内容：「我的」页提供「我的点赞」「我的评论」入口；「我的点赞」按点赞时间倒序展示已发布文章，「我的评论」展示已通过审核的评论（可点击进入文章、删除自己的评论）。
```

- [ ] **Step 7: Run tests and build to verify**

Run（小程序仓库）：`npm test && npm run build:weapp && npm run smoke:runtime`
Expected: 测试 PASS、构建成功、`APP_LOADED_OK`。

- [ ] **Step 8: Commit**（在小程序仓库）

```bash
git add src/hooks/useMyCommentList.ts src/hooks/useMyCommentList.test.ts src/pages/likes src/pages/comments src/pages/mine/index.tsx src/app.config.ts README.md
git commit -m "feat: add my likes and my comments pages" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

> 注意：`src/pages/mine/index.tsx`、`src/app.config.ts`、`README.md` 里可能已有上一次提交后新增的少量改动（之前均已提交，不应再有）；提交前先 `git diff --stat` 确认只包含本任务改动。

---

## 最终验证（全部任务完成后）

- 主仓库：`npm test && npx tsc --noEmit && npm run build` 全部通过；`npx prisma migrate status` 显示最新。
- 小程序仓库：`npm test && npm run build:weapp && npm run smoke:runtime` 全部通过。
- 微信开发者工具人工验证（spec 第 7 节）：「我的」页出现「我的点赞」「我的评论」入口；未登录进入显示登录引导；登录后我的点赞按最近点赞排序、下拉刷新 / 翻页 / 空状态 / 点击进入文章；我的评论显示文章标题、正文、时间，点击进入文章，删除二次确认后消失；清掉 token 后进入页面回到未登录态；401 提示并回到未登录态。
