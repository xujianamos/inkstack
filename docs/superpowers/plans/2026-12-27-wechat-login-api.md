# 微信小程序登录与资料接口实现计划（主仓库）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在主仓库（fullstack-blog）实现微信登录与「我的资料」后端：User 表扩展与迁移、Bearer JWT 鉴权、微信服务端封装（jscode2session / stable_token / getPhoneNumber）、`/api/v1/auth/wechat/login` 与 `/api/v1/me*` 接口，并适配 `email` 可空对既有代码的影响。

**Architecture:** 纯逻辑与可注入 fetch 的微信封装放 `src/lib/wechat.ts`、`src/lib/api/tokens.ts`、`src/lib/api/client-auth.ts`，用 vitest 覆盖；Route Handler 做薄封装并复用 `src/lib/api/serialize.ts`；数据库访问走 Prisma；头像存 Vercel Blob（复用 `src/lib/storage.ts`）。

**Tech Stack:** Next.js 16.5.3 App Router、Prisma 7、zod 4、jose 6.3.x、@vercel/blob 3.x、vitest 4.1.x、Node 22

**Spec:** `docs/superpowers/specs/2026-12-27-wechat-login-profile-design.md`（第 3、5、6、7、9、10 节；接口字段与错误文案以 spec 为准）

## Global Constraints

- 所有接口沿用 `/api/v1` 约定：成功 `{ "data": ... }`，失败 `{ "error": "中文错误信息" }`；受保护接口校验 `Authorization: Bearer <token>`，未登录或 token 无效返回 401 `{ "error": "请先登录" }`。
- 不修改现有网站页面行为、Auth.js 登录流程（GitHub / 邮箱密码）、`src/proxy.ts` 与已有用户数据；仅新增字段（可空）与必要的空 `email` 类型适配。
- AppSecret 只在服务端环境变量 `WECHAT_APP_ID` / `WECHAT_APP_SECRET` 使用；JWT 密钥 `WECHAT_TOKEN_SECRET ?? AUTH_SECRET`；不得在响应、日志或测试输出中泄露 secret / session_key / openid。
- 手机号绑定后不可自助修改：用户已有 `phone` 时 `POST /api/v1/me/phone` 直接返回 400 `{ "error": "已绑定手机号" }`，不调用微信 `getPhoneNumber`（避免按次计费与覆盖）；换绑/管理员解绑不在本次范围。
- 旧头像清理与注销：`src/lib/storage.ts` 新增 `isManagedBlobUrl(value)`（仅 `https://*.public.blob.vercel-storage.com/...` 为 true）；更换头像或注销账号时对旧 Blob 尽力而为 `del`（失败只打日志）；`DELETE /api/v1/me` 在用户有文章/评论时拒绝。
- 微信封装所有外部调用接受可注入的 `fetchImpl: typeof fetch = fetch`；不引入微信 SDK；新增显式依赖 `jose@^6.3.1`。
- 头像复用 `src/lib/storage.ts`：`ALLOWED_IMAGE_TYPES`（jpg/png/webp/gif）、`MAX_UPLOAD_SIZE`（4MB）、`NOT_CONFIGURED_ERROR`，新增前缀 `AVATAR_PREFIX = "avatars/"`，`put` 选项 `{ access: "public", contentType, addRandomSuffix: false }`。
- 测试文件用显式 `import { describe, expect, it, vi } from "vitest"`；vi.mock 工厂引用的变量用 `vi.hoisted`；每个任务结束运行 `npm test` 并以 `npx tsc --noEmit` 通过为准，最后运行 `npm run build`。
- 需要改动的既有空 email 位置以 `npx tsc --noEmit` 报错为准做最小适配，不改业务逻辑。

## Review Focus

1. 微信 `code` 无效/重复使用、`jscode2session` 返回 errcode、或未配置 `WECHAT_APP_ID`/`WECHAT_APP_SECRET` —— 预期 502 中文错误，不创建用户、不签发 token。
2. 并发首次登录同一 openid（创建用户触发唯一约束冲突 `P2002`）→ 预期返回已有用户与 token 而不是 500；绑定手机号已被其他用户占用 → 400 `该手机号已绑定其他账号`。
3. 缺少/伪造/过期/签名密钥不同的 Bearer token → 所有受保护接口返回 401 `{ "error": "请先登录" }`，且不读写用户数据。
4. 头像上传非法输入（缺 file、空文件、超过 4MB、非 jpg/png/webp/gif）与 Blob 未配置/上传失败 → 400/500/502 中文错误，不更新 `User.image`；更换头像成功后旧受管 Blob 尽力而为删除，删除失败不影响响应。
5. 注销账号：有文章或评论 → 400 拒绝且不删数据；无关联 → 删除用户并清理受管头像 Blob；未登录 → 401。`getPhoneNumber` 遇到 errcode 40001 时清缓存重试一次；已绑定手机号再次调用 → 400 `已绑定手机号` 且不调用微信接口；响应不含 `wechatOpenId` / `email` / `session_key` / secret。

---

### Task 1: Prisma 迁移（微信身份字段 + email 可空）与既有代码适配

**Files:**
- Modify: `prisma/schema.prisma`（`User` 模型）
- Create: `prisma/migrations/<timestamp>_add_wechat_identity_fields/migration.sql`（用 `prisma migrate dev` 生成）
- Modify: `src/components/settings/ProfileForm.tsx`、`src/app/actions/user.ts`、`src/components/admin/UserManager.tsx`，以及 `npx tsc --noEmit` 报出的其他空 email 类型错误

**Interfaces:**
- Consumes: 现有 Prisma 客户端与 `.env.local` 中的数据库连接
- Produces: `User` 模型新增可空唯一字段 `wechatOpenId`、`wechatUnionId`、`phone`，`email` 变为 `String? @unique`；后续任务按 Prisma 生成的 `User` 类型使用这些字段

- [ ] **Step 1: 修改 `prisma/schema.prisma` 的 `User` 模型**

在 `model User` 中：

- 将 `email String @unique` 改为 `email String? @unique`。
- 在 `email` 之后新增：
  ```prisma
  wechatOpenId  String? @unique
  wechatUnionId String? @unique
  phone         String? @unique
  ```

- [ ] **Step 2: 生成并应用迁移**

Run: `npx prisma migrate dev --name add_wechat_identity_fields`
Expected: 生成 `prisma/migrations/<timestamp>_add_wechat_identity_fields/migration.sql`（包含 `ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;` 与三个 `ADD COLUMN` + 唯一索引）并成功应用到本地数据库，同时重新生成 Prisma Client。

- [ ] **Step 3: 运行类型检查找出需要适配的空 email 位置**

Run: `npx tsc --noEmit`
Expected: 至少报出 `src/app/settings/page.tsx` 传 `user.email` 给 `ProfileForm` 的 `email: string` 类型错误（其他位置如有也一并处理）。

- [ ] **Step 4: 做最小空值适配**

- `src/components/settings/ProfileForm.tsx`：props 的 `email` 类型改为 `string | null`；输入框 `value={email ?? ""}` 并加 `placeholder="未绑定邮箱"`。
- `src/app/actions/user.ts`：两处审计日志 `detail` 中的 `${target.email}` 改为 `${target.email ?? target.id}`（角色修改、删除用户）。
- `src/components/admin/UserManager.tsx`：删除确认文案 `user.name ?? user.email` 改为 `user.name ?? user.email ?? user.id`；头像首字母 `(user.name ?? user.email).charAt(0)` 改为 `(user.name ?? user.email ?? "?").charAt(0)`。
- 其余由 `npx tsc --noEmit` 报出的空值错误逐一修正（只做空值/显示 fallback，不改业务逻辑；显示 fallback 用 `"—"` / `"未绑定邮箱"` / `"?"`）。

