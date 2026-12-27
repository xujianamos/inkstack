# 微信小程序登录与「我的」页实现计划（inkstack-miniprogram 仓库）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在独立仓库 `inkstack-miniprogram` 中实现微信登录、token 本地存储与请求层鉴权、tabBar「我的」页：展示/保存头像、昵称、手机号与退出登录。

**Architecture:** 纯函数与存储封装（`src/utils/auth-storage.ts`、`maskPhone`）和请求层（`src/services/request.ts` 增强）用 vitest 覆盖；`src/services/auth.ts` 封装登录/资料接口；`pages/mine` 页面管理登录态与授权交互，复用现有 `resolveImageUrl` 与 `ApiError`。

**Tech Stack:** Taro 4.3.x（React + TypeScript + Webpack5 + Sass）、vitest 4.1.x、@testing-library/react + jsdom（已有）、`@tarojs/taro` 的 `login` / storage / `uploadFile`

**Spec:** `docs/superpowers/specs/2026-12-27-wechat-login-profile-design.md`（主仓库路径；第 7、8、9 节是接口契约与页面要求）

## Global Constraints

- 仓库位置：`/Users/xujian/souce-code/project-code/inkstack-miniprogram`（主仓库的同级目录）；以下路径均相对该仓库根目录。
- 只读浏览功能不变：未登录用户浏览首页/标签/列表/详情的行为与请求保持不变；未登录时 GET 请求**不带** `Authorization` 头。
- Token 本地存储 key 为 `inkstack_token`（`src/utils/auth-storage.ts`）；所有需登录请求带 `Authorization: Bearer <token>`；遇到 `ApiError.status === 401` 时清除 token 并回到未登录态。
- 接口契约按 spec 第 7 节：`POST /api/v1/auth/wechat/login`、`GET /api/v1/me`、`PATCH /api/v1/me`、`POST /api/v1/me/avatar`（multipart 字段 `file`）、`POST /api/v1/me/phone`；错误响应 `{ error }`。
- 头像显示统一经 `resolveImageUrl`；昵称/手机号等文案与交互按 spec 第 8.2 节；不引入新的状态管理库或 UI 库。
- 测试沿用 vitest（显式 `import { describe, expect, it, vi } from "vitest"`，`vi.mock` 引用变量用 `vi.hoisted`）；每任务结束运行 `npm test` 与 `npm run build:weapp`（UI 任务额外用临时 tsconfig 做 `tsc --noEmit`），并执行 `npm run smoke:runtime` 的回归只在最终验证任务做。
- 不修改与本次无关的页面与已修复的 Taro runtime 补丁（`patches/@tarojs+runtime+4.3.3.patch`）。

## Review Focus

1. 本地存有失效 token（服务端返回 401）时进入「我的」页 —— 预期自动清除 token、显示未登录态，不白屏、不重复报错。
2. 用户取消授权（`chooseAvatar` 无 `avatarUrl`、`getPhoneNumber` 无 `code`）—— 预期不发起请求，仅提示或静默返回。
3. 昵称为空白或超过 50 字 —— 预期前端提示/后端 400 的中文错误 toast，不提交空昵称。
4. 登录、上传头像、保存昵称、绑定手机号、注销账号时网络失败 —— 预期 toast 错误信息且已登录状态可重试；退出登录后清除 token，后续 GET 不再带 `Authorization` 头；注销弹窗点「取消」不发起请求，确认后清除 token 回到未登录态。
5. `uploadFile` 返回的 `res.data` 是 JSON 字符串：成功时正确解析并解包 `data`，非 2xx 时解析 `error` 抛 `ApiError`，非 JSON 时回退 `"请求失败"`；手机号展示脱敏（`138****5678`）。

---

### Task 1: 类型、token 存储与请求层增强

**Files:**
- Modify: `src/types/api.ts`
- Create: `src/utils/auth-storage.ts`、`src/utils/auth-storage.test.ts`
- Modify: `src/services/request.ts`、`src/services/request.test.ts`

