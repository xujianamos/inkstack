# 小程序评论与微信内容安全 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为小程序文章详情页新增评论区（查看 / 发表 / 回复一级评论 / 删除自己的评论），并在评论与昵称写入前接入微信文本内容安全检测 `msgSecCheck`。

**Architecture:** 主仓库 `fullstack-blog` 新增 `src/lib/api/comments.ts`（实时查询）与评论序列化，新增 3 个 `/api/v1` 评论路由并扩展 `PATCH /api/v1/me`；`src/lib/wechat.ts` 新增 `msgSecCheck`，`getApiUser` 返回 `wechatOpenId`。小程序 `inkstack-miniprogram` 新增 `CommentSection` 组件挂到文章详情页，并扩展 `services/api.ts` 与类型。

**Tech Stack:** Next.js 16 Route Handlers、Prisma 7、zod、vitest；Taro 4 + React + TypeScript、vitest。

**Spec:** `docs/superpowers/specs/2026-12-28-miniprogram-comments-design.md`

## Global Constraints

- 两个仓库：主仓库 `fullstack-blog/`（本计划文件所在仓库，当前分支 `feat/miniprogram-comments`）；小程序仓库 `../inkstack-miniprogram/`（分支 `feat/miniprogram`）。各任务提交命令在对应仓库执行。
- 不新增数据库迁移，复用 `Comment` 表；`approved` 默认 `true`。
- 评论正文 trim 后 1–5000 字符；错误文案 `"评论内容不能为空"` / `"评论不能超过 5000 字符"`。
- 只允许回复顶级评论（`parentId === null`），父评论须存在、属于同一篇文章、已通过审核；否则 400 `"父评论不存在"`；父评论是回复 → 400 `"只能回复一级评论"`。
- 内容安全 fail closed：`msgSecCheck` 拒绝 → 评论 400 `"评论内容未通过安全检测，请修改后重试"` / 昵称 400 `"昵称未通过安全检测，请修改后重试"`；服务不可用（缺凭据、openid 为空、token 失败、HTTP/解析错误、非 0 errcode、缺 `result`）→ 502 `"内容安全检测失败，请稍后重试"`。`errcode 40001` 清 token 缓存重试一次；`errcode 87014` 或 `result.suggest` 为 `risky` / `review` 视为拒绝。
- 鉴权：`getApiUser` / `unauthorizedResponse()`；需要登录的接口未登录 401 `{ error: "请先登录" }`。GET 评论的 Bearer 可选（无效 token 按未登录处理，不返回 401），`canDelete` 仅作者本人为 true。删除他人评论 403 `"无权删除该评论"`，评论不存在 404 `"评论不存在"`。
- slug 校验 `parsePostSlug`（400 `"无效的文章标识"`）；只允许已发布文章，不存在 / 未发布 404 `"文章不存在"`（复用 `findPublishedPostIdBySlug`）。
- 评论实时查询，不放进 `"use cache"`；Route Handler 不调用 `updateTag` / `revalidateTag`。
- 删除顶级评论：事务内先 `deleteMany({ parentId: id })` 再 `delete({ id })`。
- 小程序端：正文用 `<Text>` 渲染；未登录点「回复」/ 提交评论弹窗引导 `Taro.switchTab({ url: "/pages/mine/index" })`；401 时 `clearStoredToken()` + toast「登录已失效，请重新登录」；错误 toast 展示 `ApiError.message`。
- 每个任务只 `git add` 列出的文件，禁止 `git add -A`；commit message 以 `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>` 结尾。
- 小程序仓库开工前仍有未提交的无关文件（`babel.config.js`、`config/index.ts`、`project.config.json`、`src/pages/mine/index.config.ts`、`src/pages/mine/index.scss`、`design/`、`docs/`），不要动它们。

## Review Focus

- 微信 access_token 失效（`errcode 40001`）时自动重试一次；重试仍失败按服务不可用 502 处理且不创建评论 / 不更新昵称（Task 1、Task 2、Task 4 测试）。
- 父评论属于其它文章、已隐藏或不存在时回复应被拒绝为 400 `"父评论不存在"`，且不创建评论（Task 4 测试）。
- 删除他人评论应返回 403 且不执行删除事务（Task 5 测试）。
- GET 评论携带无效 / 过期 token 时应仍返回 200 评论列表且 `canDelete` 全部为 false，不阻塞阅读（Task 4 测试）。
- 评论正文首尾空白：`"  hi  "` 存为 `"hi"`；仅空白内容返回 400（Task 4 测试）。

---

### Task 1: 微信文本内容安全与鉴权用户扩展

**Files:**
- Modify: `src/lib/wechat.ts`
- Modify: `src/lib/wechat.test.ts`
- Modify: `src/lib/api/client-auth.ts`
- Modify: `src/lib/api/client-auth.test.ts`

**Interfaces:**
- Consumes: 现有 `getCredentials`、`getAccessToken`、`clearAccessTokenCache`、`readJson`（均在 `src/lib/wechat.ts` 内部）。
- Produces:
  - `export type MsgSecCheckScene = 1 | 2 | 3 | 4`
  - `export type MsgSecCheckResult = { ok: true } | { ok: false; rejected: boolean }`
  - `export async function msgSecCheck(content: string, openid: string, scene: MsgSecCheckScene, fetchImpl?: typeof fetch): Promise<MsgSecCheckResult>`
  - `AuthenticatedUser` 增加 `wechatOpenId: string | null`；`getApiUser` 的 `select` 增加 `wechatOpenId: true`。

- [ ] **Step 1: Write failing tests for `msgSecCheck`** — 在 `src/lib/wechat.test.ts` 的 import 中加入 `msgSecCheck`，并追加：