- [ ] **Step 5: 验证类型检查与现有测试**

Run: `npx tsc --noEmit`
Expected: 无类型错误（仍存在的既有 lint 错误不受影响）。

Run: `npm test`
Expected: 现有 68 个测试全部通过。

- [ ] **Step 6: 提交**

```bash
git add prisma/schema.prisma prisma/migrations src/components/settings/ProfileForm.tsx src/app/actions/user.ts src/components/admin/UserManager.tsx <其他被修改的文件>
git commit -m "feat: add wechat identity fields and nullable email to user model"
```

---

### Task 2: Bearer JWT 签发与校验

**Files:**
- Modify: `package.json`、`package-lock.json`（新增依赖 `jose@^6.3.1`）
- Create: `src/lib/api/tokens.ts`
- Test: `src/lib/api/tokens.test.ts`

**Interfaces:**
- Consumes: `jose`（`SignJWT`、`jwtVerify`）
- Produces:
  - `export const USER_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60`
  - `export async function signUserToken(userId: string): Promise<string>`
  - `export async function verifyUserToken(token: string): Promise<{ userId: string } | null>`

- [ ] **Step 1: 安装 jose 依赖**

Run: `npm install jose@^6.3.1`（若出现 npm 解析异常，追加 `--legacy-peer-deps` 并将该情况记入执行账本）
Expected: `package.json` 的 `dependencies` 出现 `"jose": "^6.3.1"`。

- [ ] **Step 2: 写失败测试 `src/lib/api/tokens.test.ts`**

```ts
import { SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  USER_TOKEN_TTL_SECONDS,
  signUserToken,
  verifyUserToken,
} from "./tokens";

const SECRET = "test-token-secret-0123456789abcdef";
const SECRET_KEY = new TextEncoder().encode(SECRET);

beforeEach(() => {
  vi.stubEnv("WECHAT_TOKEN_SECRET", SECRET);
  vi.stubEnv("AUTH_SECRET", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("signUserToken / verifyUserToken", () => {
  it("round-trips a user id", async () => {
    const token = await signUserToken("user-1");
    await expect(verifyUserToken(token)).resolves.toEqual({ userId: "user-1" });
  });

  it("rejects tampered, malformed and wrongly-signed tokens", async () => {
    const token = await signUserToken("user-1");
    expect(await verifyUserToken(`${token}x`)).toBeNull();
    expect(await verifyUserToken("not-a-jwt")).toBeNull();

    const foreign = await new SignJWT({ via: "wechat" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("user-1")
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("another-secret-0123456789abcdef"));
    expect(await verifyUserToken(foreign)).toBeNull();
  });

  it("rejects expired tokens", async () => {
    const expired = await new SignJWT({ via: "wechat" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("user-1")
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(SECRET_KEY);
    expect(await verifyUserToken(expired)).toBeNull();
  });

  it("falls back to AUTH_SECRET when WECHAT_TOKEN_SECRET is empty", async () => {
    vi.stubEnv("WECHAT_TOKEN_SECRET", "");
    vi.stubEnv("AUTH_SECRET", SECRET);
    const token = await signUserToken("user-2");
    await expect(verifyUserToken(token)).resolves.toEqual({ userId: "user-2" });
  });

  it("fails to sign and returns null to verify when no secret is configured", async () => {
    vi.stubEnv("WECHAT_TOKEN_SECRET", "");
    vi.stubEnv("AUTH_SECRET", "");
    await expect(signUserToken("user-1")).rejects.toThrow("缺少 token 签名密钥");
    expect(await verifyUserToken("anything")).toBeNull();
  });

  it("exposes a 30-day ttl constant", () => {
    expect(USER_TOKEN_TTL_SECONDS).toBe(2592000);
  });
});
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npx vitest run src/lib/api/tokens.test.ts`
Expected: FAIL，找不到模块 `./tokens`。

- [ ] **Step 4: 实现 `src/lib/api/tokens.ts`**

- 密钥：`const secret = (process.env.WECHAT_TOKEN_SECRET ?? "").trim() || (process.env.AUTH_SECRET ?? "").trim()`；为空时签名抛 `new Error("缺少 token 签名密钥")`，校验返回 `null`。
- `signUserToken(userId)`：`new SignJWT({ via: "wechat" }).setProtectedHeader({ alg: "HS256" }).setSubject(userId).setIssuedAt().setExpirationTime(Math.floor(Date.now() / 1000) + USER_TOKEN_TTL_SECONDS).sign(key)`。
- `verifyUserToken(token)`：`jwtVerify(token, key, { algorithms: ["HS256"] })`；成功且 `typeof payload.sub === "string"` 时返回 `{ userId: payload.sub }`；任何异常返回 `null`。

- [ ] **Step 5: 运行测试确认通过**

Run: `npx vitest run src/lib/api/tokens.test.ts`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add package.json package-lock.json src/lib/api/tokens.ts src/lib/api/tokens.test.ts
git commit -m "feat: add bearer jwt token helpers for mini program auth"
```

---

### Task 3: 请求鉴权辅助与用户序列化

**Files:**
- Create: `src/lib/api/client-auth.ts`
- Test: `src/lib/api/client-auth.test.ts`
- Modify: `src/lib/api/serialize.ts`、`src/lib/api/serialize.test.ts`

**Interfaces:**
- Consumes: Task 2 的 `verifyUserToken`、`src/lib/db.ts` 的 `db`、Task 3 的 `normalizeImageUrl`
- Produces:
  - `src/lib/api/client-auth.ts`：
    - `export type AuthenticatedUser = { id: string; name: string | null; image: string | null; phone: string | null; role: Role }`
    - `export async function getApiUser(request: Request): Promise<AuthenticatedUser | null>`
    - `export function unauthorizedResponse(): Response`
  - `src/lib/api/serialize.ts`：
    - `export type ApiUser = { id: string; name: string | null; image: string | null; phone: string | null; role: Role }`
    - `export function serializeUser(user: { id: string; name: string | null; image: string | null; phone: string | null; role: Role }, options: { baseUrl: string }): ApiUser`

- [ ] **Step 1: 写失败测试 `src/lib/api/client-auth.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { user: { findUnique } } }));

const { verifyUserToken } = vi.hoisted(() => ({ verifyUserToken: vi.fn() }));
vi.mock("./tokens", () => ({ verifyUserToken }));

import { getApiUser, unauthorizedResponse } from "./client-auth";

const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER" };

