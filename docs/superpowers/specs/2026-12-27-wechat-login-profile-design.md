# 微信小程序登录与「我的资料」设计文档

日期：2026-12-27
项目：fullstack-blog（主仓库，Next.js + Prisma + Auth.js）+ inkstack-miniprogram（小程序独立仓库，Taro）

## 1. 背景与意图

小程序已上线只读浏览功能。现在接入**微信登录**，保存 `openid`、昵称、头像、手机号，先完成登录流程和「我的资料」页；同时把登录态与后端鉴权做成**可复用的 Bearer Token 基础**，为后续评论 / 点赞 / 收藏等需要身份的功能做准备。小程序为**企业主体**，可使用手机号快速验证能力（按次收费）。

## 2. 范围

### 目标

- 主仓库：`User` 表扩展微信身份字段（`wechatOpenId`、`wechatUnionId`、`phone`，`email` 改为可空）；Bearer JWT 签发与校验；微信登录接口；当前用户 / 更新昵称 / 上传头像 / 绑定手机号接口；既有代码对空 `email` 的适配；文档与环境变量模板。
- 小程序：请求层支持 Bearer Token 与写请求/上传；「我的」tab 页（未登录 / 已登录状态，头像、昵称、手机号的展示与授权保存，退出登录）。

### 非目标

- 不实现小程序端评论 / 点赞 / 收藏的接口与页面（本次只准备鉴权基础）。
- 不做网站端微信扫码登录；不改 Auth.js 的 GitHub / 邮箱密码登录流程与 `src/proxy.ts`。
- 不持久化微信 `session_key`；不接入除手机号外的其他隐私接口；不做消息订阅。
- 不做手机号换绑/解绑的后台管理界面（手机号绑定后不可自助修改，管理员解绑暂不提供）。

### 反目标

- AppSecret 不得出现在小程序代码或仓库中（只在 Vercel 环境变量）。
- 不破坏现有网站登录、后台管理与已有用户数据（迁移全部向后兼容）。

## 3. 约束与前提

1. **微信规则**：`wx.login()` 的 `code` → 服务端 `jscode2session` 换 `openid`（有开放平台时带 `unionid`）；昵称用 `<input type="nickname">` 由用户确认；头像用 `<button open-type="chooseAvatar">` 得临时文件路径后上传；手机号用 `<button open-type="getPhoneNumber">` 得 `code` → 服务端 `getuserphonenumber`（需要企业主体）。
2. **环境变量**：`WECHAT_APP_ID`、`WECHAT_APP_SECRET` 只在主仓库服务端使用；JWT 签名密钥 `WECHAT_TOKEN_SECRET`，未配置时回退 `AUTH_SECRET`。小程序 AppID 为 `wx6ae30972f6418608`（已在 `project.config.json`）。
3. **数据库**：`User.email` 目前是必填唯一，微信用户没有邮箱 → 迁移为可空唯一（`String? @unique`），并新增可空唯一字段；迁移需兼容已有数据（无数据损失）。
4. **头像存储**：复用 Vercel Blob 与 `src/lib/storage.ts` 的 `ALLOWED_IMAGE_TYPES`（jpg/png/webp/gif）与 `MAX_UPLOAD_SIZE`（4MB），前缀 `avatars/`；返回的 Blob URL 会在 API 序列化时经现有 `normalizeImageUrl` 改写为 `/api/v1/images?url=...` 同域代理地址。
5. **依赖**：主仓库显式添加 `jose`（当前仅作为 next-auth 的传递依赖存在，版本 6.3.1，`^6.3.1`）用于 JWT 签发/校验；微信 HTTP 调用用原生 `fetch`，不引入 SDK。
6. **测试**：沿用 vitest；微信接口调用通过可注入的 `fetch` 实现做单测；本轮不改变两仓库既有的构建与部署方式（Vercel 的 `prisma migrate deploy` 会应用新迁移）。
7. **既有代码适配**：`email` 变可空后需要修正类型/显示空值处（至少包括 `src/components/settings/ProfileForm.tsx` 的 `email: string`、`src/app/admin/comments/page.tsx` 的 `authorEmail`、`src/components/admin/UserManager.tsx` 的首字母 `charAt` 与删除确认文案、`src/app/actions/user.ts` 审计日志中的 `${target.email}`）；以 `npx tsc --noEmit` 报错为准逐一做空值适配，不改业务逻辑。
8. **微信后台与隐私前置**：`wx.uploadFile`（头像上传）需要把 `www.inkstack.online` 同时配置为 **uploadFile 合法域名**（此前仅配置了 request 合法域名）；`chooseAvatar` / `nickname` 输入 / `getPhoneNumber` 属于隐私接口，需在微信后台「用户隐私保护指引」中声明对应信息类型。授权交互依赖微信官方隐私授权弹窗（声明指引后由微信自动弹出），**不做自定义隐私弹窗 UI**，在开发者工具/真机验证首次调用会弹出官方授权。
9. **账号注销与手机号策略**：本次实现账号注销（`DELETE /api/v1/me`，微信审核与个人信息保护要求）；手机号绑定后不可自助修改（已绑定时接口返回 400 `已绑定手机号`，不调用按次计费的微信接口；换绑待后续）。
10. **旧头像清理**：当 `User.image` 是受管 Vercel Blob 地址（`https://*.public.blob.vercel-storage.com/...`）时，更换头像或注销账号后尽力而为地调用 `@vercel/blob` 的 `del` 删除旧图（失败只打日志，不阻塞主流程）；非 Blob 地址（相对路径、GitHub 头像等）不删除。