```ts
function mockSecFetch(secResponses: unknown[]) {
  let tokenCalls = 0;
  let secCalls = 0;
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/cgi-bin/stable_token")) {
      tokenCalls += 1;
      return jsonResponse({ access_token: `token-${tokenCalls}`, expires_in: 7200 });
    }
    const body = secResponses[Math.min(secCalls, secResponses.length - 1)];
    secCalls += 1;
    return jsonResponse(body);
  });
  return { fn, tokenCalls: () => tokenCalls, secCalls: () => secCalls };
}

describe("msgSecCheck", () => {
  it("passes safe content and sends the v2 payload with openid", async () => {
    const { fn } = mockSecFetch([{ errcode: 0, result: { suggest: "pass" } }]);
    await expect(msgSecCheck("你好", "o-1", 2, fn as unknown as typeof fetch)).resolves.toEqual({
      ok: true,
    });
    const secCall = fn.mock.calls.find(([url]) => String(url).includes("/wxa/msg_sec_check"));
    expect(secCall).toBeDefined();
    expect(String(secCall?.[0])).toContain("access_token=token-1");
    expect(JSON.parse(String((secCall?.[1] as RequestInit | undefined)?.body))).toEqual({
      content: "你好",
      version: 2,
      scene: 2,
      openid: "o-1",
    });
  });

  it.each([
    ["risky", { errcode: 0, result: { suggest: "risky" } }],
    ["review", { errcode: 0, result: { suggest: "review" } }],
    ["87014", { errcode: 87014, errmsg: "risky content" }],
  ])("rejects %s content", async (_name, response) => {
    const { fn } = mockSecFetch([response]);
    await expect(msgSecCheck("bad", "o-1", 2, fn as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      rejected: true,
    });
  });

  it("retries once when the access token expired (40001)", async () => {
    const { fn, tokenCalls } = mockSecFetch([
      { errcode: 40001, errmsg: "invalid credential" },
      { errcode: 0, result: { suggest: "pass" } },
    ]);
    await expect(msgSecCheck("你好", "o-1", 2, fn as unknown as typeof fetch)).resolves.toEqual({
      ok: true,
    });
    expect(tokenCalls()).toBe(2);
  });

  it("treats service failures and empty openid as not rejected", async () => {
    const missingCreds = vi.fn();
    vi.stubEnv("WECHAT_APP_ID", "");
    await expect(
      msgSecCheck("你好", "o-1", 2, missingCreds as unknown as typeof fetch),
    ).resolves.toEqual({ ok: false, rejected: false });
    expect(missingCreds).not.toHaveBeenCalled();
    vi.stubEnv("WECHAT_APP_ID", APP_ID);

    const { fn } = mockSecFetch([{ errcode: 40003, errmsg: "invalid openid" }]);
    await expect(msgSecCheck("你好", "o-1", 2, fn as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      rejected: false,
    });

    const noResult = mockSecFetch([{ errcode: 0 }]);
    await expect(
      msgSecCheck("你好", "o-1", 2, noResult.fn as unknown as typeof fetch),
    ).resolves.toEqual({ ok: false, rejected: false });

    const failing = vi.fn(async () => {
      throw new Error("network");
    });
    await expect(
      msgSecCheck("你好", "o-1", 2, failing as unknown as typeof fetch),
    ).resolves.toEqual({ ok: false, rejected: false });

    const okToken = mockSecFetch([{ errcode: 0, result: { suggest: "pass" } }]);
    await expect(
      msgSecCheck("你好", "", 2, okToken.fn as unknown as typeof fetch),
    ).resolves.toEqual({ ok: false, rejected: false });
    expect(okToken.secCalls()).toBe(0);
  });
});
```

- [ ] **Step 2: Update client-auth test to fail** — `src/lib/api/client-auth.test.ts`：`USER` 增加 `wechatOpenId: "o-1"`；`expect(findUnique).toHaveBeenCalledWith` 的 `select` 增加 `wechatOpenId: true`。

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run src/lib/wechat.test.ts src/lib/api/client-auth.test.ts`
Expected: FAIL（`msgSecCheck` 未导出；`select` 不含 `wechatOpenId`）。

- [ ] **Step 4: Implement `msgSecCheck` in `src/lib/wechat.ts`**

- 导出 `MsgSecCheckScene`、`MsgSecCheckResult` 类型和 `msgSecCheck(content, openid, scene, fetchImpl = fetch)`。
- 流程：`!getCredentials() || openid === ""` → `{ ok: false, rejected: false }`；`getAccessToken(fetchImpl)` 为 null → 同上；用内部 `requestMsgSecCheck(content, openid, scene, token, fetchImpl)` POST `${WECHAT_API_BASE}/wxa/msg_sec_check?access_token=${encodeURIComponent(token)}`，JSON body `{ content, version: 2, scene, openid }`，`Content-Type: application/json`，非 2xx 或解析失败返回 null。
- 若 `data?.errcode === 40001`：`clearAccessTokenCache()` 重新 `getAccessToken(fetchImpl)` 并重试一次；仍失败按服务失败处理。
- 结果判断：`data` 为空 → `{ ok: false, rejected: false }`；`errcode === 87014` → `{ ok: false, rejected: true }`；`typeof errcode === "number" && errcode !== 0` → `rejected: false`；`data.result` 不是对象 → `rejected: false`；`suggest === "pass"` → `{ ok: true }`；`suggest === "risky" || suggest === "review"` → `{ ok: false, rejected: true }`；其它 → `{ ok: false, rejected: false }`。日志不得输出 secret / token / content。

- [ ] **Step 5: Implement `wechatOpenId` in `src/lib/api/client-auth.ts`**

`AuthenticatedUser` 类型增加 `wechatOpenId: string | null`；`db.user.findUnique` 的 `select` 增加 `wechatOpenId: true`。

- [ ] **Step 6: Run tests to verify they pass**

Run: `npx vitest run src/lib/wechat.test.ts src/lib/api/client-auth.test.ts`
Expected: PASS。

- [ ] **Step 7: Commit**

```bash
git add src/lib/wechat.ts src/lib/wechat.test.ts src/lib/api/client-auth.ts src/lib/api/client-auth.test.ts
git commit -m "feat: add wechat msg_sec_check and wechatOpenId on api user" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 2: 昵称修改接入内容安全检测

**Files:**
- Modify: `src/app/api/v1/me/route.ts`
- Modify: `src/lib/api/auth-routes.test.ts`

**Interfaces:**
- Consumes: `msgSecCheck`（Task 1）、`getApiUser` 返回的 `wechatOpenId`（Task 1）。
- Produces: `PATCH /api/v1/me` 在更新昵称前校验内容：拒绝 400 `{ error: "昵称未通过安全检测，请修改后重试" }`；服务不可用 502 `{ error: "内容安全检测失败，请稍后重试" }`。

- [ ] **Step 1: Add failing tests** — `src/lib/api/auth-routes.test.ts`：

- `@/lib/wechat` 的 mock 增加 `msgSecCheck`：

```ts
const { exchangeCodeForSession, getPhoneNumber, msgSecCheck } = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(),
  getPhoneNumber: vi.fn(),
  msgSecCheck: vi.fn(),
}));
vi.mock("@/lib/wechat", () => ({ exchangeCodeForSession, getPhoneNumber, msgSecCheck }));
```

- `USER` 增加 `wechatOpenId: "o-1"`；`beforeEach` 增加 `msgSecCheck.mockResolvedValue({ ok: true });`。
- 在 `describe("PATCH /api/v1/me")` 的 `"updates the nickname"` 用例中追加断言：

```ts
expect(msgSecCheck).toHaveBeenCalledWith("新昵称", "o-1", 1);
```

- 新增两个用例：

```ts
it("rejects nicknames that fail content security with 400", async () => {
  getApiUser.mockResolvedValue(USER);
  msgSecCheck.mockResolvedValue({ ok: false, rejected: true });
  const res = await patchMeRoute(jsonRequest(`${BASE}/api/v1/me`, { name: "坏昵称" }));
  expect(res.status).toBe(400);
  await expect(res.json()).resolves.toEqual({ error: "昵称未通过安全检测，请修改后重试" });
  expect(dbMock.update).not.toHaveBeenCalled();
});

it("returns 502 when the content security service is unavailable", async () => {
  getApiUser.mockResolvedValue(USER);
  msgSecCheck.mockResolvedValue({ ok: false, rejected: false });
  const res = await patchMeRoute(jsonRequest(`${BASE}/api/v1/me`, { name: "新昵称" }));
  expect(res.status).toBe(502);
  await expect(res.json()).resolves.toEqual({ error: "内容安全检测失败，请稍后重试" });
  expect(dbMock.update).not.toHaveBeenCalled();
});
```