function req(authorization?: string) {
  return new Request("https://blog.example.com/api/v1/me", {
    headers: authorization ? { Authorization: authorization } : undefined,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getApiUser", () => {
  it("returns null without calling verify when the header is missing or not bearer", async () => {
    expect(await getApiUser(req())).toBeNull();
    expect(await getApiUser(req("Basic abc"))).toBeNull();
    expect(verifyUserToken).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("verifies the bearer token and loads the user", async () => {
    verifyUserToken.mockResolvedValue({ userId: "u1" });
    findUnique.mockResolvedValue(USER);
    expect(await getApiUser(req("Bearer token-1"))).resolves.toEqual(USER);
    expect(verifyUserToken).toHaveBeenCalledWith("token-1");
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: "u1" },
      select: { id: true, name: true, image: true, phone: true, role: true },
    });
  });

  it("returns null when the token is invalid or the user no longer exists", async () => {
    verifyUserToken.mockResolvedValue(null);
    expect(await getApiUser(req("Bearer bad"))).toBeNull();
    expect(findUnique).not.toHaveBeenCalled();

    verifyUserToken.mockResolvedValue({ userId: "gone" });
    findUnique.mockResolvedValue(null);
    expect(await getApiUser(req("Bearer gone-token"))).toBeNull();
  });
});

describe("unauthorizedResponse", () => {
  it("returns a 401 json error", async () => {
    const res = unauthorizedResponse();
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "请先登录" });
  });
});
```

- [ ] **Step 2: 在 `src/lib/api/serialize.test.ts` 追加 `serializeUser` 的测试**

在 import 中追加 `serializeUser`，并新增：

```ts
describe("serializeUser", () => {
  it("normalizes the avatar url and keeps profile fields", () => {
    expect(
      serializeUser(
        {
          id: "u1",
          name: "博主",
          image: "https://abc.public.blob.vercel-storage.com/avatars/a.png",
          phone: "13812345678",
          role: "USER",
        },
        { baseUrl: BASE },
      ),
    ).toEqual({
      id: "u1",
      name: "博主",
      image: `${BASE}/api/v1/images?url=${encodeURIComponent(
        "https://abc.public.blob.vercel-storage.com/avatars/a.png",
      )}`,
      phone: "13812345678",
      role: "USER",
    });
  });

  it("keeps null fields and relative avatar paths prefixed with base url", () => {
    expect(
      serializeUser(
        { id: "u2", name: null, image: "/images/a.svg", phone: null, role: "ADMIN" },
        { baseUrl: BASE },
      ),
    ).toEqual({
      id: "u2",
      name: null,
      image: `${BASE}/images/a.svg`,
      phone: null,
      role: "ADMIN",
    });
  });
});
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npx vitest run src/lib/api/client-auth.test.ts src/lib/api/serialize.test.ts`
Expected: FAIL，找不到 `./client-auth` 与 `serializeUser`。

- [ ] **Step 4: 实现 `src/lib/api/client-auth.ts` 与 `serializeUser`**

`client-auth.ts`：

- `getApiUser(request)`：读取 `request.headers.get("authorization")`，正则 `/^Bearer\s+(.+)$/i` 不匹配返回 `null`；取捕获的 token `trim()`；`verifyUserToken(token)` 为空返回 `null`；`db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, image: true, phone: true, role: true } })`；返回用户或 `null`。
- `unauthorizedResponse()`：`Response.json({ error: "请先登录" }, { status: 401 })`。

`serialize.ts`：

- 顶部 `import type { Role } from "@prisma/client";`
- `ApiUser` 与 `serializeUser`：`image: normalizeImageUrl(user.image, options.baseUrl)`，其余字段原样返回。

- [ ] **Step 5: 运行测试确认通过**

Run: `npx vitest run src/lib/api/client-auth.test.ts src/lib/api/serialize.test.ts`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add src/lib/api/client-auth.ts src/lib/api/client-auth.test.ts src/lib/api/serialize.ts src/lib/api/serialize.test.ts
git commit -m "feat: add bearer auth helper and user serializer"
```

---

### Task 4: 微信服务端封装（jscode2session / stable_token / getPhoneNumber）

**Files:**
- Create: `src/lib/wechat.ts`
- Test: `src/lib/wechat.test.ts`

**Interfaces:**
- Consumes: `fetch`（可注入）、环境变量 `WECHAT_APP_ID` / `WECHAT_APP_SECRET`
- Produces:
  - `export type WechatSessionResult = { ok: true; openid: string; unionid: string | null } | { ok: false; error: string }`
  - `export type WechatPhoneResult = { ok: true; phone: string } | { ok: false; error: string }`
  - `export async function exchangeCodeForSession(code: string, fetchImpl?: typeof fetch): Promise<WechatSessionResult>`
  - `export async function getAccessToken(fetchImpl?: typeof fetch): Promise<string | null>`
  - `export function clearAccessTokenCache(): void`
  - `export async function getPhoneNumber(code: string, fetchImpl?: typeof fetch): Promise<WechatPhoneResult>`

- [ ] **Step 1: 写失败测试 `src/lib/wechat.test.ts`**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearAccessTokenCache,
  exchangeCodeForSession,
  getAccessToken,
  getPhoneNumber,
} from "./wechat";

const APP_ID = "wxappid";
const APP_SECRET = "app-secret";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  vi.stubEnv("WECHAT_APP_ID", APP_ID);
  vi.stubEnv("WECHAT_APP_SECRET", APP_SECRET);
  clearAccessTokenCache();
});

afterEach(() => {
  vi.unstubAllEnvs();
  clearAccessTokenCache();
});

describe("exchangeCodeForSession", () => {
  it("returns openid and optional unionid", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ openid: "o-1", session_key: "sk", unionid: "un-1" }),
    );
    await expect(exchangeCodeForSession("code-1", fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: true,
      openid: "o-1",
      unionid: "un-1",
    });
    const url = String(fetchImpl.mock.calls[0][0]);
    expect(url).toContain("https://api.weixin.qq.com/sns/jscode2session");
    expect(url).toContain(`appid=${APP_ID}`);
    expect(url).toContain(`js_code=code-1`);
    expect(url).toContain("grant_type=authorization_code");

    const noUnion = vi.fn(async () => jsonResponse({ openid: "o-2", session_key: "sk" }));
    await expect(exchangeCodeForSession("code-2", noUnion as unknown as typeof fetch)).resolves.toEqual({
      ok: true,
      openid: "o-2",
      unionid: null,
    });
  });

  it("maps wechat errors to a chinese message", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ errcode: 40029, errmsg: "invalid code" }));
    await expect(exchangeCodeForSession("bad", fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "微信登录失败，请重试",
    });
  });

  it("fails clearly when credentials are not configured", async () => {
    vi.stubEnv("WECHAT_APP_SECRET", "");
    const fetchImpl = vi.fn();
    await expect(exchangeCodeForSession("code", fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "未配置微信小程序凭据",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("getAccessToken", () => {
  it("requests a stable token and caches it until cleared", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ access_token: "at-1", expires_in: 7200 }),
    );
    await expect(getAccessToken(fetchImpl as unknown as typeof fetch)).resolves.toBe("at-1");
    await expect(getAccessToken(fetchImpl as unknown as typeof fetch)).resolves.toBe("at-1");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0][0])).toContain("https://api.weixin.qq.com/cgi-bin/stable_token");
    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      grant_type: "client_credential",
      appid: APP_ID,
      secret: APP_SECRET,
    });

    clearAccessTokenCache();
    await getAccessToken(fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("returns null when the request fails", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ errcode: 40013, errmsg: "invalid appid" }));
    await expect(getAccessToken(fetchImpl as unknown as typeof fetch)).resolves.toBeNull();
  });
});

