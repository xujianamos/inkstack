# 小程序订阅消息（评论回复通知）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 评论被回复时向父评论作者发送微信一次性订阅消息；小程序侧提供订阅回复通知入口并在提交评论时请求订阅。

**Architecture:** 主仓库 `fullstack-blog`：`src/lib/wechat.ts` 新增 `sendSubscribeMessage`；新增 `src/lib/notify.ts` 封装 `notifyCommentReply` 条件与模板数据；评论创建路由对回复异步触发。小程序 `inkstack-miniprogram`：`src/utils/subscribe.ts` 封装 `requestReplySubscription`，接入「我的」菜单行与 `CommentSection` 提交。

**Tech Stack:** Next.js 16 Route Handlers、Prisma、vitest；Taro 4 + React + TypeScript、vitest。

**Spec:** `docs/superpowers/specs/2026-12-28-miniprogram-subscribe-design.md`

## Global Constraints

- 两个仓库：主仓库 `fullstack-blog/`（分支 `feat/miniprogram-subscribe`）；小程序仓库 `../inkstack-miniprogram/`（分支 `feat/miniprogram`）。
- 微信接口：`POST https://api.weixin.qq.com/cgi-bin/message/subscribe/send?access_token=<token>`，body `{ touser, template_id, page, data, miniprogram_state }`；`errcode 40001` 清 token 缓存重试一次；其它失败统一 `{ ok: false, error: "发送订阅消息失败" }`；日志不输出 secret / token / openid / 正文。
- 通知是异步 fire-and-forget：不 await 阻塞评论创建，通知失败 / 抛错不影响评论接口响应与状态码。
- 触发条件：有 `parentId`、模板 ID `WECHAT_SUBSCRIBE_TEMPLATE_REPLY` 非空、父评论存在、父评论作者 != 回复者、父评论作者 `wechatOpenId` 非空、文章存在。
- 模板数据固定键：`thing1` 文章标题、`thing2` 回复内容（均按字符截断至 ≤20 字，超出取前 19 字 + `…`）、`time3` 本地时间 `YYYY-MM-DD HH:mm`；`page` = `pages/post/index?slug=<encoded slug>`；`miniprogramState` 参数或 `WECHAT_SUBSCRIBE_MINIPROGRAM_STATE` 或默认 `"formal"`。
- 小程序：每次调用时读取 `process.env.TARO_APP_SUBSCRIBE_TEMPLATE_REPLY`（trim）；为空返回 `"none"` 不调微信；`Taro.requestSubscribeMessage({ tmplIds: [id] })` 结果为 `"accept"` → `"accept"`，其它 → `"reject"`，异常 → `"none"`。
- 每个任务只 `git add` 列出的文件；commit message 以 `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>` 结尾。
- 小程序仓库既有未提交无关文件（`babel.config.js`、`config/index.ts`、`project.config.json`、`src/pages/mine/index.config.ts`、`src/pages/mine/index.scss`、`design/`、`docs/`）不要动。

## Review Focus

- `sendSubscribeMessage` 在 `errcode 40001` 时清缓存重试一次，重试失败或其它 errcode 返回 `ok:false`（Task 1 测试）。
- `notifyCommentReply`：未配置模板、自己回复自己、父评论作者无 openid、文章不存在时均不发送（Task 2 测试）。
- `thing1` / `thing2` 截断 ≤20 字（超长加省略号）、`time3` 格式 `YYYY-MM-DD HH:mm`、page 带编码后的 slug（Task 2 测试）。
- 顶级评论不触发通知；回复触发通知且通知抛错 / 拒绝不影响 200 响应（Task 2 测试）。
- 小程序未配置模板 ID 时不调用 `requestSubscribeMessage` 并返回 `"none"`；accept / reject / 异常映射正确（Task 3 测试）。

---

### Task 1: `sendSubscribeMessage`（主仓库 `wechat.ts`）

**Files:**
- Modify: `src/lib/wechat.ts`
- Modify: `src/lib/wechat.test.ts`

**Interfaces:**
- Consumes: 现有 `getCredentials`、`getAccessToken`、`clearAccessTokenCache`、`readJson`。
- Produces:
  - `export type SubscribeMessageData = Record<string, { value: string }>`
  - `export type SendSubscribeMessageResult = { ok: true } | { ok: false; error: string }`
  - `export async function sendSubscribeMessage(input: { openid: string; templateId: string; page: string; data: SubscribeMessageData; miniprogramState?: string }, fetchImpl?: typeof fetch): Promise<SendSubscribeMessageResult>`