Run: `npx vitest run src/lib/api/auth-routes.test.ts`
Expected: FAIL（`msgSecCheck` 未被调用 / 新用例失败）。

- [ ] **Step 2: Implement in `src/app/api/v1/me/route.ts`**

在 `PATCH` 中 zod 校验通过后、`db.user.update` 之前：

```ts
const check = await msgSecCheck(parsed.data.name, user.wechatOpenId ?? "", 1);
if (!check.ok) {
  return Response.json(
    {
      error: check.rejected
        ? "昵称未通过安全检测，请修改后重试"
        : "内容安全检测失败，请稍后重试",
    },
    { status: check.rejected ? 400 : 502 },
  );
}
```

并 `import { msgSecCheck } from "@/lib/wechat";`。

- [ ] **Step 3: Run tests to verify they pass**

Run: `npx vitest run src/lib/api/auth-routes.test.ts`
Expected: PASS。

- [ ] **Step 4: Commit**

```bash
git add src/app/api/v1/me/route.ts src/lib/api/auth-routes.test.ts
git commit -m "feat: check nicknames with wechat msg_sec_check" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 3: 评论查询与序列化

**Files:**
- Create: `src/lib/api/comments.ts`
- Create: `src/lib/api/comments.test.ts`
- Modify: `src/lib/api/serialize.ts`
- Modify: `src/lib/api/serialize.test.ts`

**Interfaces:**
- Consumes: `db` from `@/lib/db`；`normalizeImageUrl` from `./image-url`。
- Produces:
  - `src/lib/api/comments.ts`：
    - `export type CommentAuthor = { name: string | null; image: string | null }`
    - `export type CommentReplyRecord = { id: string; content: string; createdAt: Date; authorId: string; author: CommentAuthor }`
    - `export type CommentThreadRecord = CommentReplyRecord & { replies: CommentReplyRecord[] }`
    - `export type CommentParentRecord = { id: string; postId: string; parentId: string | null; approved: boolean }`
    - `export async function getApprovedComments(postId: string): Promise<CommentThreadRecord[]>`
    - `export async function findCommentParent(parentId: string): Promise<CommentParentRecord | null>`
  - `src/lib/api/serialize.ts`：
    - `export type ApiComment = { id: string; content: string; createdAt: string; author: CommentAuthor; canDelete: boolean; replies: ApiComment[] }`
    - `export type CommentSource = { id: string; content: string; createdAt: Date; authorId: string; author: CommentAuthor }`
    - `export type CommentThreadSource = CommentSource & { replies: CommentSource[] }`
    - `export function serializeComment(comment: CommentSource, options: { baseUrl: string; canDelete: boolean }): ApiComment`
    - `export function serializeCommentThread(comment: CommentThreadSource, options: { baseUrl: string; userId: string | null }): ApiComment`

- [ ] **Step 1: Write failing serialization tests** — 在 `src/lib/api/serialize.test.ts` 的 import 中加入 `serializeComment, serializeCommentThread`，新增：

```ts
describe("serializeComment", () => {
  it("normalizes the author image and copies canDelete", () => {
    const comment = {
      id: "c1",
      content: "你好",
      createdAt,
      authorId: "u1",
      author: { name: "微信用户", image: "/images/avatar-a.svg" },
    };
    expect(serializeComment(comment, { baseUrl: BASE, canDelete: true })).toEqual({
      id: "c1",
      content: "你好",
      createdAt: "2026-12-01T00:00:00.000Z",
      author: { name: "微信用户", image: `${BASE}/images/avatar-a.svg` },
      canDelete: true,
      replies: [],
    });
  });
});

describe("serializeCommentThread", () => {
  const reply = {
    id: "c2",
    content: "回复内容",
    createdAt: new Date("2026-12-02T00:00:00.000Z"),
    authorId: "u2",
    author: { name: null, image: null },
  };
  const thread = {
    id: "c1",
    content: "顶级评论",
    createdAt,
    authorId: "u1",
    author: { name: "微信用户", image: null },
    replies: [reply],
  };

  it("marks canDelete per author for the current user", () => {
    const result = serializeCommentThread(thread, { baseUrl: BASE, userId: "u1" });
    expect(result.canDelete).toBe(true);
    expect(result.replies).toHaveLength(1);
    expect(result.replies[0]).toEqual({
      id: "c2",
      content: "回复内容",
      createdAt: "2026-12-02T00:00:00.000Z",
      author: { name: null, image: null },
      canDelete: false,
      replies: [],
    });
  });

  it("marks all comments as non-deletable for guests", () => {
    const result = serializeCommentThread(thread, { baseUrl: BASE, userId: null });
    expect(result.canDelete).toBe(false);
    expect(result.replies[0].canDelete).toBe(false);
  });
});
```

Run: `npx vitest run src/lib/api/serialize.test.ts`
Expected: FAIL（未导出）。

- [ ] **Step 2: Implement serialization in `src/lib/api/serialize.ts`**

- 新增 `ApiComment`、`CommentSource`、`CommentThreadSource` 类型（`CommentAuthor` 可直接用内联类型或从 comments.ts 导入；避免循环依赖，serialize.ts 不导入 comments.ts，字段结构相同即可）。
- `serializeComment(comment, { baseUrl, canDelete })`：

```ts
return {
  id: comment.id,
  content: comment.content,
  createdAt: comment.createdAt.toISOString(),
  author: {
    name: comment.author.name,
    image: normalizeImageUrl(comment.author.image, baseUrl),
  },
  canDelete,
  replies: [],
};
```

- `serializeCommentThread(comment, { baseUrl, userId })`：先用 `serializeComment(comment, { baseUrl, canDelete: userId !== null && comment.authorId === userId })` 得到顶层，再把 `replies` 映射为 `comment.replies.map((reply) => serializeComment(reply, { baseUrl, canDelete: userId !== null && reply.authorId === userId }))`。

Run: `npx vitest run src/lib/api/serialize.test.ts`
Expected: PASS。

- [ ] **Step 3: Write failing comments data tests** — 创建 `src/lib/api/comments.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany, findUnique } = vi.hoisted(() => ({
  findMany: vi.fn(),
  findUnique: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: { comment: { findMany, findUnique } } }));

import { findCommentParent, getApprovedComments } from "./comments";