describe("getPhoneNumber", () => {
  function tokenFetch() {
    return vi.fn(async () => jsonResponse({ access_token: "at-1", expires_in: 7200 }));
  }

  it("exchanges a code for the pure phone number", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "at-1", expires_in: 7200 }))
      .mockResolvedValueOnce(
        jsonResponse({
          errcode: 0,
          phone_info: { phoneNumber: "13812345678", purePhoneNumber: "13812345678", countryCode: "86" },
        }),
      );
    await expect(getPhoneNumber("phone-code", fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: true,
      phone: "13812345678",
    });
    const phoneUrl = String(fetchImpl.mock.calls[1][0]);
    expect(phoneUrl).toContain("https://api.weixin.qq.com/wxa/business/getuserphonenumber");
    expect(phoneUrl).toContain("access_token=at-1");
    expect(JSON.parse(String((fetchImpl.mock.calls[1][1] as RequestInit).body))).toEqual({
      code: "phone-code",
    });
  });

  it("refreshes the access token once on errcode 40001", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "at-old", expires_in: 7200 }))
      .mockResolvedValueOnce(jsonResponse({ errcode: 40001, errmsg: "invalid credential" }))
      .mockResolvedValueOnce(jsonResponse({ access_token: "at-new", expires_in: 7200 }))
      .mockResolvedValueOnce(
        jsonResponse({ errcode: 0, phone_info: { purePhoneNumber: "13900000000" } }),
      );
    await expect(getPhoneNumber("phone-code", fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: true,
      phone: "13900000000",
    });
    expect(String(fetchImpl.mock.calls[3][0])).toContain("access_token=at-new");
  });

  it("returns a chinese error for other failures and missing credentials", async () => {
    const failing = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "at-1", expires_in: 7200 }))
      .mockResolvedValueOnce(jsonResponse({ errcode: 40029, errmsg: "invalid code" }));
    await expect(getPhoneNumber("bad", failing as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "获取手机号失败，请重试",
    });

    vi.stubEnv("WECHAT_APP_ID", "");
    await expect(getPhoneNumber("bad", tokenFetch() as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "未配置微信小程序凭据",
    });
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/lib/wechat.test.ts`
Expected: FAIL，找不到模块 `./wechat`。

- [ ] **Step 3: 实现 `src/lib/wechat.ts`**

- 读取凭据：`appId = (process.env.WECHAT_APP_ID ?? "").trim()`、`appSecret = (process.env.WECHAT_APP_SECRET ?? "").trim()`；任一为空视为未配置。
- `exchangeCodeForSession`：未配置 → `{ ok: false, error: "未配置微信小程序凭据" }`；用 `URLSearchParams` 拼 `appid/secret/js_code/grant_type=authorization_code` 请求 `https://api.weixin.qq.com/sns/jscode2session`；网络异常或 `!res.ok` → `"微信登录失败，请重试"`；解析 JSON，若 `errcode` 为真值或 `typeof openid !== "string"` 或 `openid === ""` → `console.error("WeChat jscode2session failed:", json?.errcode, json?.errmsg)` 后返回 `{ ok: false, error: "微信登录失败，请重试" }`；成功返回 `{ ok: true, openid, unionid: typeof json.unionid === "string" && json.unionid ? json.unionid : null }`（不读取/不返回 `session_key`）。
- `getAccessToken`：模块级缓存 `let cachedToken: { token: string; expiresAt: number } | null`；有效条件 `cachedToken && cachedToken.expiresAt - 5 * 60 * 1000 > Date.now()`；未配置返回 `null`；POST `https://api.weixin.qq.com/cgi-bin/stable_token`（JSON `{ grant_type: "client_credential", appid, secret }`，`Content-Type: application/json`）；`access_token` 为字符串才缓存（`expiresAt = Date.now() + (typeof expires_in === "number" ? expires_in : 7200) * 1000`）；任何失败/异常返回 `null`；`clearAccessTokenCache()` 置空缓存。
- `getPhoneNumber`：未配置凭据 → `{ ok: false, error: "未配置微信小程序凭据" }`；`getAccessToken(fetchImpl)` 为 null → `"获取手机号失败，请重试"`；POST `https://api.weixin.qq.com/wxa/business/getuserphonenumber?access_token=<encodeURIComponent(token)>` JSON `{ code }`；若 `errcode === 40001` 则 `clearAccessTokenCache()` 并重试一次（取新 token 再请求一次）；成功后从 `phone_info.purePhoneNumber ?? phone_info.phoneNumber` 取非空字符串返回 `{ ok: true, phone }`；其他情况（`errcode` 非 0、缺少手机号、异常、`!res.ok`）返回 `"获取手机号失败，请重试"`。
- 日志不得输出 `appSecret`、`session_key`、完整响应体。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run src/lib/wechat.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add src/lib/wechat.ts src/lib/wechat.test.ts
git commit -m "feat: add wechat server api helpers"
```

---

### Task 5: 登录、当前用户、修改昵称、绑定手机号接口

**Files:**
- Create: `src/app/api/v1/auth/wechat/login/route.ts`
- Create: `src/app/api/v1/me/route.ts`（`GET`、`PATCH`、`DELETE`）
- Create: `src/app/api/v1/me/phone/route.ts`
- Modify: `src/lib/storage.ts`（新增 `isManagedBlobUrl`）
- Test: `src/lib/api/auth-routes.test.ts`、`src/lib/storage.test.ts`

**Interfaces:**
- Consumes: Task 2 `signUserToken`、Task 3 `getApiUser` / `unauthorizedResponse` / `serializeUser`、Task 4 `exchangeCodeForSession` / `getPhoneNumber`、`db`（`@/lib/db`）、`recordAuditLog`（`@/lib/audit`）、`isBlobConfigured`（`@/lib/storage`）、`del`（`@vercel/blob`）、zod
- Produces（HTTP 契约）:
  - `POST /api/v1/auth/wechat/login`：body `{ code }` → 200 `{ data: { token, user: ApiUser, isNew } }`；400 `{ error: "无效的登录 code" }` 或 `"无效的请求体"`；502 `{ error }`
  - `GET /api/v1/me`：200 `{ data: ApiUser }`；401 `{ error: "请先登录" }`
  - `PATCH /api/v1/me`：body `{ name }` → 200 `{ data: ApiUser }`；400（`"昵称不能为空"` / `"昵称不能超过 50 个字符"` / `"无效的请求体"`）；401
  - `DELETE /api/v1/me`：200 `{ data: { deleted: true } }`；400 `"存在文章或评论，暂不支持自助注销，请联系管理员"`；401；500 `"注销失败，请稍后重试"`
  - `POST /api/v1/me/phone`：body `{ code }` → 200 `{ data: ApiUser }`；已绑定手机号 → 400 `"已绑定手机号"`（不调用微信）；400 `"无效的手机号 code"` / `"该手机号已绑定其他账号"`；401；502 `{ error }`
  - `src/lib/storage.ts`：`export function isManagedBlobUrl(value: string | null | undefined): boolean`
  - 所有 `baseUrl` 取 `process.env.NEXT_PUBLIC_APP_URL ?? ""`。

- [ ] **Step 1: 写失败测试 `src/lib/api/auth-routes.test.ts`**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => ({
  findUnique: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  findFirst: vi.fn(),
  deleteUser: vi.fn(),
  postCount: vi.fn(),
  commentCount: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: dbMock.findUnique,
      create: dbMock.create,
      update: dbMock.update,
      findFirst: dbMock.findFirst,
      delete: dbMock.deleteUser,
    },
    post: { count: dbMock.postCount },
    comment: { count: dbMock.commentCount },
  },
}));
vi.mock("@/lib/audit", () => ({ recordAuditLog: vi.fn(async () => {}) }));
const { del } = vi.hoisted(() => ({ del: vi.fn(async () => {}) }));
vi.mock("@vercel/blob", () => ({ del }));

const { exchangeCodeForSession, getPhoneNumber } = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(),
  getPhoneNumber: vi.fn(),
}));
vi.mock("@/lib/wechat", () => ({ exchangeCodeForSession, getPhoneNumber }));

const { signUserToken } = vi.hoisted(() => ({ signUserToken: vi.fn(async () => "signed-token") }));
vi.mock("@/lib/api/tokens", () => ({ signUserToken }));

const { getApiUser, unauthorizedResponse } = vi.hoisted(() => ({
  getApiUser: vi.fn(),
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));
vi.mock("@/lib/api/client-auth", () => ({ getApiUser, unauthorizedResponse }));

import { POST as loginRoute } from "@/app/api/v1/auth/wechat/login/route";
import { DELETE as deleteMeRoute, GET as getMeRoute, PATCH as patchMeRoute } from "@/app/api/v1/me/route";
import { POST as bindPhoneRoute } from "@/app/api/v1/me/phone/route";
import { recordAuditLog } from "@/lib/audit";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER" };

function jsonRequest(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", BASE);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/v1/auth/wechat/login", () => {
  it("rejects missing code with 400", async () => {
    const res = await loginRoute(jsonRequest(`${BASE}/api/v1/auth/wechat/login`, { code: "  " }));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的登录 code" });
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("returns 502 when wechat login fails", async () => {
    exchangeCodeForSession.mockResolvedValue({ ok: false, error: "微信登录失败，请重试" });
    const res = await loginRoute(jsonRequest(`${BASE}/api/v1/auth/wechat/login`, { code: "c1" }));
    expect(res.status).toBe(502);
    await expect(res.json()).resolves.toEqual({ error: "微信登录失败，请重试" });
  });

  it("creates a new user on first login", async () => {
    exchangeCodeForSession.mockResolvedValue({ ok: true, openid: "o-1", unionid: "un-1" });
    dbMock.findUnique.mockResolvedValueOnce(null);
    dbMock.create.mockResolvedValue({ ...USER, wechatOpenId: "o-1" });

    const res = await loginRoute(jsonRequest(`${BASE}/api/v1/auth/wechat/login`, { code: "c1" }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.token).toBe("signed-token");
    expect(body.data.isNew).toBe(true);
    expect(body.data.user).toEqual({ id: "u1", name: "微信用户", image: null, phone: null, role: "USER" });
    expect(dbMock.create).toHaveBeenCalledWith({
      data: { wechatOpenId: "o-1", wechatUnionId: "un-1", email: null },
    });
    expect(signUserToken).toHaveBeenCalledWith("u1");
    expect(recordAuditLog).toHaveBeenCalled();
  });

  it("reuses an existing user and fills a missing unionid", async () => {
    exchangeCodeForSession.mockResolvedValue({ ok: true, openid: "o-1", unionid: "un-2" });
    dbMock.findUnique.mockResolvedValueOnce({ ...USER, wechatOpenId: "o-1", wechatUnionId: null });
    dbMock.update.mockResolvedValue({ ...USER, wechatOpenId: "o-1", wechatUnionId: "un-2" });

    const res = await loginRoute(jsonRequest(`${BASE}/api/v1/auth/wechat/login`, { code: "c1" }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.isNew).toBe(false);
    expect(dbMock.create).not.toHaveBeenCalled();
    expect(dbMock.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { wechatUnionId: "un-2" },
    });
  });

  it("recovers from a concurrent create conflict (P2002)", async () => {
    exchangeCodeForSession.mockResolvedValue({ ok: true, openid: "o-1", unionid: null });
    dbMock.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...USER, wechatOpenId: "o-1" });
    dbMock.create.mockRejectedValueOnce(Object.assign(new Error("unique"), { code: "P2002" }));

    const res = await loginRoute(jsonRequest(`${BASE}/api/v1/auth/wechat/login`, { code: "c1" }));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.isNew).toBe(false);
    expect(body.data.token).toBe("signed-token");
  });
});

describe("GET /api/v1/me", () => {
  it("returns 401 without a valid token", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await getMeRoute(new Request(`${BASE}/api/v1/me`));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "请先登录" });
  });

  it("returns the current user", async () => {
    getApiUser.mockResolvedValue({ ...USER, image: "/images/a.svg" });
    const res = await getMeRoute(new Request(`${BASE}/api/v1/me`));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: { id: "u1", name: "微信用户", image: `${BASE}/images/a.svg`, phone: null, role: "USER" },
    });
  });
});

describe("PATCH /api/v1/me", () => {
  it("returns 401 before validating the body", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await patchMeRoute(jsonRequest(`${BASE}/api/v1/me`, { name: "" }));
    expect(res.status).toBe(401);
    expect(dbMock.update).not.toHaveBeenCalled();
  });

  it("rejects blank or too-long names with 400", async () => {
    getApiUser.mockResolvedValue(USER);
    const blank = await patchMeRoute(jsonRequest(`${BASE}/api/v1/me`, { name: "   " }));
    expect(blank.status).toBe(400);
    await expect(blank.json()).resolves.toEqual({ error: "昵称不能为空" });

    const long = await patchMeRoute(jsonRequest(`${BASE}/api/v1/me`, { name: "a".repeat(51) }));
    expect(long.status).toBe(400);
    await expect(long.json()).resolves.toEqual({ error: "昵称不能超过 50 个字符" });
  });

  it("updates the nickname", async () => {
    getApiUser.mockResolvedValue(USER);
    dbMock.update.mockResolvedValue({ ...USER, name: "新昵称" });
    const res = await patchMeRoute(jsonRequest(`${BASE}/api/v1/me`, { name: "  新昵称  " }));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: { id: "u1", name: "新昵称", image: null, phone: null, role: "USER" },
    });
    expect(dbMock.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { name: "新昵称" },
    });
  });
});

describe("POST /api/v1/me/phone", () => {
  it("returns 401 when not authenticated", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await bindPhoneRoute(jsonRequest(`${BASE}/api/v1/me/phone`, { code: "p1" }));
    expect(res.status).toBe(401);
    expect(getPhoneNumber).not.toHaveBeenCalled();
  });

  it("binds the phone when unused", async () => {
    getApiUser.mockResolvedValue(USER);
    getPhoneNumber.mockResolvedValue({ ok: true, phone: "13812345678" });
    dbMock.findFirst.mockResolvedValue(null);
    dbMock.update.mockResolvedValue({ ...USER, phone: "13812345678" });

    const res = await bindPhoneRoute(jsonRequest(`${BASE}/api/v1/me/phone`, { code: "p1" }));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: { id: "u1", name: "微信用户", image: null, phone: "13812345678", role: "USER" },
    });
    expect(getPhoneNumber).toHaveBeenCalledWith("p1");
    expect(dbMock.findFirst).toHaveBeenCalledWith({
      where: { phone: "13812345678", NOT: { id: "u1" } },
      select: { id: true },
    });
    expect(dbMock.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { phone: "13812345678" },
    });
  });

  it("rejects a phone already bound to another account (query or P2002)", async () => {
    getApiUser.mockResolvedValue(USER);
    getPhoneNumber.mockResolvedValue({ ok: true, phone: "13812345678" });
    dbMock.findFirst.mockResolvedValueOnce({ id: "other" });
    const taken = await bindPhoneRoute(jsonRequest(`${BASE}/api/v1/me/phone`, { code: "p1" }));
    expect(taken.status).toBe(400);
    await expect(taken.json()).resolves.toEqual({ error: "该手机号已绑定其他账号" });

    dbMock.findFirst.mockResolvedValueOnce(null);
    dbMock.update.mockRejectedValueOnce(Object.assign(new Error("unique"), { code: "P2002" }));
    const race = await bindPhoneRoute(jsonRequest(`${BASE}/api/v1/me/phone`, { code: "p1" }));
    expect(race.status).toBe(400);
    await expect(race.json()).resolves.toEqual({ error: "该手机号已绑定其他账号" });
  });

  it("returns 502 when wechat phone lookup fails", async () => {
    getApiUser.mockResolvedValue(USER);
    getPhoneNumber.mockResolvedValue({ ok: false, error: "获取手机号失败，请重试" });
    const res = await bindPhoneRoute(jsonRequest(`${BASE}/api/v1/me/phone`, { code: "p1" }));
    expect(res.status).toBe(502);
    await expect(res.json()).resolves.toEqual({ error: "获取手机号失败，请重试" });
    expect(dbMock.update).not.toHaveBeenCalled();
  });

  it("rejects binding when a phone is already set without calling wechat", async () => {
    getApiUser.mockResolvedValue({ ...USER, phone: "13800000000" });
    const res = await bindPhoneRoute(jsonRequest(`${BASE}/api/v1/me/phone`, { code: "p1" }));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "已绑定手机号" });
    expect(getPhoneNumber).not.toHaveBeenCalled();
    expect(dbMock.update).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/v1/me", () => {
  const BLOB_AVATAR = "https://abc.public.blob.vercel-storage.com/avatars/old.png";

  it("returns 401 when not authenticated", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await deleteMeRoute(new Request(`${BASE}/api/v1/me`, { method: "DELETE" }));
    expect(res.status).toBe(401);
    expect(dbMock.deleteUser).not.toHaveBeenCalled();
  });

  it("rejects deletion when the user has posts or comments", async () => {
    getApiUser.mockResolvedValue(USER);
    dbMock.postCount.mockResolvedValueOnce(0);
    dbMock.commentCount.mockResolvedValueOnce(2);
    const res = await deleteMeRoute(new Request(`${BASE}/api/v1/me`, { method: "DELETE" }));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "存在文章或评论，暂不支持自助注销，请联系管理员" });
    expect(dbMock.deleteUser).not.toHaveBeenCalled();
  });

  it("deletes the account and cleans up a managed avatar blob", async () => {
    getApiUser.mockResolvedValue({ ...USER, image: BLOB_AVATAR });
    dbMock.postCount.mockResolvedValueOnce(0);
    dbMock.commentCount.mockResolvedValueOnce(0);
    dbMock.deleteUser.mockResolvedValueOnce({ ...USER, image: BLOB_AVATAR });

    const res = await deleteMeRoute(new Request(`${BASE}/api/v1/me`, { method: "DELETE" }));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: { deleted: true } });
    expect(del).toHaveBeenCalledWith(BLOB_AVATAR);
    expect(dbMock.deleteUser).toHaveBeenCalledWith({ where: { id: "u1" } });
  });

  it("skips blob cleanup for non-blob avatars and returns 500 when deletion fails", async () => {
    getApiUser.mockResolvedValue({ ...USER, image: "/images/a.svg" });
    dbMock.postCount.mockResolvedValueOnce(0);
    dbMock.commentCount.mockResolvedValueOnce(0);
    dbMock.deleteUser.mockResolvedValueOnce(USER);
    const okRes = await deleteMeRoute(new Request(`${BASE}/api/v1/me`, { method: "DELETE" }));
    expect(okRes.status).toBe(200);
    expect(del).not.toHaveBeenCalled();

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getApiUser.mockResolvedValue(USER);
    dbMock.postCount.mockResolvedValueOnce(0);
    dbMock.commentCount.mockResolvedValueOnce(0);
    dbMock.deleteUser.mockRejectedValueOnce(new Error("fk"));
    const failRes = await deleteMeRoute(new Request(`${BASE}/api/v1/me`, { method: "DELETE" }));
    expect(failRes.status).toBe(500);
    await expect(failRes.json()).resolves.toEqual({ error: "注销失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
```