- [ ] **Step 1: Write failing tests** — `src/lib/wechat.test.ts` import 加入 `sendSubscribeMessage`，新增：

```ts
describe("sendSubscribeMessage", () => {
  it("sends the subscribe message payload with a default miniprogram_state", async () => {
    const { fn } = mockSecFetch([{ errcode: 0 }]);
    await expect(
      sendSubscribeMessage(
        {
          openid: "o-1",
          templateId: "tpl-1",
          page: "pages/post/index?slug=hello",
          data: { thing1: { value: "标题" } },
        },
        fn as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ ok: true });
    const call = fn.mock.calls.find(([url]) => String(url).includes("/cgi-bin/message/subscribe/send"));
    expect(call).toBeDefined();
    expect(String(call?.[0])).toContain("access_token=token-1");
    expect(JSON.parse(String((call?.[1] as RequestInit | undefined)?.body))).toEqual({
      touser: "o-1",
      template_id: "tpl-1",
      page: "pages/post/index?slug=hello",
      data: { thing1: { value: "标题" } },
      miniprogram_state: "formal",
    });
  });

  it("uses an explicit or env miniprogram_state", async () => {
    vi.stubEnv("WECHAT_SUBSCRIBE_MINIPROGRAM_STATE", "trial");
    const { fn } = mockSecFetch([{ errcode: 0 }]);
    await sendSubscribeMessage(
      { openid: "o-1", templateId: "tpl-1", page: "p", data: {} },
      fn as unknown as typeof fetch,
    );
    const call = fn.mock.calls.find(([url]) => String(url).includes("/cgi-bin/message/subscribe/send"));
    expect(JSON.parse(String((call?.[1] as RequestInit | undefined)?.body)).miniprogram_state).toBe("trial");
  });

  it("retries once on 40001", async () => {
    const { fn, tokenCalls } = mockSecFetch([
      { errcode: 40001, errmsg: "invalid credential" },
      { errcode: 0 },
    ]);
    await expect(
      sendSubscribeMessage(
        { openid: "o-1", templateId: "tpl-1", page: "p", data: {} },
        fn as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ ok: true });
    expect(tokenCalls()).toBe(2);
  });

  it("fails on quota/other errors, missing inputs, missing credentials and network errors", async () => {
    const quota = mockSecFetch([{ errcode: 43101, errmsg: "user refuse" }]);
    await expect(
      sendSubscribeMessage(
        { openid: "o-1", templateId: "tpl-1", page: "p", data: {} },
        quota.fn as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ ok: false, error: "发送订阅消息失败" });

    const noInput = vi.fn();
    await expect(
      sendSubscribeMessage(
        { openid: "", templateId: "tpl-1", page: "p", data: {} },
        noInput as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ ok: false, error: "发送订阅消息失败" });
    await expect(
      sendSubscribeMessage(
        { openid: "o-1", templateId: "  ", page: "p", data: {} },
        noInput as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ ok: false, error: "发送订阅消息失败" });
    expect(noInput).not.toHaveBeenCalled();

    vi.stubEnv("WECHAT_APP_ID", "");
    await expect(
      sendSubscribeMessage(
        { openid: "o-1", templateId: "tpl-1", page: "p", data: {} },
        noInput as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ ok: false, error: "发送订阅消息失败" });
    vi.stubEnv("WECHAT_APP_ID", APP_ID);

    const failing = vi.fn(async () => {
      throw new Error("network");
    });
    await expect(
      sendSubscribeMessage(
        { openid: "o-1", templateId: "tpl-1", page: "p", data: {} },
        failing as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ ok: false, error: "发送订阅消息失败" });
  });
});
```

Run: `npx vitest run src/lib/wechat.test.ts`
Expected: FAIL。

- [ ] **Step 2: Implement in `src/lib/wechat.ts`**