const createdAt = new Date("2026-12-01T00:00:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getApprovedComments", () => {
  it("queries approved top-level comments with approved replies oldest first", async () => {
    const rows = [
      {
        id: "c1",
        content: "顶级",
        createdAt,
        authorId: "u1",
        author: { name: "微信用户", image: null },
        replies: [
          {
            id: "c2",
            content: "回复",
            createdAt,
            authorId: "u2",
            author: { name: null, image: null },
          },
        ],
      },
    ];
    findMany.mockResolvedValue(rows);

    await expect(getApprovedComments("p1")).resolves.toEqual(rows);
    const args = findMany.mock.calls[0][0];
    expect(args.where).toEqual({ postId: "p1", approved: true, parentId: null });
    expect(args.orderBy).toEqual({ createdAt: "asc" });
    expect(args.select.replies.where).toEqual({ approved: true });
    expect(args.select.replies.orderBy).toEqual({ createdAt: "asc" });
  });
});

describe("findCommentParent", () => {
  it("loads the parent comment fields used for reply validation", async () => {
    findUnique.mockResolvedValueOnce({ id: "c1", postId: "p1", parentId: null, approved: true });
    await expect(findCommentParent("c1")).resolves.toEqual({
      id: "c1",
      postId: "p1",
      parentId: null,
      approved: true,
    });
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: "c1" },
      select: { id: true, postId: true, parentId: true, approved: true },
    });

    findUnique.mockResolvedValueOnce(null);
    await expect(findCommentParent("missing")).resolves.toBeNull();
  });
});
```

Run: `npx vitest run src/lib/api/comments.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 4: Implement `src/lib/api/comments.ts`**

- `getApprovedComments` 使用 `db.comment.findMany`：

```ts
db.comment.findMany({
  where: { postId, approved: true, parentId: null },
  orderBy: { createdAt: "asc" },
  select: {
    id: true,
    content: true,
    createdAt: true,
    authorId: true,
    author: { select: { name: true, image: true } },
    replies: {
      where: { approved: true },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        content: true,
        createdAt: true,
        authorId: true,
        author: { select: { name: true, image: true } },
      },
    },
  },
})
```

- `findCommentParent(parentId)` 使用 `db.comment.findUnique({ where: { id: parentId }, select: { id: true, postId: true, parentId: true, approved: true } })`。
- 导出 4 个类型。