同时创建 `src/lib/storage.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { isManagedBlobUrl } from "./storage";

describe("isManagedBlobUrl", () => {
  it("accepts only vercel blob urls", () => {
    expect(isManagedBlobUrl("https://abc.public.blob.vercel-storage.com/avatars/a.png")).toBe(true);
    expect(isManagedBlobUrl("/images/a.svg")).toBe(false);
    expect(isManagedBlobUrl("https://avatars.githubusercontent.com/u/1")).toBe(false);
    expect(isManagedBlobUrl("http://abc.public.blob.vercel-storage.com/a.png")).toBe(false);
    expect(isManagedBlobUrl(null)).toBe(false);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/lib/api/auth-routes.test.ts src/lib/storage.test.ts`
Expected: FAIL，找不到 route 模块与 `isManagedBlobUrl`。

- [ ] **Step 3: 实现 3 个 route 文件**

公共模式：`baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? ""`；JSON 解析失败返回 400 `{ error: "无效的请求体" }`；zod 校验失败返回 400 `{ error: issue.message }`；`isP2002(error)` 用 `(error as { code?: unknown })?.code === "P2002"` 判断。

- `src/app/api/v1/auth/wechat/login/route.ts`：
  - `POST(request: Request)`；zod `{ code: z.string().trim().min(1, "无效的登录 code").max(128, "无效的登录 code") }`。
  - `exchangeCodeForSession(code)` 返回 `ok: false` → `Response.json({ error }, { status: 502 })`。
  - 查 `db.user.findUnique({ where: { wechatOpenId: openid } })`；不存在则 `db.user.create({ data: { wechatOpenId: openid, wechatUnionId: unionid, email: null } })`（`isNew = true`；捕获 P2002 后重新 `findUnique({ where: { wechatOpenId: openid } })`，仍为空则 500）；存在且 `unionid` 非空且用户当前 `wechatUnionId` 为空则 `db.user.update({ where: { id: user.id }, data: { wechatUnionId: unionid } })`。
  - `const token = await signUserToken(user.id)`；`await recordAuditLog({ actorId: user.id, actorName: user.name ?? "微信用户", action: "auth.login", target: user.id, detail: "通过微信小程序登录" })`；返回 `Response.json({ data: { token, user: serializeUser(user, { baseUrl }), isNew } })`。
  - 未预期异常 catch → `console.error` 后 500 `{ error: "登录失败，请稍后重试" }`。