**Interfaces:**
- Consumes: `@tarojs/taro`（`request`、`uploadFile`、storage API）
- Produces:
  - `src/types/api.ts` 新增：
    - `export type ApiUser = { id: string; name: string | null; image: string | null; phone: string | null; role: "USER" | "ADMIN" }`
    - `export type ApiLoginResult = { token: string; user: ApiUser; isNew: boolean }`
  - `src/utils/auth-storage.ts`：
    - `export const AUTH_TOKEN_KEY = "inkstack_token"`
    - `export function getStoredToken(): string | null`
    - `export function setStoredToken(token: string): void`
    - `export function clearStoredToken(): void`
  - `src/services/request.ts`：
    - `request<T>(path, params?, baseUrl?)` 保持签名，有 token 时附加 `header: { Authorization: "Bearer <token>" }`，无 token 时不传 `header`
    - `export async function requestJson<T>(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown, baseUrl?: string): Promise<T>`
    - `export async function uploadFile<T>(path: string, filePath: string, baseUrl?: string): Promise<T>`

- [ ] **Step 1: 在 `src/types/api.ts` 追加类型**

```ts
export type ApiUser = {
  id: string;
  name: string | null;
  image: string | null;
  phone: string | null;
  role: "USER" | "ADMIN";
};

export type ApiLoginResult = {
  token: string;
  user: ApiUser;
  isNew: boolean;
};
```

- [ ] **Step 2: 写失败测试 `src/utils/auth-storage.test.ts`**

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
  AUTH_TOKEN_KEY,
  clearStoredToken,
  getStoredToken,
  setStoredToken,
} from "./auth-storage";

beforeEach(() => {
  storage.clear();
});