Run: `npx vitest run src/lib/api/comments.test.ts src/lib/api/serialize.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/lib/api/comments.ts src/lib/api/comments.test.ts src/lib/api/serialize.ts src/lib/api/serialize.test.ts
git commit -m "feat: add comment queries and serializers" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 4: 评论列表与发表接口

**Files:**
- Create: `src/app/api/v1/posts/[slug]/comments/route.ts`
- Test: `src/lib/api/comment-routes.test.ts`

**Interfaces:**
- Consumes: `getApiUser`、`unauthorizedResponse`（`@/lib/api/client-auth`）；`parsePostSlug`（`@/lib/api/params`）；`findPublishedPostIdBySlug`（`@/lib/api/interactions`）；`getApprovedComments`、`findCommentParent`（`@/lib/api/comments`）；`serializeComment`、`serializeCommentThread`（`@/lib/api/serialize`）；`msgSecCheck`（`@/lib/wechat`）；`db.comment.create`（`@/lib/db`）。
- Produces:
  - `GET /api/v1/posts/[slug]/comments` → 200 `{ data: ApiComment[] }`；400 / 404 / 500 `{ error: "加载失败，请稍后重试" }`
  - `POST /api/v1/posts/[slug]/comments` body `{ content, parentId? }` → 200 `{ data: ApiComment }`；401 / 400 / 404 / 502 / 500 `{ error: "评论失败，请稍后重试" }`

- [ ] **Step 1: Write failing route tests** — 创建 `src/lib/api/comment-routes.test.ts`：

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({
  getApiUser,
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));

const { findPublishedPostIdBySlug } = vi.hoisted(() => ({ findPublishedPostIdBySlug: vi.fn() }));
vi.mock("@/lib/api/interactions", () => ({ findPublishedPostIdBySlug }));

const { getApprovedComments, findCommentParent } = vi.hoisted(() => ({
  getApprovedComments: vi.fn(),
  findCommentParent: vi.fn(),
}));
vi.mock("@/lib/api/comments", () => ({ getApprovedComments, findCommentParent }));

const { msgSecCheck } = vi.hoisted(() => ({ msgSecCheck: vi.fn() }));
vi.mock("@/lib/wechat", () => ({ msgSecCheck }));

const { createComment } = vi.hoisted(() => ({ createComment: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { comment: { create: createComment } } }));

import {
  GET as getCommentsRoute,
  POST as postCommentRoute,
} from "@/app/api/v1/posts/[slug]/comments/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER", wechatOpenId: "o-1" };
const createdAt = new Date("2026-12-02T00:00:00.000Z");

function params(slug: string) {
  return { params: Promise.resolve({ slug }) };
}

function jsonRequest(body: unknown) {
  return new Request(`${BASE}/api/v1/posts/hello/comments`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", BASE);
  getApiUser.mockResolvedValue(null);
  findPublishedPostIdBySlug.mockResolvedValue("p1");
  getApprovedComments.mockResolvedValue([]);
  msgSecCheck.mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/v1/posts/[slug]/comments", () => {
  const threads = [
    {
      id: "c1",
      content: "顶级",
      createdAt,
      authorId: "u1",
      author: { name: "微信用户", image: "/images/a.svg" },
      replies: [
        {
          id: "c2",
          content: "回复",
          createdAt,
          authorId: "u2",
          author: { name: null, image: null },
        },
      ],
    },
  ];

  it("rejects an invalid slug with 400", async () => {
    const res = await getCommentsRoute(
      new Request(`${BASE}/api/v1/posts/x/comments`),
      params("a".repeat(201)),
    );
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的文章标识" });
  });

  it("returns 404 for missing or unpublished posts", async () => {
    findPublishedPostIdBySlug.mockResolvedValue(null);
    const res = await getCommentsRoute(new Request(`${BASE}/api/v1/posts/hello/comments`), params("hello"));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "文章不存在" });
  });

  it("returns threads with canDelete false for guests and invalid tokens", async () => {
    getApprovedComments.mockResolvedValue(threads);
    const res = await getCommentsRoute(
      new Request(`${BASE}/api/v1/posts/hello/comments`, {
        headers: { authorization: "Bearer invalid" },
      }),
      params("hello"),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data[0]).toMatchObject({
      id: "c1",
      canDelete: false,
      author: { name: "微信用户", image: `${BASE}/images/a.svg` },
      replies: [{ id: "c2", canDelete: false, replies: [] }],
    });
  });

  it("marks canDelete true for the author when authenticated", async () => {
    getApiUser.mockResolvedValue(USER);
    getApprovedComments.mockResolvedValue(threads);
    const res = await getCommentsRoute(new Request(`${BASE}/api/v1/posts/hello/comments`), params("hello"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data[0].canDelete).toBe(true);
    expect(body.data[0].replies[0].canDelete).toBe(false);
  });

  it("returns 500 when the query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getApprovedComments.mockRejectedValue(new Error("db down"));
    const res = await getCommentsRoute(new Request(`${BASE}/api/v1/posts/hello/comments`), params("hello"));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "加载失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});

describe("POST /api/v1/posts/[slug]/comments", () => {
  const created = {
    id: "c1",
    content: "你好",
    createdAt,
    authorId: "u1",
    author: { name: "微信用户", image: "/images/a.svg" },
  };

  it("returns 401 without a valid token", async () => {
    const res = await postCommentRoute(jsonRequest({ content: "你好" }), params("hello"));
    expect(res.status).toBe(401);
    expect(findPublishedPostIdBySlug).not.toHaveBeenCalled();
  });

  it("rejects an invalid slug with 400", async () => {
    getApiUser.mockResolvedValue(USER);
    const res = await postCommentRoute(jsonRequest({ content: "你好" }), params("a".repeat(201)));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的文章标识" });
  });

  it("rejects an invalid json body with 400", async () => {
    getApiUser.mockResolvedValue(USER);
    const res = await postCommentRoute(
      new Request(`${BASE}/api/v1/posts/hello/comments`, { method: "POST", body: "not-json" }),
      params("hello"),
    );
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的请求体" });
  });

  it("validates content length", async () => {
    getApiUser.mockResolvedValue(USER);
    const blank = await postCommentRoute(jsonRequest({ content: "   " }), params("hello"));
    expect(blank.status).toBe(400);
    await expect(blank.json()).resolves.toEqual({ error: "评论内容不能为空" });

    const missing = await postCommentRoute(jsonRequest({}), params("hello"));
    expect(missing.status).toBe(400);
    await expect(missing.json()).resolves.toEqual({ error: "评论内容不能为空" });

    const long = await postCommentRoute(jsonRequest({ content: "a".repeat(5001) }), params("hello"));
    expect(long.status).toBe(400);
    await expect(long.json()).resolves.toEqual({ error: "评论不能超过 5000 字符" });
  });

  it("returns 404 for missing or unpublished posts", async () => {
    getApiUser.mockResolvedValue(USER);
    findPublishedPostIdBySlug.mockResolvedValue(null);
    const res = await postCommentRoute(jsonRequest({ content: "你好" }), params("hello"));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "文章不存在" });
  });

  it("rejects replies to missing, hidden or cross-post parents", async () => {
    getApiUser.mockResolvedValue(USER);

    findCommentParent.mockResolvedValueOnce(null);
    const missing = await postCommentRoute(
      jsonRequest({ content: "回复", parentId: "missing" }),
      params("hello"),
    );
    expect(missing.status).toBe(400);
    await expect(missing.json()).resolves.toEqual({ error: "父评论不存在" });

    findCommentParent.mockResolvedValueOnce({ id: "c9", postId: "p-other", parentId: null, approved: true });
    const otherPost = await postCommentRoute(
      jsonRequest({ content: "回复", parentId: "c9" }),
      params("hello"),
    );
    expect(otherPost.status).toBe(400);

    findCommentParent.mockResolvedValueOnce({ id: "c9", postId: "p1", parentId: null, approved: false });
    const hidden = await postCommentRoute(
      jsonRequest({ content: "回复", parentId: "c9" }),
      params("hello"),
    );
    expect(hidden.status).toBe(400);
    expect(createComment).not.toHaveBeenCalled();
  });

  it("rejects replies to replies with 400", async () => {
    getApiUser.mockResolvedValue(USER);
    findCommentParent.mockResolvedValue({ id: "c2", postId: "p1", parentId: "c1", approved: true });
    const res = await postCommentRoute(
      jsonRequest({ content: "回复", parentId: "c2" }),
      params("hello"),
    );
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "只能回复一级评论" });
    expect(createComment).not.toHaveBeenCalled();
  });

  it("rejects risky content with 400 before creating", async () => {
    getApiUser.mockResolvedValue(USER);
    msgSecCheck.mockResolvedValue({ ok: false, rejected: true });
    const res = await postCommentRoute(jsonRequest({ content: "坏内容" }), params("hello"));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "评论内容未通过安全检测，请修改后重试" });
    expect(msgSecCheck).toHaveBeenCalledWith("坏内容", "o-1", 2);
    expect(createComment).not.toHaveBeenCalled();
  });

  it("returns 502 when the security service is unavailable or openid is missing", async () => {
    getApiUser.mockResolvedValue(USER);
    msgSecCheck.mockResolvedValue({ ok: false, rejected: false });
    const unavailable = await postCommentRoute(jsonRequest({ content: "你好" }), params("hello"));
    expect(unavailable.status).toBe(502);
    await expect(unavailable.json()).resolves.toEqual({ error: "内容安全检测失败，请稍后重试" });

    vi.clearAllMocks();
    getApiUser.mockResolvedValue({ ...USER, wechatOpenId: null });
    findPublishedPostIdBySlug.mockResolvedValue("p1");
    const noOpenid = await postCommentRoute(jsonRequest({ content: "你好" }), params("hello"));
    expect(noOpenid.status).toBe(502);
    expect(msgSecCheck).not.toHaveBeenCalled();
    expect(createComment).not.toHaveBeenCalled();
  });

  it("creates a top-level comment and trims its content", async () => {
    getApiUser.mockResolvedValue(USER);
    createComment.mockResolvedValue(created);
    const res = await postCommentRoute(jsonRequest({ content: "  你好  " }), params("hello"));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: {
        id: "c1",
        content: "你好",
        createdAt: "2026-12-02T00:00:00.000Z",
        author: { name: "微信用户", image: `${BASE}/images/a.svg` },
        canDelete: true,
        replies: [],
      },
    });
    expect(createComment).toHaveBeenCalledWith({
      data: { content: "你好", authorId: "u1", postId: "p1", parentId: undefined },
      include: { author: { select: { name: true, image: true } } },
    });
  });

  it("creates a reply to a top-level comment", async () => {
    getApiUser.mockResolvedValue(USER);
    findCommentParent.mockResolvedValue({ id: "c1", postId: "p1", parentId: null, approved: true });
    createComment.mockResolvedValue({ ...created, content: "回复" });
    const res = await postCommentRoute(
      jsonRequest({ content: "回复", parentId: "c1" }),
      params("hello"),
    );
    expect(res.status).toBe(200);
    expect(createComment).toHaveBeenCalledWith({
      data: { content: "回复", authorId: "u1", postId: "p1", parentId: "c1" },
      include: { author: { select: { name: true, image: true } } },
    });
  });

  it("returns 500 when creating the comment fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getApiUser.mockResolvedValue(USER);
    createComment.mockRejectedValue(new Error("db down"));
    const res = await postCommentRoute(jsonRequest({ content: "你好" }), params("hello"));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "评论失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/api/comment-routes.test.ts`
Expected: FAIL（路由模块不存在）。

- [ ] **Step 3: Implement `src/app/api/v1/posts/[slug]/comments/route.ts`**