- `src/app/api/v1/me/route.ts`：
  - `GET(request)`：`getApiUser` 为空 → `unauthorizedResponse()`；否则 `Response.json({ data: serializeUser(user, { baseUrl }) })`。
  - `DELETE(request)`：先 `getApiUser` → 401；`const [postCount, commentCount] = await Promise.all([db.post.count({ where: { authorId: user.id } }), db.comment.count({ where: { authorId: user.id } })])`；任一大于 0 → 400 `{ error: "存在文章或评论，暂不支持自助注销，请联系管理员" }`；否则若 `isManagedBlobUrl(user.image) && isBlobConfigured()` 则 `await del(user.image).catch((error) => console.error("Failed to delete avatar blob:", error))`；随后 `await db.user.delete({ where: { id: user.id } })`；返回 `Response.json({ data: { deleted: true } })`；catch → `console.error` 后 500 `{ error: "注销失败，请稍后重试" }`。
  - `PATCH(request)`：先 `getApiUser` → 401；解析 JSON；zod `{ name: z.string().trim().min(1, "昵称不能为空").max(50, "昵称不能超过 50 个字符") }`；`db.user.update({ where: { id: user.id }, data: { name } })`；异常 catch → 500 `{ error: "更新失败，请稍后重试" }`；成功返回 `serializeUser(updated, { baseUrl })`。