describe("auth storage", () => {
  it("stores, reads and clears the token", () => {
    expect(getStoredToken()).toBeNull();
    setStoredToken("tok-123");
    expect(getStoredToken()).toBe("tok-123");
    expect(storage.get(AUTH_TOKEN_KEY)).toBe("tok-123");
    clearStoredToken();
    expect(getStoredToken()).toBeNull();
  });

  it("returns null for empty or non-string stored values", () => {
    storage.set(AUTH_TOKEN_KEY, 123);
    expect(getStoredToken()).toBeNull();
    storage.set(AUTH_TOKEN_KEY, "");
    expect(getStoredToken()).toBeNull();
  });
});
```

- [ ] **Step 3: 重写 `src/services/request.test.ts`（保留原有用例并新增 token / JSON / 上传用例）**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { taroRequest, taroUploadFile, getStoredToken } = vi.hoisted(() => ({
  taroRequest: vi.fn(),
  taroUploadFile: vi.fn(),
  getStoredToken: vi.fn(),
}));
vi.mock("@tarojs/taro", () => ({
  default: { request: taroRequest, uploadFile: taroUploadFile },
}));
vi.mock("@/utils/auth-storage", () => ({ getStoredToken }));

import { ApiError, request, requestJson, uploadFile } from "./request";

beforeEach(() => {
  vi.clearAllMocks();
  getStoredToken.mockReturnValue(null);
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

  it("adds the bearer token header when a token is stored", async () => {
    getStoredToken.mockReturnValue("tok-1");
    taroRequest.mockResolvedValue({ statusCode: 200, data: { data: { id: "u1" } } });
    await request("/api/v1/me", {}, "https://x");
    expect(taroRequest).toHaveBeenCalledWith({
      url: "https://x/api/v1/me",
      method: "GET",
      timeout: 10000,
      header: { Authorization: "Bearer tok-1" },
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

describe("requestJson", () => {
  it("sends PATCH with json body and auth header", async () => {
    getStoredToken.mockReturnValue("tok-1");
    taroRequest.mockResolvedValue({ statusCode: 200, data: { data: { id: "u1" } } });
    await expect(requestJson("PATCH", "/api/v1/me", { name: "新昵称" }, "https://x/")).resolves.toEqual({
      data: { id: "u1" },
    });
    expect(taroRequest).toHaveBeenCalledWith({
      url: "https://x/api/v1/me",
      method: "PATCH",
      data: { name: "新昵称" },
      timeout: 10000,
      header: { "Content-Type": "application/json", Authorization: "Bearer tok-1" },
    });
  });

  it("sends POST without auth header when logged out", async () => {
    taroRequest.mockResolvedValue({ statusCode: 200, data: { data: { token: "t" } } });
    await requestJson("POST", "/api/v1/auth/wechat/login", { code: "c1" }, "https://x");
    expect(taroRequest).toHaveBeenCalledWith({
      url: "https://x/api/v1/auth/wechat/login",
      method: "POST",
      data: { code: "c1" },
      timeout: 10000,
      header: { "Content-Type": "application/json" },
    });
  });

  it("sends DELETE requests for account deletion", async () => {
    getStoredToken.mockReturnValue("tok-1");
    taroRequest.mockResolvedValue({ statusCode: 200, data: { data: { deleted: true } } });
    await expect(requestJson("DELETE", "/api/v1/me", undefined, "https://x")).resolves.toEqual({
      data: { deleted: true },
    });
    expect(taroRequest).toHaveBeenCalledWith({
      url: "https://x/api/v1/me",
      method: "DELETE",
      data: undefined,
      timeout: 10000,
      header: { "Content-Type": "application/json", Authorization: "Bearer tok-1" },
    });
  });

  it("throws ApiError from the error body and wraps network failures", async () => {
    taroRequest.mockResolvedValue({ statusCode: 400, data: { error: "昵称不能为空" } });
    const bad = await requestJson("PATCH", "/api/v1/me", { name: "" }, "https://x").catch((e) => e);
    expect(bad).toBeInstanceOf(ApiError);
    expect(bad.message).toBe("昵称不能为空");
    expect(bad.status).toBe(400);

    taroRequest.mockRejectedValue(new Error("request:fail"));
    const net = await requestJson("POST", "/api/v1/me/phone", { code: "p" }, "https://x").catch((e) => e);
    expect(net).toBeInstanceOf(ApiError);
    expect(net.status).toBe(0);
  });
});

describe("uploadFile", () => {
  it("uploads the file with auth header and parses the json body", async () => {
    getStoredToken.mockReturnValue("tok-1");
    taroUploadFile.mockResolvedValue({
      statusCode: 200,
      data: JSON.stringify({ data: { id: "u1", image: "https://x/a.png" } }),
    });
    await expect(uploadFile("/api/v1/me/avatar", "/tmp/a.png", "https://x")).resolves.toEqual({
      data: { id: "u1", image: "https://x/a.png" },
    });
    expect(taroUploadFile).toHaveBeenCalledWith({
      url: "https://x/api/v1/me/avatar",
      filePath: "/tmp/a.png",
      name: "file",
      header: { Authorization: "Bearer tok-1" },
    });
  });

  it("throws ApiError from non-2xx json errors and non-json bodies", async () => {
    getStoredToken.mockReturnValue(null);
    taroUploadFile.mockResolvedValue({ statusCode: 401, data: JSON.stringify({ error: "请先登录" }) });
    const unauthorized = await uploadFile("/api/v1/me/avatar", "/tmp/a.png", "https://x").catch((e) => e);
    expect(unauthorized).toBeInstanceOf(ApiError);
    expect(unauthorized.message).toBe("请先登录");
    expect(unauthorized.status).toBe(401);

    taroUploadFile.mockResolvedValue({ statusCode: 500, data: "<html>oops</html>" });
    const html = await uploadFile("/api/v1/me/avatar", "/tmp/a.png", "https://x").catch((e) => e);
    expect(html.message).toBe("请求失败");
    expect(html.status).toBe(500);
  });

  it("wraps rejected uploads as network errors", async () => {
    taroUploadFile.mockRejectedValue(new Error("uploadFile:fail"));
    const error = await uploadFile("/api/v1/me/avatar", "/tmp/a.png", "https://x").catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toBe("网络异常，请稍后重试");
    expect(error.status).toBe(0);
  });
});
```