## 4. 方案取舍

- **微信身份存储**：在 `User` 上加 `wechatOpenId` / `wechatUnionId` / `phone` 并让 `email` 可空（已选）。微信用户即普通 `User`，后续评论 `Comment.authorId`、点赞 `Like.userId`、收藏 `Bookmark.userId` 外键直接可用。未选 Auth.js `Account` 表方案：`email` 仍需改可空，手机号无处存放，多一层间接。
- **登录态**：主仓库签发 JWT Bearer（已选，30 天有效，`Authorization: Bearer <token>`，小程序存本地存储）。未选数据库不透明 token（多一张表、每次请求查库）；排除 Auth.js Cookie 会话（小程序不适合 Cookie/CSRF 流程）。
- **我的页**：tabBar 新增第三个「我的」tab（已选），登录、资料展示与编辑（昵称/头像/手机号）、退出都在同页完成，不另开编辑页。
- **信息获取方式**：由微信规则决定（见第 3 节约束 1）。

## 5. 数据模型与迁移

`User` 模型新增 / 修改：

```prisma
wechatOpenId  String? @unique
wechatUnionId String? @unique
phone         String? @unique
email         String? @unique   // 由 String @unique 改为可空
```

- 迁移名建议 `add_wechat_identity_fields`，通过 `npx prisma migrate dev --name add_wechat_identity_fields` 生成并提交。
- 登录创建用户时处理并发：先按 `wechatOpenId` 查找，不存在则创建；若触发唯一约束冲突（Prisma `P2002`）则先按 `wechatOpenId` 重新查询，仍为空且本次返回了 `unionid` 时再按 `wechatUnionId` 查询（同一开放平台多应用场景），都找不到才返回 500。当前只有一个小程序，按 `openid` 查找即可满足正常流程。
- 已有网站用户字段（`name` / `image`）作为昵称与头像存储字段；`bio` / `website` / `github` 不改。
- 空 `email` 适配清单见第 3 节约束 7；显示文案用 `"未绑定邮箱"` 或 `"—"`，首字母 fallback 用 `"?"`。

## 6. 服务端鉴权与微信客户端

### 6.1 Bearer JWT

- `src/lib/api/tokens.ts`：
  - `export async function signUserToken(userId: string): Promise<string>`：`jose` `SignJWT({ via: "wechat" })`，`sub = userId`，`exp = 30d`，HS256，密钥 `WECHAT_TOKEN_SECRET ?? AUTH_SECRET`（缺少密钥时抛错）。
  - `export async function verifyUserToken(token: string): Promise<{ userId: string } | null>`：校验签名与过期，失败返回 `null`。