- 导出 `SubscribeMessageData`、`SendSubscribeMessageResult`。
- `requestSubscribeMessageSend(openid, templateId, page, data, state, token, fetchImpl)`：POST `${WECHAT_API_BASE}/cgi-bin/message/subscribe/send?access_token=${encodeURIComponent(token)}`，JSON body `{ touser: openid, template_id: templateId, page, data, miniprogram_state: state }`，`Content-Type: application/json`；非 2xx 或解析失败返回 null。
- `sendSubscribeMessage(input, fetchImpl = fetch)`：
  - `const openid = input.openid.trim(); const templateId = input.templateId.trim();` 为空 → `{ ok: false, error: "发送订阅消息失败" }`；`!getCredentials()` → 失败。
  - `state = (input.miniprogramState ?? process.env.WECHAT_SUBSCRIBE_MINIPROGRAM_STATE ?? "").trim() || "formal"`。
  - `getAccessToken(fetchImpl)` null → 失败；请求一次；`data?.errcode === 40001` → `clearAccessTokenCache()`，重新取 token 并重试一次；仍无 data → 失败；`errcode === 0` 或缺省（`typeof errcode !== "number"`）→ `{ ok: true }`；其它 → 失败。

Run: `npx vitest run src/lib/wechat.test.ts`
Expected: PASS。

- [ ] **Step 3: Commit**

```bash
git add src/lib/wechat.ts src/lib/wechat.test.ts
git commit -m "feat: add subscribe message sender" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 2: 评论回复通知封装与路由接入

**Files:**
- Create: `src/lib/notify.ts`
- Create: `src/lib/notify.test.ts`
- Modify: `src/app/api/v1/posts/[slug]/comments/route.ts`
- Modify: `src/lib/api/comment-routes.test.ts`
- Modify: `.env.example`
- Modify: `README.md`

**Interfaces:**
- Consumes: `db`（`comment.findUnique`、`post.findUnique`）；`sendSubscribeMessage`（Task 1）。
- Produces: `export function buildReplyTemplateData(title: string, content: string, now: Date): SubscribeMessageData`；`export async function notifyCommentReply(input: { parentId: string; replierId: string; postId: string; slug: string; content: string }): Promise<void>`。

- [ ] **Step 1: Write failing notify tests** — 创建 `src/lib/notify.test.ts`：

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { commentFindUnique, postFindUnique } = vi.hoisted(() => ({
  commentFindUnique: vi.fn(),
  postFindUnique: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: { comment: { findUnique: commentFindUnique }, post: { findUnique: postFindUnique } },
}));

const { sendSubscribeMessage } = vi.hoisted(() => ({ sendSubscribeMessage: vi.fn() }));
vi.mock("@/lib/wechat", () => ({ sendSubscribeMessage }));

import { buildReplyTemplateData, notifyCommentReply } from "./notify";

const input = {
  parentId: "c1",
  replierId: "u1",
  postId: "p1",
  slug: "hello world",
  content: "这是一条回复内容",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("WECHAT_SUBSCRIBE_TEMPLATE_REPLY", "tpl-1");
  sendSubscribeMessage.mockResolvedValue({ ok: true });
  commentFindUnique.mockResolvedValue({ authorId: "u2", author: { wechatOpenId: "o-2" } });
  postFindUnique.mockResolvedValue({ title: "文章标题" });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("buildReplyTemplateData", () => {
  it("truncates long title and content to 20 chars with an ellipsis and formats time", () => {
    const data = buildReplyTemplateData(
      "一二三四五六七八九十一二三四五六七八九十多余",
      "abcdefghijklmnopqrstuvwxyz",
      new Date(2026, 11, 28, 9, 5),
    );
    expect(data.thing1.value).toBe("一二三四五六七八九十一二三四五六七八九…");
    expect(data.thing1.value.length).toBe(20);
    expect(data.thing2.value).toBe("abcdefghijklmnopqrs…");
    expect(data.time3.value).toBe("2026-12-28 09:05");
  });

  it("keeps short values unchanged", () => {
    const data = buildReplyTemplateData("短标题", "短回复", new Date(2026, 0, 2, 3, 4));
    expect(data.thing1.value).toBe("短标题");
    expect(data.thing2.value).toBe("短回复");
    expect(data.time3.value).toBe("2026-01-02 03:04");
  });
});

describe("notifyCommentReply", () => {
  it("skips when the template id is not configured", async () => {
    vi.stubEnv("WECHAT_SUBSCRIBE_TEMPLATE_REPLY", "");
    await notifyCommentReply(input);
    expect(commentFindUnique).not.toHaveBeenCalled();
    expect(sendSubscribeMessage).not.toHaveBeenCalled();
  });

  it("skips when parent is missing, self-reply, or author has no openid", async () => {
    commentFindUnique.mockResolvedValueOnce(null);
    await notifyCommentReply(input);

    commentFindUnique.mockResolvedValueOnce({ authorId: "u1", author: { wechatOpenId: "o-2" } });
    await notifyCommentReply(input);

    commentFindUnique.mockResolvedValueOnce({ authorId: "u2", author: { wechatOpenId: null } });
    await notifyCommentReply(input);
    expect(sendSubscribeMessage).not.toHaveBeenCalled();
  });

  it("skips when the post is missing", async () => {
    postFindUnique.mockResolvedValue(null);
    await notifyCommentReply(input);
    expect(sendSubscribeMessage).not.toHaveBeenCalled();
  });

  it("sends the subscribe message with template data and encoded page", async () => {
    await notifyCommentReply(input);
    expect(commentFindUnique).toHaveBeenCalledWith({
      where: { id: "c1" },
      select: { authorId: true, author: { select: { wechatOpenId: true } } },
    });
    expect(postFindUnique).toHaveBeenCalledWith({
      where: { id: "p1" },
      select: { title: true },
    });
    expect(sendSubscribeMessage).toHaveBeenCalledWith({
      openid: "o-2",
      templateId: "tpl-1",
      page: "pages/post/index?slug=hello%20world",
      data: expect.objectContaining({
        thing1: { value: "文章标题" },
        thing2: { value: "这是一条回复内容" },
        time3: { value: expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/) },
      }),
    });
  });

  it("logs failures without throwing", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    sendSubscribeMessage.mockResolvedValueOnce({ ok: false, error: "发送订阅消息失败" });
    await expect(notifyCommentReply(input)).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalled();

    commentFindUnique.mockRejectedValueOnce(new Error("db down"));
    await expect(notifyCommentReply(input)).resolves.toBeUndefined();
    errorSpy.mockRestore();
  });
});
```