- [ ] **Step 4: 运行测试确认失败**

Run: `npx vitest run src/utils/auth-storage.test.ts src/services/request.test.ts`
Expected: FAIL，缺少 `./auth-storage`、`requestJson`、`uploadFile`。

- [ ] **Step 5: 实现 `auth-storage.ts` 与 `request.ts`**

`src/utils/auth-storage.ts`：`AUTH_TOKEN_KEY = "inkstack_token"`；`getStoredToken()` 用 `Taro.getStorageSync(AUTH_TOKEN_KEY)`，仅当返回非空字符串时返回它，否则 `null`；`setStoredToken(token)` 调 `Taro.setStorageSync`；`clearStoredToken()` 调 `Taro.removeStorageSync`。

`src/services/request.ts`：

- 新增内部 `authHeader(): Record<string, string> | undefined`：`const token = getStoredToken(); return token ? { Authorization: \`Bearer \${token}\` } : undefined;`
- `request`：在 `Taro.request` 参数中，有 authHeader 时附带 `header`，没有时不附带（保持现有测试预期）。
- 抽取内部 `toApiError(statusCode: number, data: unknown): ApiError`：`data` 为对象且 `error` 为非空字符串则用作消息，否则 `"请求失败"`。
- `requestJson(method, path, body, baseUrl?)`（`method` 为 `"POST" | "PATCH" | "DELETE"`）：`base` 计算与 `request` 相同；`header` 先放 `"Content-Type": "application/json"`，有 token 时加 `Authorization`；`Taro.request({ url: base + path, method, data: body, timeout: 10000, header })`；2xx 返回 `res.data as T`，否则 `throw toApiError(...)`；catch 中 `ApiError` 重抛，其他转 `new ApiError("网络异常，请稍后重试", 0)`。
- `uploadFile(path, filePath, baseUrl?)`：`url = base + path`；`header` 有 token 时含 `Authorization`（无 token 时为空对象）；`Taro.uploadFile({ url, filePath, name: "file", header })`；对 `res.data` 做 `JSON.parse`（失败置 `undefined`）；2xx 且解析成功返回解析结果，2xx 但非 JSON 抛 `new ApiError("数据格式异常，请稍后重试", res.statusCode)`；非 2xx 用解析出的 `error` 消息（否则 `"请求失败"`）抛 `ApiError`；catch 中 `ApiError` 重抛，其他转 `new ApiError("网络异常，请稍后重试", 0)`。

- [ ] **Step 6: 运行测试确认通过**

Run: `npx vitest run src/utils/auth-storage.test.ts src/services/request.test.ts`
Expected: PASS。

- [ ] **Step 7: 提交**

```bash
git add src/types/api.ts src/utils/auth-storage.ts src/utils/auth-storage.test.ts src/services/request.ts src/services/request.test.ts
git commit -m "feat: add auth token storage and authenticated request helpers"
```

---

### Task 2: 登录与资料接口服务

**Files:**
- Create: `src/services/auth.ts`、`src/services/auth.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `request` / `requestJson` / `uploadFile` / `ApiError`、`ApiUser` / `ApiLoginResult`
- Produces:
  - `export async function loginWithWechatCode(code: string, baseUrl?: string): Promise<ApiLoginResult>`
  - `export async function fetchMe(baseUrl?: string): Promise<ApiUser>`
  - `export async function updateMyName(name: string, baseUrl?: string): Promise<ApiUser>`
  - `export async function uploadMyAvatar(filePath: string, baseUrl?: string): Promise<ApiUser>`
  - `export async function bindMyPhone(code: string, baseUrl?: string): Promise<ApiUser>`
  - `export async function deleteMyAccount(baseUrl?: string): Promise<void>`

- [ ] **Step 1: 写失败测试 `src/services/auth.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { request, requestJson, uploadFile } = vi.hoisted(() => ({
  request: vi.fn(),
  requestJson: vi.fn(),
  uploadFile: vi.fn(),
}));
vi.mock("./request", () => ({
  request,
  requestJson,
  uploadFile,
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  },
}));