- `src/lib/api/client-auth.ts`（或并入 `auth.ts`）：
  - `export async function getApiUser(request: Request): Promise<AuthenticatedUser | null>`：读取 `Authorization: Bearer <token>`，校验 token 后按 `userId` 查 `User`（`id`、`name`、`image`、`phone`、`role`），用户不存在或 token 无效返回 `null`。
  - `export function unauthorizedResponse(): Response` → `Response.json({ error: "请先登录" }, { status: 401 })`。
  - 后续评论/点赞/收藏接口直接复用 `getApiUser`。

### 6.2 微信服务端封装

`src/lib/wechat.ts`（所有函数接受可选 `fetchImpl: typeof fetch = fetch` 便于测试）：

- `exchangeCodeForSession(code: string): Promise<{ ok: true; openid: string; unionid: string | null } | { ok: false; error: string }>`
  - GET `https://api.weixin.qq.com/sns/jscode2session?appid=<WECHAT_APP_ID>&secret=<WECHAT_APP_SECRET>&js_code=<code>&grant_type=authorization_code`。
  - `errcode` 非 0 或缺少 `openid` → 返回 `{ ok: false, error: "微信登录失败，请重试" }`，仅记录 errcode/errmsg 日志（不得输出 secret / session_key）。
  - 环境变量缺失 → `{ ok: false, error: "未配置微信小程序凭据" }`。
- `getAccessToken(fetchImpl?): Promise<string | null>`
  - POST `https://api.weixin.qq.com/cgi-bin/stable_token`，JSON `{ grant_type: "client_credential", appid, secret }`（稳定版 token，不影响其他服务）；模块级缓存 `{ token, expiresAt }`，提前 5 分钟视为过期；失败返回 `null`。
- `getPhoneNumber(code: string, fetchImpl?): Promise<{ ok: true; phone: string } | { ok: false; error: string }>`
  - POST `https://api.weixin.qq.com/wxa/business/getuserphonenumber?access_token=<token>`，JSON `{ code }`；取 `phone_info.purePhoneNumber`（缺失时用 `phone_info.phoneNumber`）。
  - `errcode` 为 40001（access_token 失效）时清除缓存重试一次；其余错误返回 `{ ok: false, error: "获取手机号失败，请重试" }`。
- `session_key` 不保存、不返回。

### 6.3 用户序列化

- `export type ApiUser = { id: string; name: string | null; image: string | null; phone: string | null; role: Role }`
- `serializeUser(user, { baseUrl })` 加到 `src/lib/api/serialize.ts`：`image` 经 `normalizeImageUrl(user.image, baseUrl)`；不返回 `wechatOpenId` / `email`。

## 7. HTTP 接口（主仓库，`/api/v1`）

统一约定沿用现状：成功 `{ data }`、失败 `{ error }`；新增需登录接口校验 `Authorization: Bearer <token>`，未登录 / token 无效返回 401 `{ error: "请先登录" }`。

### 7.1 `POST /api/v1/auth/wechat/login`

- Body：`{ code }`（zod：非空字符串，长度 ≤ 128）；非法 → 400。
- 流程：`exchangeCodeForSession(code)` 失败 → 502 `{ error }`；按 `wechatOpenId` 查 `User`，不存在则创建（`wechatOpenId`、`wechatUnionId`、`email: null`、`name: null`、`image: null`），存在则补充 `wechatUnionId`（新值非空时）；签发 token。
- 记录审计日志（`action: "auth.login"`，`detail: "通过微信小程序登录"`，`target: userId`），失败只打日志不影响响应。
- 响应：`{ data: { token, user: ApiUser, isNew: boolean } }`。

### 7.2 `GET /api/v1/me`

- 需 Bearer；返回 `{ data: ApiUser }`；未登录 401。

### 7.3 `PATCH /api/v1/me`

- 需 Bearer；Body `{ name }`（zod：trim 后 1–50 字符）；更新 `User.name`，返回 `{ data: ApiUser }`；400 / 401。

### 7.3.1 `DELETE /api/v1/me`