Run: `npx vitest run src/lib/notify.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 2: Implement `src/lib/notify.ts`**

- `truncate(value: string, max = 20)`：`Array.from(value)` 按 code point 长度判断，超长取前 `max - 1` 个字符 + `"…"`。
- `formatDateTime(date: Date)`：本地时区 `YYYY-MM-DD HH:mm`，各段 `padStart(2, "0")`。
- `buildReplyTemplateData(title, content, now)`：返回 `{ thing1: { value: truncate(title) }, thing2: { value: truncate(content) }, time3: { value: formatDateTime(now) } }`。
- `notifyCommentReply(input)`：整体 try/catch（catch 里 `console.error("Failed to notify comment reply:", error)`）；按约束 3 的流程执行：读 env 模板 ID → 查父评论 → 校验 → 查文章标题 → `sendSubscribeMessage({ openid, templateId, page: \`pages/post/index?slug=${encodeURIComponent(input.slug)}\`, data: buildReplyTemplateData(title, input.content, new Date()) })` → 失败打日志。

Run: `npx vitest run src/lib/notify.test.ts`
Expected: PASS。

- [ ] **Step 3: Wire into comment route + tests**

- `src/app/api/v1/posts/[slug]/comments/route.ts`：import `notifyCommentReply`（`@/lib/notify`）；在 POST 创建评论成功之后、`return Response.json({ data: serializeComment(...) })` 之前：

```ts
    if (parentId) {
      void notifyCommentReply({
        parentId,
        replierId: user.id,
        postId,
        slug: parsed.data,
        content,
      }).catch((error) => console.error("Failed to notify comment reply:", error));
    }
```

- `src/lib/api/comment-routes.test.ts`：mock `@/lib/notify` 的 `notifyCommentReply`：

```ts
const { notifyCommentReply } = vi.hoisted(() => ({ notifyCommentReply: vi.fn(async () => {}) }));
vi.mock("@/lib/notify", () => ({ notifyCommentReply }));
```

`beforeEach` 不强制设置（默认 resolve）。在 POST 用例中：
  - 「creates a top-level comment」用例追加 `expect(notifyCommentReply).not.toHaveBeenCalled();`
  - 「creates a reply to a top-level comment」用例追加：

```ts
    expect(notifyCommentReply).toHaveBeenCalledWith({
      parentId: "c1",
      replierId: "u1",
      postId: "p1",
      slug: "hello",
      content: "回复",
    });
```

  - 新增：

```ts
  it("still succeeds when reply notification rejects", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getApiUser.mockResolvedValue(USER);
    findCommentParent.mockResolvedValue({ id: "c1", postId: "p1", parentId: null, approved: true });
    createComment.mockResolvedValue({ ...created, content: "回复" });
    notifyCommentReply.mockRejectedValueOnce(new Error("notify boom"));

    const res = await postCommentRoute(
      jsonRequest({ content: "回复", parentId: "c1" }),
      params("hello"),
    );
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(errorSpy).toHaveBeenCalled());
    errorSpy.mockRestore();
  });
```

Run: `npx vitest run src/lib/api/comment-routes.test.ts`
Expected: PASS。

- [ ] **Step 4: Env template & README（主仓库）**

- `.env.example` 微信小程序段落追加：

```
# 订阅消息：评论被回复通知模板 ID（在微信公众平台「订阅消息」选择一次性模板；未配置时跳过发送）
#WECHAT_SUBSCRIBE_TEMPLATE_REPLY=your-template-id
# 订阅消息点击跳转的小程序版本：developer / trial / formal（默认 formal）
#WECHAT_SUBSCRIBE_MINIPROGRAM_STATE=formal
```

- `README.md` 在「微信小程序」相关说明处补充订阅消息段落：模板字段需包含 `thing1`（评论内容）、`thing2`（回复内容）、`time3`（时间），字段键不同时调整 `src/lib/notify.ts` 的 `buildReplyTemplateData`；模板 ID 同时配置到主仓库 `WECHAT_SUBSCRIBE_TEMPLATE_REPLY` 与小程序 `TARO_APP_SUBSCRIBE_TEMPLATE_REPLY`。

- [ ] **Step 5: Verify**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: 全部通过。

- [ ] **Step 6: Commit**

```bash
git add src/lib/notify.ts src/lib/notify.test.ts 'src/app/api/v1/posts/[slug]/comments/route.ts' src/lib/api/comment-routes.test.ts .env.example README.md
git commit -m "feat: notify parent comment author on reply" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 3: 小程序订阅工具与环境变量

以下任务的工作目录为 `../inkstack-miniprogram`。

**Files:**
- Create: `src/utils/subscribe.ts`
- Create: `src/utils/subscribe.test.ts`
- Modify: `.env.development`
- Modify: `.env.production`

**Interfaces:**
- Produces: `export type ReplySubscriptionResult = "accept" | "reject" | "none"`；`export async function requestReplySubscription(): Promise<ReplySubscriptionResult>`。

- [ ] **Step 1: Write failing test** — 创建 `src/utils/subscribe.test.ts`：

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { requestSubscribeMessage } = vi.hoisted(() => ({ requestSubscribeMessage: vi.fn() }));
vi.mock("@tarojs/taro", () => ({
  default: { requestSubscribeMessage },
}));

import { requestReplySubscription } from "./subscribe";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("TARO_APP_SUBSCRIBE_TEMPLATE_REPLY", "tpl-1");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("requestReplySubscription", () => {
  it("returns none without calling wechat when no template is configured", async () => {
    vi.stubEnv("TARO_APP_SUBSCRIBE_TEMPLATE_REPLY", "  ");
    await expect(requestReplySubscription()).resolves.toBe("none");
    expect(requestSubscribeMessage).not.toHaveBeenCalled();
  });

  it("maps accept and other results", async () => {
    requestSubscribeMessage.mockResolvedValueOnce({ "tpl-1": "accept" });
    await expect(requestReplySubscription()).resolves.toBe("accept");
    expect(requestSubscribeMessage).toHaveBeenCalledWith({ tmplIds: ["tpl-1"] });

    requestSubscribeMessage.mockResolvedValueOnce({ "tpl-1": "reject" });
    await expect(requestReplySubscription()).resolves.toBe("reject");

    requestSubscribeMessage.mockResolvedValueOnce({ "tpl-1": "ban" });
    await expect(requestReplySubscription()).resolves.toBe("reject");
  });

  it("returns none when the wechat call throws", async () => {
    requestSubscribeMessage.mockRejectedValueOnce(new Error("not in wechat"));
    await expect(requestReplySubscription()).resolves.toBe("none");
  });
});
```

Run: `npx vitest run src/utils/subscribe.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 2: Implement `src/utils/subscribe.ts`**

```ts
import Taro from "@tarojs/taro";

export type ReplySubscriptionResult = "accept" | "reject" | "none";

export async function requestReplySubscription(): Promise<ReplySubscriptionResult> {
  const templateId = (process.env.TARO_APP_SUBSCRIBE_TEMPLATE_REPLY ?? "").trim();
  if (!templateId) return "none";
  try {
    const res = await Taro.requestSubscribeMessage({ tmplIds: [templateId] });
    return res[templateId] === "accept" ? "accept" : "reject";
  } catch {
    return "none";
  }
}
```

Run: `npx vitest run src/utils/subscribe.test.ts`
Expected: PASS。

- [ ] **Step 3: Env files**

`.env.development` 追加：

```
# 订阅消息：评论被回复通知模板 ID（与主仓库 WECHAT_SUBSCRIBE_TEMPLATE_REPLY 一致；留空则不做订阅请求）
TARO_APP_SUBSCRIBE_TEMPLATE_REPLY=
```

`.env.production` 追加同样两行（占位留空）。

- [ ] **Step 4: Commit**（在小程序仓库）

```bash
git add src/utils/subscribe.ts src/utils/subscribe.test.ts .env.development .env.production
git commit -m "feat: add reply subscription request helper" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 4: 小程序订阅入口与评论提交触发

**Files:**
- Modify: `src/pages/mine/index.tsx`
- Modify: `src/components/CommentSection/index.tsx`
- Modify: `README.md`

**Interfaces:**
- Consumes: `requestReplySubscription`（Task 3）。
- Produces: 「我的」页「订阅回复通知」菜单行；评论提交时触发订阅请求。

- [ ] **Step 1: Mine page menu row**

`src/pages/mine/index.tsx`：import `requestReplySubscription`（`@/utils/subscribe`）；在 `MinePage` 内新增：

```ts
  const handleSubscribeReply = async () => {
    const result = await requestReplySubscription();
    if (result === "accept") {
      Taro.showToast({ title: "已开启回复通知", icon: "none" });
    } else if (result === "reject") {
      Taro.showToast({ title: "已取消订阅", icon: "none" });
    } else {
      Taro.showToast({ title: "暂未配置回复通知", icon: "none" });
    }
  };
```

已登录菜单卡片在「关于与协议」行之后、「退出登录」行之前加入：

```tsx
<View className="mine-menu-row" onClick={() => void handleSubscribeReply()}>
  <Text className="mine-menu-text">订阅回复通知</Text>
  <Text className="mine-menu-arrow">›</Text>
</View>
```

- [ ] **Step 2: Comment submit trigger**

`src/components/CommentSection/index.tsx`：import `requestReplySubscription`（`@/utils/subscribe`）；在 `handleSubmit` 中，内容校验通过、`setSubmitting(true)` 之前执行：

```ts
    void requestReplySubscription();
```

（位于用户点击调用栈中、任何 `await` 之前，确保微信允许弹出订阅授权；不等待结果，不影响评论提交。）

- [ ] **Step 3: Update `README.md`（小程序仓库）**

追加：

```markdown
- 订阅消息：配置 `TARO_APP_SUBSCRIBE_TEMPLATE_REPLY`（与主仓库 `WECHAT_SUBSCRIBE_TEMPLATE_REPLY` 一致）后，「我的」页提供「订阅回复通知」入口，提交评论 / 回复时也会请求订阅；被回复时父评论作者会收到微信订阅消息通知。模板字段要求见主仓库 README。
```

- [ ] **Step 4: Verify**

Run（小程序仓库）：`npm test && npm run build:weapp && npm run smoke:runtime`
Expected: PASS、构建成功、`APP_LOADED_OK`。

- [ ] **Step 5: Commit**（在小程序仓库）

```bash
git add src/pages/mine/index.tsx src/components/CommentSection/index.tsx README.md
git commit -m "feat: add reply subscription entry and trigger" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## 最终验证（全部任务完成后）

- 主仓库：`npm test && npx tsc --noEmit && npm run build` 全部通过。
- 小程序仓库：`npm test && npm run build:weapp && npm run smoke:runtime` 全部通过。
- 人工验证（需真实模板 ID 与微信后台配置）：配置模板 ID 后点「我的 → 订阅回复通知」弹出微信订阅授权并提示结果；提交评论 / 回复时弹出订阅请求且评论正常提交；另一用户回复后父评论作者收到订阅消息并可点开对应文章。