import { ApiError } from "./request";
import {
  bindMyPhone,
  deleteMyAccount,
  fetchMe,
  loginWithWechatCode,
  updateMyName,
  uploadMyAvatar,
} from "./auth";

const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER" };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("auth service", () => {
  it("logs in with the wechat code and returns token + user", async () => {
    requestJson.mockResolvedValue({ data: { token: "t1", user: USER, isNew: true } });
    await expect(loginWithWechatCode("code-1", "https://x")).resolves.toEqual({
      token: "t1",
      user: USER,
      isNew: true,
    });
    expect(requestJson).toHaveBeenCalledWith(
      "POST",
      "/api/v1/auth/wechat/login",
      { code: "code-1" },
      "https://x",
    );
  });

  it("rejects malformed login payloads", async () => {
    requestJson.mockResolvedValue({ data: { user: USER } });
    const error = await loginWithWechatCode("code-1", "https://x").catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toBe("数据格式异常，请稍后重试");
    expect(error.status).toBe(502);
  });

  it("fetches the current user", async () => {
    request.mockResolvedValue({ data: USER });
    await expect(fetchMe("https://x")).resolves.toEqual(USER);
    expect(request).toHaveBeenCalledWith("/api/v1/me", {}, "https://x");

    request.mockResolvedValue({ data: null });
    const error = await fetchMe("https://x").catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
  });

  it("updates name, uploads avatar and binds phone", async () => {
    requestJson.mockResolvedValueOnce({ data: { ...USER, name: "昵称" } });
    await expect(updateMyName("昵称", "https://x")).resolves.toEqual({ ...USER, name: "昵称" });
    expect(requestJson).toHaveBeenLastCalledWith("PATCH", "/api/v1/me", { name: "昵称" }, "https://x");

    uploadFile.mockResolvedValueOnce({ data: { ...USER, image: "https://x/a.png" } });
    await expect(uploadMyAvatar("/tmp/a.png", "https://x")).resolves.toEqual({
      ...USER,
      image: "https://x/a.png",
    });
    expect(uploadFile).toHaveBeenLastCalledWith("/api/v1/me/avatar", "/tmp/a.png", "https://x");

    requestJson.mockResolvedValueOnce({ data: { ...USER, phone: "13812345678" } });
    await expect(bindMyPhone("p-code", "https://x")).resolves.toEqual({
      ...USER,
      phone: "13812345678",
    });
    expect(requestJson).toHaveBeenLastCalledWith("POST", "/api/v1/me/phone", { code: "p-code" }, "https://x");
  });

  it("deletes the account and rejects unexpected payloads", async () => {
    requestJson.mockResolvedValue({ data: { deleted: true } });
    await expect(deleteMyAccount("https://x")).resolves.toBeUndefined();
    expect(requestJson).toHaveBeenCalledWith("DELETE", "/api/v1/me", undefined, "https://x");

    requestJson.mockResolvedValue({ data: { deleted: false } });
    const error = await deleteMyAccount("https://x").catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toBe("数据格式异常，请稍后重试");
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/services/auth.test.ts`
Expected: FAIL，找不到模块 `./auth`。

- [ ] **Step 3: 实现 `src/services/auth.ts`**

- 内部 `malformed()` 返回 `new ApiError("数据格式异常，请稍后重试", 502)`；`ensureUser(data: unknown): ApiUser` 校验 `data` 为对象且 `typeof (data as { id?: unknown }).id === "string"`，否则抛 `malformed()`。
- `loginWithWechatCode`：`requestJson<{ data: ApiLoginResult }>("POST", "/api/v1/auth/wechat/login", { code }, baseUrl)`；校验 `body?.data?.token` 为字符串且 `user.id` 为字符串，否则抛 `malformed()`；返回 `body.data`。
- `fetchMe`：`request<{ data: ApiUser }>("/api/v1/me", {}, baseUrl)` → `ensureUser(body?.data)`。
- `updateMyName`：`requestJson<{ data: ApiUser }>("PATCH", "/api/v1/me", { name }, baseUrl)` → `ensureUser`。
- `uploadMyAvatar`：`uploadFile<{ data: ApiUser }>("/api/v1/me/avatar", filePath, baseUrl)` → `ensureUser`。
- `bindMyPhone`：`requestJson<{ data: ApiUser }>("POST", "/api/v1/me/phone", { code }, baseUrl)` → `ensureUser`。
- `deleteMyAccount`：`requestJson<{ data: { deleted: boolean } }>("DELETE", "/api/v1/me", undefined, baseUrl)`；`body?.data?.deleted === true` 时返回 `undefined`，否则抛 `malformed()`。

- [ ] **Step 4: 运行测试确认通过**

Run: `npx vitest run src/services/auth.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add src/services/auth.ts src/services/auth.test.ts
git commit -m "feat: add wechat login and profile api service"
```

---

### Task 3: 「我的」页面、tabBar 图标与手机号脱敏

**Files:**
- Modify: `src/utils/format.ts`、新建 `src/utils/format.test.ts`
- Modify: `scripts/generate-tabbar-icons.mjs`（新增 `tab-mine` / `tab-mine-active` 图标并重新生成 `src/assets/`）
- Modify: `src/app.config.ts`（注册 `pages/mine/index` 与第三个 tab）
- Create: `src/pages/mine/index.tsx`、`src/pages/mine/index.config.ts`、`src/pages/mine/index.scss`

**Interfaces:**
- Consumes: Task 1 `getStoredToken` / `setStoredToken` / `clearStoredToken` / `ApiUser`、Task 2 全部 auth service（含 `deleteMyAccount`）、`ApiError`、`resolveImageUrl`、`maskPhone`
- Produces:
  - `src/utils/format.ts`：`export function maskPhone(phone: string): string`
  - 页面路由 `pages/mine/index`（tabBar 第三项「我的」）

- [ ] **Step 1: 写失败测试 `src/utils/format.test.ts`**

```ts
import { describe, expect, it } from "vitest";
import { maskPhone } from "./format";

describe("maskPhone", () => {
  it("masks the middle digits of a phone number", () => {
    expect(maskPhone("13812345678")).toBe("138****5678");
  });

  it("leaves short or empty values untouched", () => {
    expect(maskPhone("12345")).toBe("12345");
    expect(maskPhone("")).toBe("");
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run src/utils/format.test.ts`
Expected: FAIL，`maskPhone` 不存在。

- [ ] **Step 3: 实现 `maskPhone` 并更新图标生成脚本**

- `src/utils/format.ts` 追加：`maskPhone(phone)` trim 后长度 `< 7` 原样返回，否则返回 `${phone.slice(0, 3)}****${phone.slice(-4)}`。
- `scripts/generate-tabbar-icons.mjs`：新增 `circle(cx, cy, r, color)` 填充圆辅助函数；新增 `drawMine(color)`（头部圆 `(40.5, 28, r=13)` + 肩部多边形 `[(13,71),(19,53),(30,45),(51,45),(62,53),(68,71)]`）；`icons` 增加 `"tab-mine": drawMine(GRAY)`、`"tab-mine-active": drawMine(BLUE)`；运行 `node scripts/generate-tabbar-icons.mjs` 重新生成 6 个 PNG（原有 4 个内容不变）。

- [ ] **Step 4: 更新 `src/app.config.ts`**

- `pages` 追加 `"pages/mine/index"`。
- `tabBar.list` 追加第三项：

```ts
{
  pagePath: "pages/mine/index",
  text: "我的",
  iconPath: "assets/tab-mine.png",
  selectedIconPath: "assets/tab-mine-active.png",
}
```

- [ ] **Step 5: 实现 `src/pages/mine/index.config.ts` 与 `index.tsx`、`index.scss`**

`index.config.ts`：`export default definePageConfig({ navigationBarTitleText: "我的" });`

`index.tsx` 行为（使用 `View` / `Text` / `Image` / `Input` / `Button` 来自 `@tarojs/components`，`Taro` 来自 `@tarojs/taro`）：

- 状态：`user: ApiUser | null`、`loading: boolean`（初始 `true`）、`error: string | null`、`nameInput: string`、`busy: boolean`。
- 进入页面 `useEffect` 调 `loadMe`：`getStoredToken()` 为空 → `setLoading(false); setUser(null)`；否则 `fetchMe()` 成功 → `setUser(me); setNameInput(me.name ?? "")`；失败时若 `ApiError.status === 401` → `clearStoredToken(); setUser(null)`，否则 `setError(error.message)`；`finally setLoading(false)`。
- `handleAuthFailure(error: unknown): boolean`：当 `error instanceof ApiError && error.status === 401` 时 `clearStoredToken(); setUser(null); setNameInput(""); Taro.showToast({ title: "登录已失效，请重新登录", icon: "none" }); return true`，否则 `false`。
- `handleLogin`（`busy` 时忽略）：`Taro.login()` 取 `res.code`，无 code → toast `"获取登录凭证失败"`；`loginWithWechatCode(code)` → `setStoredToken(result.token)`、`setUser(result.user)`、`setNameInput(result.user.name ?? "")`、toast `"登录成功"`；失败时 `handleAuthFailure` 为 false 则 toast `ApiError.message`（非 ApiError 用 `"登录失败，请稍后重试"`）。
- `handleChooseAvatar(e)`：取 `e.detail?.avatarUrl`，为空直接返回；`busy` 防护；`uploadMyAvatar(avatarUrl)` → `setUser(updated)`、toast `"头像已更新"`；失败走 `handleAuthFailure` 否则 toast 错误消息。
- `handleSaveName`：`const name = nameInput.trim()`；为空 → toast `"请输入昵称"`；`busy` 防护；`updateMyName(name)` → `setUser(updated)`、`setNameInput(updated.name ?? "")`、toast `"昵称已保存"`；失败处理同上。
- `handleGetPhoneNumber(e)`：取 `e.detail?.code`，为空 → toast `"已取消授权"` 并返回；`busy` 防护；`bindMyPhone(code)` → `setUser(updated)`、toast `"手机号已绑定"`；失败处理同上。
- `handleDeleteAccount`（`busy` 防护）：`const res = await Taro.showModal({ title: "注销账号", content: "注销后账号资料与登录信息将被删除，且无法恢复，确定继续吗？", confirmText: "确认注销", confirmColor: "#ef4444" })`；若 `!res.confirm` 直接返回（不发请求）；否则 `await deleteMyAccount()` → `clearStoredToken(); setUser(null); setNameInput(""); setError(null); Taro.showToast({ title: "账号已注销", icon: "none" })`；失败时 `handleAuthFailure` 为 false 则 toast `ApiError.message`（非 ApiError 用 `"注销失败，请稍后重试"`）。
- `handleLogout`：`clearStoredToken(); setUser(null); setNameInput(""); setError(null); Taro.showToast({ title: "已退出登录", icon: "none" })`。
- 渲染：
  - `loading` → `<View className="mine-state">加载中...</View>`。
  - 未登录且 `error` → 错误文本 + 「重试」按钮（调 `loadMe`）。
  - 未登录 → 说明文案 + `<Button className="mine-login-btn" onClick={handleLogin}>微信登录</Button>`。
  - 已登录 → 资料区：
    - 头像：`resolveImageUrl(user.image)` 非空渲染 `<Image className="mine-avatar" src={...} mode="aspectFill" />`，否则占位 `View` 显示 `"微"`；下方 `<Button className="mine-avatar-btn" openType="chooseAvatar" onChooseAvatar={handleChooseAvatar}>更换头像</Button>`。
    - 昵称：展示 `user.name ?? "未设置昵称"`；`<Input className="mine-input" type="nickname" value={nameInput} placeholder="点击获取或输入昵称" onInput={(e) => setNameInput(e.detail.value)} />` + `<Button className="mine-btn" onClick={handleSaveName}>保存昵称</Button>`。
    - 手机号：`user.phone` 非空显示 `<Text className="mine-phone">{maskPhone(user.phone)}</Text>`，否则 `<Button className="mine-btn" openType="getPhoneNumber" onGetPhoneNumber={handleGetPhoneNumber}>授权手机号</Button>`。
    - `<Button className="mine-logout-btn" onClick={handleLogout}>退出登录</Button>`。
    - `<Button className="mine-delete-btn" onClick={handleDeleteAccount}>注销账号</Button>`（弱化的危险操作样式）。
- 事件参数类型：若 Taro Button 事件类型未包含 `chooseAvatar` / `getPhoneNumber` 的 detail 字段，用最小结构类型标注或断言（如 `(e: { detail?: { avatarUrl?: string } })`），确保 `tsc --noEmit` 通过。
- `index.scss`：沿用现有页面风格（背景 `#f5f6f8`、白色圆角卡片、主色 `#1f6feb`）。

- [ ] **Step 6: 验证编译、冒烟与类型检查**

Run: `npm test`
Expected: 全部测试通过（新增 auth-storage / request / auth / format 用例）。

Run: `npm run build:weapp`
Expected: 构建成功，`dist/app.json` 含 `pages/mine/index` 与 3 个 tabBar 项。

Run: `npm run smoke:runtime`
Expected: `APP_LOADED_OK`。

对新增/修改的 TS/TSX 文件做临时 tsconfig 的 `npx tsc --noEmit`（`skipLibCheck: true`、包含 `types/global.d.ts` 与 `src/pages/mine/index.tsx`、`src/utils/auth-storage.ts`、`src/services/auth.ts`、`src/utils/format.ts`），Expected: 无类型错误。

- [ ] **Step 7: 提交**

```bash
git add src/utils/format.ts src/utils/format.test.ts scripts/generate-tabbar-icons.mjs src/assets src/app.config.ts src/pages/mine
git commit -m "feat: add mine page with wechat login and profile editing"
```

---

### Task 4: README 与最终验证

**Files:**
- Modify: `README.md`

**Interfaces:**
- Consumes: Task 1–3 的全部改动
- Produces: 小程序端登录与「我的」页文档

- [ ] **Step 1: 更新 `README.md`**

在现有内容基础上补充：

- 功能说明：「我的」tab：微信登录（`wx.login` code 换 token，本地存储 key `inkstack_token`）、更换头像（`chooseAvatar` + `POST /api/v1/me/avatar`）、保存昵称（`nickname` 输入 + `PATCH /api/v1/me`）、授权手机号（`getPhoneNumber` + `POST /api/v1/me/phone`，需企业主体，绑定后不可自助修改）、退出登录、注销账号（`DELETE /api/v1/me`，二次确认）。
- 依赖的后端环境变量：`WECHAT_APP_ID`、`WECHAT_APP_SECRET`、`WECHAT_TOKEN_SECRET`（可选，未配置用 `AUTH_SECRET`）；本地联调需在主仓库 `.env.local` 配置 `WECHAT_APP_SECRET` 并在微信开发者工具用真实 AppID 调试登录/手机号能力。
- Token 失效（401）时页面自动清除本地 token 回到未登录态。
- 微信后台前置：除 request 合法域名外，还需把 `www.inkstack.online` 配置为 **uploadFile 合法域名**（`Taro.uploadFile` 上传头像用）；并在「用户隐私保护指引」中声明头像（chooseAvatar）、昵称输入、手机号信息，首次调用这些隐私接口时会弹出微信官方隐私授权弹窗。

- [ ] **Step 2: 运行全部自动化检查**

Run: `npm test`
Expected: 全部测试通过。

Run: `npm run build:weapp`
Expected: 构建成功。

Run: `npm run smoke:runtime`
Expected: `APP_LOADED_OK`。

- [ ] **Step 3: 提交**

```bash
git add README.md
git commit -m "docs: document wechat login and mine page in mini program readme"
```