- `src/app/api/v1/me/phone/route.ts`：
  - `POST(request)`：先 `getApiUser` → 401；若 `user.phone` 非空 → 400 `{ error: "已绑定手机号" }`（在解析 body 与调用微信之前）；解析 JSON；zod `{ code: z.string().trim().min(1, "无效的手机号 code").max(128, "无效的手机号 code") }`；`getPhoneNumber(code)` 失败 → 502 `{ error }`；`db.user.findFirst({ where: { phone, NOT: { id: user.id } }, select: { id: true } })` 存在 → 400 `"该手机号已绑定其他账号"`；`db.user.update({ where: { id: user.id }, data: { phone } })`（捕获 P2002 → 400 `"该手机号已绑定其他账号"`）；返回 `serializeUser(updated, { baseUrl })`；其他异常 → 500 `{ error: "绑定失败，请稍后重试" }`。

- [ ] **Step 4: 实现 `isManagedBlobUrl`（如尚未实现）**

`src/lib/storage.ts` 追加：

```ts
export function isManagedBlobUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname.endsWith(".public.blob.vercel-storage.com") &&
      url.hostname.length > ".public.blob.vercel-storage.com".length
    );
  } catch {
    return false;
  }
}
```

- [ ] **Step 5: 运行测试确认通过**

Run: `npx vitest run src/lib/api/auth-routes.test.ts src/lib/storage.test.ts`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add src/app/api/v1/auth src/app/api/v1/me src/lib/api/auth-routes.test.ts
git commit -m "feat: add wechat login and profile api routes"
```

---

### Task 6: 头像上传接口

**Files:**
- Modify: `src/lib/storage.ts`（新增 `AVATAR_PREFIX`）
- Create: `src/app/api/v1/me/avatar/route.ts`
- Test: `src/lib/api/avatar-route.test.ts`

**Interfaces:**
- Consumes: Task 3 `getApiUser` / `unauthorizedResponse` / `serializeUser`、`@vercel/blob` 的 `put`、`src/lib/storage.ts` 的 `ALLOWED_IMAGE_TYPES` / `MAX_UPLOAD_SIZE` / `NOT_CONFIGURED_ERROR` / `isBlobConfigured` / `AVATAR_PREFIX`、`db`、`randomBytes`（`node:crypto`）
- Produces:
  - `src/lib/storage.ts`：`export const AVATAR_PREFIX = "avatars/";`
  - `POST /api/v1/me/avatar`（multipart，字段 `file`）→ 200 `{ data: ApiUser }`；400 `"请选择要上传的图片"` / `"图片大小不能超过 4MB"` / `"仅支持 JPG、PNG、WebP、GIF 格式的图片"` / `"无效的请求体"`；401；500 `{ error: NOT_CONFIGURED_ERROR }`；502 `"上传失败,请稍后重试"`

- [ ] **Step 1: 写失败测试 `src/lib/api/avatar-route.test.ts`**

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { put, del } = vi.hoisted(() => ({ put: vi.fn(), del: vi.fn() }));
vi.mock("@vercel/blob", () => ({ put, del }));

const { update } = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { user: { update } } }));

const { getApiUser, unauthorizedResponse } = vi.hoisted(() => ({
  getApiUser: vi.fn(),
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));
vi.mock("@/lib/api/client-auth", () => ({ getApiUser, unauthorizedResponse }));

import { POST as avatarRoute } from "@/app/api/v1/me/avatar/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER" };
const BLOB_URL = "https://abc.public.blob.vercel-storage.com/avatars/1-abc.png";
const OLD_BLOB_URL = "https://abc.public.blob.vercel-storage.com/avatars/old.png";

function uploadRequest(file?: File) {
  const form = new FormData();
  if (file) form.append("file", file);
  const request = new Request(`${BASE}/api/v1/me/avatar`, { method: "POST", body: form });
  return request;
}

beforeEach(() => {
  vi.clearAllMocks();
  del.mockResolvedValue(undefined);
  vi.stubEnv("NEXT_PUBLIC_APP_URL", BASE);
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_test");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/v1/me/avatar", () => {
  it("returns 401 when not authenticated", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await avatarRoute(uploadRequest(new File(["x"], "a.png", { type: "image/png" })));
    expect(res.status).toBe(401);
    expect(put).not.toHaveBeenCalled();
  });

  it("returns 500 with the configuration error when blob is not configured", async () => {
    getApiUser.mockResolvedValue(USER);
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    vi.stubEnv("BLOB_STORE_ID", "");
    const res = await avatarRoute(uploadRequest(new File(["x"], "a.png", { type: "image/png" })));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("未配置 Vercel Blob");
    expect(put).not.toHaveBeenCalled();
  });

  it("rejects missing, oversized and unsupported files", async () => {
    getApiUser.mockResolvedValue(USER);

    const missing = await avatarRoute(uploadRequest());
    expect(missing.status).toBe(400);
    await expect(missing.json()).resolves.toEqual({ error: "请选择要上传的图片" });

    const huge = new File([new Uint8Array(4 * 1024 * 1024 + 1)], "big.png", { type: "image/png" });
    const oversized = await avatarRoute(uploadRequest(huge));
    expect(oversized.status).toBe(400);
    await expect(oversized.json()).resolves.toEqual({ error: "图片大小不能超过 4MB" });

    const wrongType = await avatarRoute(uploadRequest(new File(["x"], "a.txt", { type: "text/plain" })));
    expect(wrongType.status).toBe(400);
    await expect(wrongType.json()).resolves.toEqual({ error: "仅支持 JPG、PNG、WebP、GIF 格式的图片" });
    expect(put).not.toHaveBeenCalled();
  });

  it("uploads to blob, updates the user and returns the proxied avatar url", async () => {
    getApiUser.mockResolvedValue(USER);
    put.mockResolvedValue({ url: BLOB_URL });
    update.mockResolvedValue({ ...USER, image: BLOB_URL });

    const res = await avatarRoute(uploadRequest(new File(["img"], "a.png", { type: "image/png" })));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: {
        id: "u1",
        name: "微信用户",
        image: `${BASE}/api/v1/images?url=${encodeURIComponent(BLOB_URL)}`,
        phone: null,
        role: "USER",
      },
    });
    const [path, body, options] = put.mock.calls[0];
    expect(path).toMatch(/^avatars\/\d+-[0-9a-f]{8}\.png$/);
    expect(Buffer.isBuffer(body)).toBe(true);
    expect(options).toEqual({ access: "public", contentType: "image/png", addRandomSuffix: false });
    expect(update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { image: BLOB_URL } });
  });

  it("returns 502 when the upload fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getApiUser.mockResolvedValue(USER);
    put.mockRejectedValue(new Error("blob down"));
    const res = await avatarRoute(uploadRequest(new File(["img"], "a.png", { type: "image/png" })));
    expect(res.status).toBe(502);
    await expect(res.json()).resolves.toEqual({ error: "上传失败,请稍后重试" });
    expect(update).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("deletes the previous managed blob avatar best-effort", async () => {
    getApiUser.mockResolvedValue({ ...USER, image: OLD_BLOB_URL });
    put.mockResolvedValue({ url: BLOB_URL });
    update.mockResolvedValue({ ...USER, image: BLOB_URL });
    const res = await avatarRoute(uploadRequest(new File(["img"], "a.png", { type: "image/png" })));
    expect(res.status).toBe(200);
    expect(del).toHaveBeenCalledWith(OLD_BLOB_URL);
  });

  it("skips cleanup for non-managed images and tolerates cleanup failures", async () => {
    getApiUser.mockResolvedValue({ ...USER, image: "/images/a.svg" });
    put.mockResolvedValue({ url: BLOB_URL });
    update.mockResolvedValue({ ...USER, image: BLOB_URL });
    const first = await avatarRoute(uploadRequest(new File(["img"], "a.png", { type: "image/png" })));
    expect(first.status).toBe(200);
    expect(del).not.toHaveBeenCalled();

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getApiUser.mockResolvedValue({ ...USER, image: OLD_BLOB_URL });
    del.mockRejectedValueOnce(new Error("del failed"));
    const second = await avatarRoute(uploadRequest(new File(["img"], "a.png", { type: "image/png" })));
    expect(second.status).toBe(200);
    errorSpy.mockRestore();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/lib/api/avatar-route.test.ts`