- `GET(request, { params })`：`const { slug } = await params;` → `parsePostSlug`（400）；`try` 内：`findPublishedPostIdBySlug`（null → 404 `"文章不存在"`）→ `getApiUser(request)`（可选）→ `getApprovedComments(postId)` → 用 `serializeCommentThread(comment, { baseUrl, userId: user?.id ?? null })` 映射 → 200 `{ data }`；catch 打日志返回 500 `"加载失败，请稍后重试"`。
- `POST(request, { params })`：
  1. `getApiUser` → 无则 `unauthorizedResponse()`。
  2. slug 校验（400）。
  3. 解析 JSON（失败 400 `"无效的请求体"`）；zod：

```ts
const bodySchema = z.object({
  content: z
    .string({ error: "评论内容不能为空" })
    .trim()
    .min(1, "评论内容不能为空")
    .max(5000, "评论不能超过 5000 字符"),
  parentId: z.string().trim().min(1, "无效的父评论").optional(),
});
```

  `safeParse` 失败返回 400 `{ error: parsed.error.issues[0]?.message ?? "数据验证失败" }`。
  4. `try` 内：`findPublishedPostIdBySlug`（null → 404 `"文章不存在"`）；若 `parentId`：`findCommentParent(parentId)`，为 null 或 `postId !== postId` 或 `!approved` → 400 `"父评论不存在"`；若 `parent.parentId !== null` → 400 `"只能回复一级评论"`。
  5. 内容安全：`if (!user.wechatOpenId) return 502 "内容安全检测失败，请稍后重试"`；`msgSecCheck(content, user.wechatOpenId, 2)`；`!ok` 时 `rejected ? 400 "评论内容未通过安全检测，请修改后重试" : 502 "内容安全检测失败，请稍后重试"`。
  6. `db.comment.create({ data: { content, authorId: user.id, postId, parentId }, include: { author: { select: { name: true, image: true } } } })` → `serializeComment(created, { baseUrl, canDelete: true })` → 200 `{ data }`；catch 打日志 500 `"评论失败，请稍后重试"`。

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib/api/comment-routes.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add 'src/app/api/v1/posts/[slug]/comments/route.ts' src/lib/api/comment-routes.test.ts
git commit -m "feat: add comment list and create endpoints" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 5: 删除评论接口与主仓库文档

**Files:**
- Create: `src/app/api/v1/comments/[id]/route.ts`
- Test: `src/lib/api/comment-delete-route.test.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: `getApiUser`、`unauthorizedResponse`；`db.comment.findUnique`、`db.comment.deleteMany`、`db.comment.delete`、`db.$transaction`。
- Produces: `DELETE /api/v1/comments/[id]` → 200 `{ data: { deleted: true } }`；401 / 400 `"无效的评论标识"` / 403 `"无权删除该评论"` / 404 `"评论不存在"` / 500 `"删除失败，请稍后重试"`。

- [ ] **Step 1: Write failing tests** — 创建 `src/lib/api/comment-delete-route.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({
  getApiUser,
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));

const { findUnique, deleteMany, deleteComment, transaction } = vi.hoisted(() => ({
  findUnique: vi.fn(),
  deleteMany: vi.fn(),
  deleteComment: vi.fn(),
  transaction: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    comment: { findUnique, deleteMany, delete: deleteComment },
    $transaction: transaction,
  },
}));

import { DELETE as deleteCommentRoute } from "@/app/api/v1/comments/[id]/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER", wechatOpenId: "o-1" };

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

function deleteRequest() {
  return new Request(`${BASE}/api/v1/comments/c1`, { method: "DELETE" });
}

beforeEach(() => {
  vi.clearAllMocks();
  getApiUser.mockResolvedValue(USER);
  transaction.mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops));
  deleteMany.mockResolvedValue({ count: 1 });
  deleteComment.mockResolvedValue({});
});