- 需 Bearer；未登录 401。
- 若该用户存在关联文章或评论（`db.post.count({ where: { authorId } })` 或 `db.comment.count({ where: { authorId } })` 大于 0）→ 400 `{ error: "存在文章或评论，暂不支持自助注销，请联系管理员" }`，不删除任何数据。
- 否则：若 `User.image` 为受管 Blob 地址且 Blob 已配置，尽力而为 `del(image)`（失败仅打日志）；随后 `db.user.delete({ where: { id } })`（`Account` / `Session` / `Like` / `Bookmark` 由数据库级联删除）。
- 成功返回 `{ data: { deleted: true } }`；意外异常 → 500 `{ error: "注销失败，请稍后重试" }`。

### 7.4 `POST /api/v1/me/avatar`

- 需 Bearer；`multipart/form-data`，字段名 `file`。
- 校验：Blob 未配置 → 500 `{ error: NOT_CONFIGURED_ERROR }`；非文件或空文件 → 400 `"请选择要上传的图片"`；大小 > `MAX_UPLOAD_SIZE` → 400 `"图片大小不能超过 4MB"`；类型不在 `ALLOWED_IMAGE_TYPES` → 400 `"仅支持 JPG、PNG、WebP、GIF 格式的图片"`。
- 上传：`put(\`avatars/\${Date.now()}-\${randomBytes(4).toString("hex")}.\${ext}\`, Buffer.from(await file.arrayBuffer()), { access: "public", contentType: file.type, addRandomSuffix: false })`；更新 `User.image = blob.url`；若旧 `image` 为受管 Blob 地址且与新地址不同，尽力而为 `del(旧地址)`（失败仅打日志）；返回 `{ data: ApiUser }`；上传异常 → 502 `"上传失败,请稍后重试"`。

### 7.5 `POST /api/v1/me/phone`

- 需 Bearer；**用户已有 `phone` 时直接返回 400 `{ error: "已绑定手机号" }`，不调用微信接口**（避免重复计费与意外覆盖；换绑/管理员解绑不在本次范围）。
- Body `{ code }`（zod 非空 ≤ 128）。
- 调 `getPhoneNumber(code)`；失败 → 502 `{ error }`。
- 该手机号已被其他用户占用（查询或唯一约束冲突 P2002）→ 400 `"该手机号已绑定其他账号"`。
- 成功更新 `User.phone`，返回 `{ data: ApiUser }`。

### 7.6 环境变量与文档

- `.env.example` 增加：`WECHAT_APP_ID`、`WECHAT_APP_SECRET`、`WECHAT_TOKEN_SECRET`（可选，未设置时用 `AUTH_SECRET`）。
- `README.md` 增加微信小程序登录相关说明（接口、环境变量、企业主体手机号前提）。

## 8. 小程序端（inkstack-miniprogram）

### 8.1 请求层与登录态

- `src/utils/auth-storage.ts`：`getStoredToken()` / `setStoredToken(token)` / `clearStoredToken()`，使用 `Taro.getStorageSync/setStorageSync/removeStorageSync`，key 为 `inkstack_token`。
- `src/services/request.ts`：
  - 现有 GET `request<T>(path, params?, baseUrl?)` 保持兼容；有 token 时在 `Taro.request` 的 `header` 中带 `Authorization: Bearer <token>`。
  - 新增 `requestJson<T>(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown, baseUrl?: string): Promise<T>`（`header: { "Content-Type": "application/json", Authorization? }`），错误解析与 `ApiError` 规则与 GET 一致。
  - 新增 `uploadFile<T>(path: string, filePath: string, baseUrl?: string): Promise<T>`：`Taro.uploadFile({ url, filePath, name: "file", header: { Authorization } })`，解析 `res.data` JSON（字符串）并按状态码/`{ error }` 抛 `ApiError`。
  - 401 由调用方处理：捕获 `ApiError.status === 401` 时清除 token 并回到未登录状态。
- `src/services/auth.ts`：`loginWithWechatCode(code)`、`fetchMe()`、`updateMyName(name)`、`uploadMyAvatar(filePath)`、`bindMyPhone(code)`（返回解包后的 `data`）与 `deleteMyAccount()`（`DELETE /api/v1/me`，校验 `data.deleted === true`）。