Expected: FAIL，找不到 route 模块。

- [ ] **Step 3: 实现 `AVATAR_PREFIX` 与 `POST /api/v1/me/avatar`**

`src/lib/storage.ts` 顶部新增 `export const AVATAR_PREFIX = "avatars/";`（与 `COVER_PREFIX` 并列）。

`src/app/api/v1/me/avatar/route.ts`：

1. `const user = await getApiUser(request); if (!user) return unauthorizedResponse();`
2. `if (!isBlobConfigured()) return Response.json({ error: NOT_CONFIGURED_ERROR }, { status: 500 });`
3. `let form: FormData; try { form = await request.formData(); } catch { return Response.json({ error: "无效的请求体" }, { status: 400 }); }`
4. `const file = form.get("file");` 非 `File` 或 `file.size === 0` → 400 `"请选择要上传的图片"`；`file.size > MAX_UPLOAD_SIZE` → 400 `"图片大小不能超过 4MB"`；`const ext = ALLOWED_IMAGE_TYPES[file.type]` 不存在 → 400 `"仅支持 JPG、PNG、WebP、GIF 格式的图片"`。
5. 文件名 `${Date.now()}-${randomBytes(4).toString("hex")}.${ext}`；`put(\`${AVATAR_PREFIX}${filename}\`, Buffer.from(await file.arrayBuffer()), { access: "public", contentType: file.type, addRandomSuffix: false })`。
6. `const updated = await db.user.update({ where: { id: user.id }, data: { image: blob.url } })`。
7. 若 `isManagedBlobUrl(user.image)` 且 `user.image !== blob.url`，尽力而为 `await del(user.image).catch((error) => console.error("Failed to delete old avatar blob:", error))`（失败不影响响应）。
8. 返回 `Response.json({ data: serializeUser(updated, { baseUrl }) })`。
9. catch → `console.error("Failed to upload avatar to Vercel Blob:", error)` → 502 `{ error: "上传失败,请稍后重试" }`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run src/lib/api/avatar-route.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add src/lib/storage.ts src/app/api/v1/me/avatar src/lib/api/avatar-route.test.ts
git commit -m "feat: add avatar upload endpoint backed by vercel blob"
```

---

### Task 7: 环境变量、README 与整体验证

**Files:**
- Modify: `.env.example`、`README.md`

**Interfaces:**
- Consumes: Task 1–6 的全部接口与配置
- Produces: 文档化的环境变量与接口说明

- [ ] **Step 1: 更新 `.env.example`**

追加：

```
# 微信小程序（登录与手机号）
# 小程序 AppID（与小程序 project.config.json 一致）
#WECHAT_APP_ID=wx6ae30972f6418608
# 小程序 AppSecret（微信后台「开发管理 → 开发设置」生成，仅服务端使用）
#WECHAT_APP_SECRET=your-wechat-app-secret
# 小程序 Bearer Token 签名密钥（可选，未配置时复用 AUTH_SECRET）
#WECHAT_TOKEN_SECRET=replace-with-a-random-32-byte-secret
```

- [ ] **Step 2: 更新 `README.md`**

在「微信小程序（只读）」小节的接口表后追加登录相关说明：

- 新增接口表：`POST /api/v1/auth/wechat/login`（body `{ code }` → `{ token, user, isNew }`）、`GET /api/v1/me`、`PATCH /api/v1/me`（昵称）、`DELETE /api/v1/me`（注销账号）、`POST /api/v1/me/avatar`（multipart `file`，Vercel Blob）、`POST /api/v1/me/phone`（body `{ code }`）；受保护接口需 `Authorization: Bearer <token>`。
- 说明：手机号绑定后不可自助修改（再次调用返回 400 `已绑定手机号`）；更换头像/注销时尽力删除旧 Vercel Blob 头像；有文章或评论的用户暂不支持自助注销。
- 微信后台配置：除 request 合法域名外，还需把 `www.inkstack.online` 加入 **uploadFile 合法域名**（头像上传用 `wx.uploadFile`）；并在「用户隐私保护指引」中声明头像（chooseAvatar）、昵称输入、手机号信息，授权交互依赖微信官方隐私弹窗。
- 环境变量说明：`WECHAT_APP_ID`、`WECHAT_APP_SECRET`、`WECHAT_TOKEN_SECRET`（可选，回退 `AUTH_SECRET`）。
- 说明：微信用户没有邮箱，`users.email` 允许为空；手机号绑定需要企业主体小程序；JWT 30 天有效。

- [ ] **Step 3: 运行全部自动化检查**

Run: `npm test`
Expected: 全部测试通过（含新增 tokens / client-auth / serialize / wechat / auth-routes / avatar-route 用例）。

Run: `npx tsc --noEmit`
Expected: 无类型错误。

Run: `npm run build`
Expected: 构建成功（`prisma migrate deploy && next build`）。

- [ ] **Step 4: 本地 curl 冒烟验证**

启动 `npm run dev`（若已有开发服务复用即可），在未配置 `WECHAT_APP_SECRET` 的本地环境下：

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/v1/me                          # 期望 401
curl -s -o /dev/null -w "%{http_code}\n" -H "Authorization: Bearer bad" http://localhost:3000/api/v1/me  # 期望 401
curl -s -o /dev/null -w "%{http_code}\n" -X POST -H "content-type: application/json" -d '{}' http://localhost:3000/api/v1/auth/wechat/login  # 期望 400
curl -s -X POST -H "content-type: application/json" -d '{"code":"x"}' http://localhost:3000/api/v1/auth/wechat/login  # 期望 502 且 error 为「未配置微信小程序凭据」
```

- [ ] **Step 5: 提交**

```bash
git add .env.example README.md
git commit -m "docs: document wechat login api and environment variables"
```