describe("DELETE /api/v1/comments/[id]", () => {
  it("returns 401 without a valid token", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await deleteCommentRoute(deleteRequest(), params("c1"));
    expect(res.status).toBe(401);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("rejects a blank id with 400", async () => {
    const res = await deleteCommentRoute(deleteRequest(), params("   "));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的评论标识" });
  });

  it("returns 404 when the comment is missing", async () => {
    findUnique.mockResolvedValue(null);
    const res = await deleteCommentRoute(deleteRequest(), params("c1"));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "评论不存在" });
  });

  it("returns 403 when deleting someone else's comment", async () => {
    findUnique.mockResolvedValue({ id: "c1", authorId: "u2" });
    const res = await deleteCommentRoute(deleteRequest(), params("c1"));
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({ error: "无权删除该评论" });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("deletes the comment with its direct replies in a transaction", async () => {
    findUnique.mockResolvedValue({ id: "c1", authorId: "u1" });
    const res = await deleteCommentRoute(deleteRequest(), params("c1"));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: { deleted: true } });
    expect(deleteMany).toHaveBeenCalledWith({ where: { parentId: "c1" } });
    expect(deleteComment).toHaveBeenCalledWith({ where: { id: "c1" } });
    expect(transaction).toHaveBeenCalled();
  });

  it("returns 500 when the delete fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    findUnique.mockRejectedValue(new Error("db down"));
    const res = await deleteCommentRoute(deleteRequest(), params("c1"));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "删除失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
```

Run: `npx vitest run src/lib/api/comment-delete-route.test.ts`
Expected: FAIL（路由模块不存在）。

- [ ] **Step 2: Implement `src/app/api/v1/comments/[id]/route.ts`**

`DELETE(request, { params })`：
1. `getApiUser(request)` → 无则 `unauthorizedResponse()`。
2. `const { id } = await params; const commentId = id.trim(); if (!commentId) return 400 "无效的评论标识"`。
3. `try`：`db.comment.findUnique({ where: { id: commentId }, select: { id: true, authorId: true } })`；null → 404 `"评论不存在"`；`authorId !== user.id` → 403 `"无权删除该评论"`；`await db.$transaction([db.comment.deleteMany({ where: { parentId: commentId } }), db.comment.delete({ where: { id: commentId } })])`；返回 200 `{ data: { deleted: true } }`；catch 打日志 500 `"删除失败，请稍后重试"`。

Run: `npx vitest run src/lib/api/comment-delete-route.test.ts`
Expected: PASS。

- [ ] **Step 3: Update `README.md`（主仓库）**

在「微信小程序（只读）」接口表的 `GET /api/v1/me/bookmarks` 行后追加：

```markdown
| `GET /api/v1/posts/[slug]/comments` | 已审核评论列表（顶级评论 + 直接回复；Bearer 可选，用于返回 `canDelete`） |
| `POST /api/v1/posts/[slug]/comments` | 发表评论 / 回复一级评论（需 Bearer；body `{ content, parentId? }`；发布前经微信 `msgSecCheck` 检测） |
| `DELETE /api/v1/comments/[id]` | 删除自己的评论（需 Bearer；顶级评论连同直接回复一并删除） |
```

并在「登录与我的资料（微信登录）」表格下方补充一句：`PATCH /api/v1/me` 修改昵称前经微信 `msgSecCheck` 检测（scene 1），未通过返回 400，检测服务不可用返回 502。

- [ ] **Step 4: Run the full backend suite and typecheck**

Run: `npm test && npx tsc --noEmit`
Expected: 全部 PASS，无类型错误。

- [ ] **Step 5: Commit**

```bash
git add 'src/app/api/v1/comments/[id]/route.ts' src/lib/api/comment-delete-route.test.ts README.md
git commit -m "feat: add delete comment endpoint" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 6: 小程序评论接口层

以下任务的工作目录为 `../inkstack-miniprogram`。

**Files:**
- Modify: `src/types/api.ts`
- Modify: `src/services/api.ts`
- Modify: `src/services/api.test.ts`

**Interfaces:**
- Consumes: `request`、`requestJson`（`./request`）。
- Produces:
  - `export type ApiComment = { id: string; content: string; createdAt: string; author: { name: string | null; image: string | null }; canDelete: boolean; replies: ApiComment[] }`
  - `export async function fetchComments(slug: string, baseUrl?: string): Promise<ApiComment[]>`
  - `export async function createComment(slug: string, input: { content: string; parentId?: string }, baseUrl?: string): Promise<ApiComment>`
  - `export async function deleteComment(id: string, baseUrl?: string): Promise<void>`

- [ ] **Step 1: Add failing tests** — `src/services/api.test.ts`：import 加入 `createComment, deleteComment, fetchComments`，新增：

```ts
it("fetches comments with an encoded slug and validates the payload", async () => {
  const comment = {
    id: "c1",
    content: "你好",
    createdAt: "2026-12-02T00:00:00.000Z",
    author: { name: "微信用户", image: null },
    canDelete: true,
    replies: [],
  };
  request.mockResolvedValue({ data: [comment] });
  await expect(fetchComments("hello world", "https://x")).resolves.toEqual([comment]);
  expect(request).toHaveBeenCalledWith("/api/v1/posts/hello%20world/comments", {}, "https://x");

  request.mockResolvedValueOnce({ data: [{ id: "c1" }] });
  const error = await fetchComments("hello", "https://x").catch((e) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error.message).toBe("数据格式异常，请稍后重试");

  request.mockResolvedValueOnce({ data: "nope" });
  await expect(fetchComments("hello", "https://x")).rejects.toBeInstanceOf(ApiError);
});

it("creates comments and replies with encoded slugs", async () => {
  const comment = {
    id: "c1",
    content: "你好",
    createdAt: "2026-12-02T00:00:00.000Z",
    author: { name: "微信用户", image: null },
    canDelete: true,
    replies: [],
  };
  requestJson.mockResolvedValueOnce({ data: comment });
  await expect(
    createComment("hello world", { content: "你好" }, "https://x"),
  ).resolves.toEqual(comment);
  expect(requestJson).toHaveBeenCalledWith(
    "POST",
    "/api/v1/posts/hello%20world/comments",
    { content: "你好", parentId: undefined },
    "https://x",
  );

  requestJson.mockResolvedValueOnce({ data: { ...comment, replies: [{ id: "c2" }] } });
  await expect(
    createComment("hello", { content: "回复", parentId: "c1" }, "https://x"),
  ).rejects.toBeInstanceOf(ApiError);
});

it("deletes a comment and rejects malformed payloads", async () => {
  requestJson.mockResolvedValueOnce({ data: { deleted: true } });
  await expect(deleteComment("c 1", "https://x")).resolves.toBeUndefined();
  expect(requestJson).toHaveBeenCalledWith(
    "DELETE",
    "/api/v1/comments/c%201",
    undefined,
    "https://x",
  );

  requestJson.mockResolvedValueOnce({ data: { deleted: false } });
  const error = await deleteComment("c1", "https://x").catch((e) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error.message).toBe("数据格式异常，请稍后重试");
});
```

Run: `npx vitest run src/services/api.test.ts`
Expected: FAIL（函数未导出）。

- [ ] **Step 2: Implement types and service**

- `src/types/api.ts`：新增 `ApiComment` 类型（如上）。
- `src/services/api.ts`：
  - 内部校验函数 `ensureComment(data: unknown): ApiComment`：校验 `id/content/createdAt` 为 string、`canDelete` 为 boolean、`author` 为对象且 `name` 为 string|null、`image` 为 string|null、`replies` 为数组（对数组每项递归 `ensureComment` 或至少校验为对象且结构合法；任一不满足 `throw malformedPayload()`）。
  - `fetchComments`：`request<{ data: ApiComment[] }>(\`/api/v1/posts/${encodeURIComponent(slug)}/comments\`, {}, baseUrl)`；校验 `Array.isArray(body?.data)` 且每项过 `ensureComment`；返回数组。
  - `createComment`：`requestJson<{ data: ApiComment }>("POST", \`/api/v1/posts/${encodeURIComponent(slug)}/comments\`, { content: input.content, parentId: input.parentId }, baseUrl)`；`return ensureComment(body?.data)`。
  - `deleteComment`：`requestJson<{ data: { deleted: boolean } }>("DELETE", \`/api/v1/comments/${encodeURIComponent(id)}\`, undefined, baseUrl)`；`if (!body?.data || body.data.deleted !== true) throw malformedPayload();` 返回 `undefined`。

- [ ] **Step 3: Run tests to verify they pass**

Run: `npx vitest run src/services/api.test.ts`
Expected: PASS。

- [ ] **Step 4: Commit**（在小程序仓库）

```bash
git add src/types/api.ts src/services/api.ts src/services/api.test.ts
git commit -m "feat: add comment api service" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 7: 小程序评论区组件与详情页接入

**Files:**
- Create: `src/components/CommentSection/index.tsx`
- Create: `src/components/CommentSection/index.scss`
- Modify: `src/pages/post/index.tsx`
- Modify: `README.md`

**Interfaces:**
- Consumes: `fetchComments`、`createComment`、`deleteComment`（Task 6）；`getStoredToken`、`clearStoredToken`（`@/utils/auth-storage`）；`ApiError`（`@/services/request`）；`formatDate`（`@/utils/format`）；`resolveImageUrl`（`@/utils/image-url`）。
- Produces: `export default function CommentSection({ slug }: { slug: string })`。

- [ ] **Step 1: Implement `src/components/CommentSection/index.tsx`**

结构与行为：

- 状态：`comments: ApiComment[]`、`loading`、`error: string | null`、`input: string`、`replyTo: { id: string; authorName: string } | null`、`submitting`、`deletingId: string | null`、`loggedIn`（初始 `getStoredToken() !== null`）。
- `load = useCallback(async () => { ... }, [slug])`：`setLoading(true); setError(null); try { setComments(await fetchComments(slug)); } catch (e) { setError(e instanceof ApiError ? e.message : "加载失败，请稍后重试"); } finally { setLoading(false); }`；`useEffect(() => { void load(); }, [load])`。与详情页的首次加载并行进行即可（详情页 404 时组件不渲染）。
- `requireLogin(action: "回复" | "评论")`：`Taro.showModal({ title: "需要登录", content: \`登录后才能${action}\`, confirmText: "去登录", success: (res) => { if (res.confirm) Taro.switchTab({ url: "/pages/mine/index" }); } })`。
- `handleAuthError(e, fallback)`：`ApiError.status === 401` → `clearStoredToken(); setLoggedIn(false); Taro.showToast({ title: "登录已失效，请重新登录", icon: "none" })`；否则 toast `e instanceof ApiError ? e.message : fallback`。
- `handleSubmit`：
  - `if (submitting) return;` `if (!getStoredToken()) { setLoggedIn(false); requireLogin("评论"); return; }`
  - `const content = input.trim(); if (!content) { Taro.showToast({ title: "评论内容不能为空", icon: "none" }); return; }`
  - `setSubmitting(true)`；`try { const created = await createComment(slug, { content, parentId: replyTo?.id }); if (replyTo) { setComments((prev) => prev.map((c) => c.id === replyTo.id ? { ...c, replies: [...c.replies, created] } : c)); } else { setComments((prev) => [...prev, created]); } setInput(""); setReplyTo(null); Taro.showToast({ title: "评论成功", icon: "none" }); } catch (e) { handleAuthError(e, "评论失败，请稍后重试"); } finally { setSubmitting(false); }`
- `handleDelete(comment: ApiComment)`：
  - `if (deletingId) return;`
  - `const res = await Taro.showModal({ title: "删除评论", content: comment.replies.length > 0 ? "删除后该评论下的回复也会一并删除，确定继续吗？" : "确定删除这条评论吗？", confirmColor: "#ef4444" }); if (!res.confirm) return;`
  - `setDeletingId(comment.id)`；`try { await deleteComment(comment.id); setComments((prev) => prev.filter((c) => c.id !== comment.id)); if (replyTo?.id === comment.id) setReplyTo(null); Taro.showToast({ title: "评论已删除", icon: "none" }); } catch (e) { handleAuthError(e, "删除失败，请稍后重试"); } finally { setDeletingId(null); }`
  - 回复项删除：传入的 reply 只从 `comments` 父项 `replies` 中过滤——实现时给 `handleDelete` 增加可选 `parentId` 参数，或由调用处区分：顶级评论从 `comments` 移除并同时过滤其 `replies`；回复从对应顶级评论的 `replies` 中按 id 过滤（`setComments((prev) => prev.map((c) => c.id === parentId ? { ...c, replies: c.replies.filter((r) => r.id !== reply.id) } : c))`）。
- `handleReply(comment: ApiComment)`：未登录（`!getStoredToken()` 或 `!loggedIn`）→ `requireLogin("回复")`；已登录 → `setReplyTo({ id: comment.id, authorName: comment.author.name?.trim() || "微信用户" })`。
- 渲染：
  - 容器 `<View className="comment-section">`。
  - 标题 `<Text className="comment-title">评论 ({total})</Text>`，`total = comments.reduce((n, c) => n + 1 + c.replies.length, 0)`。
  - 输入区：
    - 未登录：`<View className="comment-guest"><Text className="comment-guest-text">登录后参与评论</Text><Text className="comment-guest-link" onClick={() => Taro.switchTab({ url: "/pages/mine/index" })}>去登录</Text></View>`。
    - 已登录：`<View className="comment-form">`；当 `replyTo` 时显示 `<View className="comment-reply-bar"><Text className="comment-reply-to">回复 {replyTo.authorName}：</Text><Text className="comment-reply-cancel" onClick={() => setReplyTo(null)}>取消回复</Text></View>`；`<Textarea className="comment-input" value={input} maxlength={5000} placeholder={replyTo ? \`回复 ${replyTo.authorName}：\` : "写下你的评论..."} onInput={(e) => setInput(e.detail.value)} />`；`<Button className="comment-submit" disabled={submitting || input.trim() === ""} onClick={() => void handleSubmit()}>{submitting ? "提交中..." : "发表评论"}</Button>`。
  - 状态：`loading && comments.length === 0` → `加载中...`；`error && comments.length === 0` → 错误文案 + 「重试」(`onClick={() => void load()}`)；`!loading && !error && comments.length === 0` → 「暂无评论，来发表第一条评论吧」。
  - 评论列表：`comments.map((comment) => ...)` 每项 `<View className="comment-item">`：
    - 头部：头像（`resolveImageUrl(comment.author.image)`，无则 `<View className="comment-avatar comment-avatar--placeholder" />`）、昵称 `comment.author.name?.trim() || "微信用户"`、时间 `formatDate(comment.createdAt)`。
    - 正文 `<Text className="comment-content">{comment.content}</Text>`。
    - 操作行：`回复`（`onClick={() => handleReply(comment)}`）；`comment.canDelete` 时 `删除`（`onClick={() => void handleDelete(comment)}`，`deletingId === comment.id` 时禁用/忽略）。
    - 回复列表：`comment.replies.map((reply) => ...)` 缩进小头像、昵称、时间、正文、`reply.canDelete` 时 `删除`（从父评论 replies 移除）；回复项不显示「回复」按钮。
- 样式 `index.scss`：`comment-section` 上边距与分隔线；头像圆形 56px（回复 44px）；正文 `white-space: pre-wrap`、字号 28px、行高 1.7；昵称 26px `#374151`；时间 22px `#9ca3af`；操作文字 24px `#1f6feb` / 删除 `#ef4444`；回复区左缩进；输入区圆角边框、按钮主题色 `#1f6feb`。具体尺寸 / 间距由实现者按现有页面风格调整。

- [ ] **Step 2: Wire into post detail page**

`src/pages/post/index.tsx`：`import CommentSection from "@/components/CommentSection";`；在 `{!loading && post ? (<> ... </>) : null}` 中，`<View className="post-article">...</View>` 之后、`<View className="post-action-bar">` 之前加入 `<CommentSection slug={slug} />`。

- [ ] **Step 3: Update `README.md`（小程序仓库）**

在「登录与「我的」」小节后追加一条：

```markdown
- 评论：文章详情页可查看评论与回复，登录后可发表评论、回复顶级评论、删除自己的评论（删除顶级评论会连同其回复一并删除）；评论与昵称提交前经微信文本内容安全检测（msgSecCheck）。
```

- [ ] **Step 4: Run tests and build to verify**

Run（小程序仓库）：`npm test && npm run build:weapp && npm run smoke:runtime`
Expected: 测试 PASS、构建成功、`APP_LOADED_OK`。

- [ ] **Step 5: Commit**（在小程序仓库）

```bash
git add src/components/CommentSection src/pages/post/index.tsx README.md
git commit -m "feat: add comment section to post detail page" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## 最终验证（全部任务完成后）

- 主仓库：`npm test && npx tsc --noEmit && npm run build` 全部通过。
- 小程序仓库：`npm test && npm run build:weapp && npm run smoke:runtime` 全部通过。
- 微信开发者工具人工验证（spec 第 8 节）：详情页展示评论与回复；未登录点「回复」/ 输入区去登录跳到「我的」tab；登录后发表评论、回复顶级评论、删除自己的评论（二次确认、带回复时提示级联删除）；敏感内容被拒后 toast 服务端提示；清掉 token 后发表触发 401 提示并回到未登录态；非本人评论不显示删除。