### 8.2 「我的」页面与 tabBar

- `src/app.config.ts` tabBar 增加第三项：`pages/mine/index`（文字「我的」）并生成 `src/assets/tab-mine.png` / `tab-mine-active.png`（沿用图标生成脚本，新增人物轮廓图标）。
- `src/pages/mine/index.tsx` + `index.config.ts`（`navigationBarTitleText: "我的"`）+ `index.scss`：
  - 进入页面：读取本地 token，无 token → 未登录态；有 token → 调 `fetchMe()`，401 则清除 token 显示未登录态，网络错误显示提示与重试。
  - 未登录态：说明文案 + 「微信登录」按钮 → `Taro.login()` 取 `code` → `loginWithWechatCode(code)` → 保存 token → 展示已登录资料；失败 `Taro.showToast`。
  - 已登录态：头像（`resolveImageUrl(user.image)`，空则占位）+ `<Button open-type="chooseAvatar">` 更换头像（`onChooseAvatar` 的 `e.detail.avatarUrl` → `uploadMyAvatar` → 更新用户）；昵称显示 + `<Input type="nickname">` 与「保存昵称」按钮（trim 非空后 `updateMyName`）；手机号：未绑定显示 `<Button open-type="getPhoneNumber">`（`onGetPhoneNumber` 取 `e.detail.code` → `bindMyPhone`，用户拒绝时 `code` 为空不请求并提示），已绑定只显示脱敏号码（如 `138****0000`，不提供自助换绑）；「退出登录」按钮（清除 token 与本地用户状态）；「注销账号」按钮（`Taro.showModal` 二次确认后调 `deleteMyAccount()`，成功后清除 token 回到未登录态并提示）。
  - 所有接口失败用 `Taro.showToast({ icon: "none" })` 展示 `ApiError.message`。
- `src/types/api.ts` 新增 `ApiUser` 与 `ApiLoginResult = { token: string; user: ApiUser; isNew: boolean }`。

## 9. 验证

主仓库：

- `npm test`：新增 tokens / wechat 封装 / 鉴权 / 路由（login、me、name、avatar、phone 的成功与错误分支）单测；微信与 Blob 调用用注入的 stub。
- `npx tsc --noEmit`（含空 email 适配）与 `npm run build` 通过。
- curl 冒烟：无 token 调 `/api/v1/me` → 401；无效 token → 401；`POST /api/v1/auth/wechat/login` 缺 code → 400；未配置 `WECHAT_APP_SECRET` 时 → 502 `"未配置微信小程序凭据"`；已绑定用户再次 `POST /api/v1/me/phone` → 400 `"已绑定手机号"`（不调用微信）。
- 后台 `/admin/users`、评论管理、设置页在存在无邮箱用户时正常渲染。

小程序：

- `npm test`（新增请求层 token / POST / 401 用例与 auth service 用例）、`npm run build:weapp`、`npm run smoke:runtime` 通过。
- 微信开发者工具人工验证（需真实 AppID + 服务端配置 `WECHAT_APP_SECRET`，并在微信后台配置 request 与 uploadFile 合法域名、声明用户隐私保护指引）：登录按钮 → 保存 token → 刷新页面仍为已登录；首次调用隐私接口弹出微信官方隐私授权；更换头像上传后可见；昵称保存后刷新仍在；手机号授权保存（企业主体，工具/真机）且再次绑定被拒绝；注销账号二次确认后账号删除并回到未登录态；退出登录回到未登录态；清掉本地 token 后调 `/me` 401 自动回到未登录态；tabBar 出现「我的」图标。

## 10. 留给实现者的决定

- 模块文件命名与拆分（tokens 与 client-auth 是否合并、wechat 内部辅助函数结构）、zod 错误文案细节。
- access_token 内存缓存的具体实现（提前过期窗口、失败清空策略）。
- 移动端页面样式、加载骨架、手机号脱敏格式细节。
- 头像上传文件名生成与 Blob 路径细节。
- 微信登录审计日志的具体字段（建议按 7.1 实现，失败忽略）。
- P2002 唯一约束冲突的重试/返回策略实现细节。
