# 小程序订阅消息（评论回复通知）设计文档（P2 模块 H）

日期：2026-12-28
项目：fullstack-blog（主仓库，Next.js + Prisma）+ inkstack-miniprogram（小程序独立仓库，Taro）

## 1. 背景与意图

用户在小程序评论 / 回复后，希望被回复时收到微信订阅消息。本轮只做**评论被回复通知**：创建回复成功且父评论作者是另一位已绑定微信 openid 的用户时，通过微信 `subscribeMessage.send` 发送一条一次性订阅消息（点击打开对应文章详情页）。模板 ID 通过环境变量配置，未配置时静默跳过；新文章发布通知不在本轮范围（一次性订阅需要记录每个用户的订阅额度，后续单独评估）。

## 2. 范围

### 目标

- 主仓库：
  - `src/lib/wechat.ts` 新增 `sendSubscribeMessage`（access_token、40001 重试一次）
  - 新增 `src/lib/notify.ts`：`notifyCommentReply` 封装触发条件、模板数据构造（截断 / 时间格式 / 页面路径）与发送，内部吞掉所有错误只打日志
  - `POST /api/v1/posts/[slug]/comments` 创建回复成功后异步触发 `notifyCommentReply`（不阻塞响应，失败不影响评论成功）
  - `.env.example`、`README.md` 补充订阅消息环境变量与模板配置说明、单测
- 小程序：
  - 环境变量 `TARO_APP_SUBSCRIBE_TEMPLATE_REPLY`（`.env.development` / `.env.production` 占位，留空时不请求订阅）
  - `src/utils/subscribe.ts`：`requestReplySubscription(): Promise<"accept" | "reject" | "none">`
  - 「我的」页已登录菜单增加「订阅回复通知」行（主动订阅 / 重新订阅入口）
  - 评论区提交评论 / 回复时顺带触发 `requestReplySubscription()`（不阻塞提交）
  - README 与单测

### 非目标

- 不做新文章发布通知、长期订阅、订阅额度记录表
- 不做通知开关持久化 / 通知中心
- 不做网站端通知
- 不自动创建微信模板（由管理员在微信公众平台配置并填入环境变量）

### 反目标

- 通知发送失败 / 抛错不得影响评论创建接口的响应与状态码
- 不得阻塞评论创建响应等待微信接口
- 日志不得输出 secret / access_token / openid / 评论正文

## 3. 约束与前提

1. **微信订阅消息发送接口**：`POST https://api.weixin.qq.com/cgi-bin/message/subscribe/send?access_token=<token>`，JSON `{ touser: openid, template_id, page, data, miniprogram_state }`；`errcode === 0` 成功；`errcode === 40001` 清 token 缓存重试一次；其它非 0（含 `43101` 用户未订阅）视为失败。
2. **`sendSubscribeMessage`**（`src/lib/wechat.ts`）：
   ```ts
   export type SubscribeMessageData = Record<string, { value: string }>;
   export type SendSubscribeMessageResult = { ok: true } | { ok: false; error: string };
   export async function sendSubscribeMessage(
     input: { openid: string; templateId: string; page: string; data: SubscribeMessageData; miniprogramState?: string },
     fetchImpl?: typeof fetch,
   ): Promise<SendSubscribeMessageResult>;
   ```
   - 未配置微信凭据 / `openid` 为空 / `templateId` 为空 / `getAccessToken` 为 null / 网络或 HTTP 异常 / 解析失败 / 非 0 errcode → `{ ok: false, error: "发送订阅消息失败" }`（仅打不含敏感信息的日志）。`miniprogramState` 取参数或 `process.env.WECHAT_SUBSCRIBE_MINIPROGRAM_STATE`，最终缺省 `"formal"`。
3. **通知封装 `src/lib/notify.ts`**：
   ```ts
   export async function notifyCommentReply(input: {
     parentId: string;
     replierId: string;
     postId: string;
     slug: string;
     content: string;
   }): Promise<void>;
   ```
   流程（整体 `try/catch`，任何异常只 `console.error` 不抛出）：
   1. `templateId = (process.env.WECHAT_SUBSCRIBE_TEMPLATE_REPLY ?? "").trim()`；为空直接 return（不查库不发送）。
   2. 查父评论作者：`db.comment.findUnique({ where: { id: parentId }, select: { authorId: true, author: { select: { wechatOpenId: true } } } })`；不存在、`authorId === replierId`、`wechatOpenId` 为空 → return。
   3. 查文章标题：`db.post.findUnique({ where: { id: postId }, select: { title: true } })`；为空 → return。
   4. 构造数据（`buildReplyTemplateData`，可导出便于测试）：
      - `thing1.value = truncate(title, 20)`：文章标题，按字符截断，超过 20 字符取前 19 字符 + `…`；
      - `thing2.value = truncate(content, 20)`：回复内容，同规则；
      - `time3.value = formatDateTime(new Date())`：`YYYY-MM-DD HH:mm`（本地时区，`getFullYear/getMonth/getDate/getHours/getMinutes` 补零拼接）。
   5. `page = \`pages/post/index?slug=${encodeURIComponent(slug)}\``；调 `sendSubscribeMessage({ openid, templateId, page, data })`；`!result.ok` 时 `console.error("Failed to send subscribe message:", result.error)`。
4. **评论路由接入**（`src/app/api/v1/posts/[slug]/comments/route.ts`）：创建回复成功（`parentId` 存在）后，在返回响应前触发：
   ```ts
   void notifyCommentReply({
     parentId,
     replierId: user.id,
     postId,
     slug: parsed.data,
     content,
   }).catch((error) => console.error("Failed to notify comment reply:", error));
   ```
   （`notifyCommentReply` 自身已 catch，`.catch` 为防御；不 await，评论响应不等待通知。）
5. **小程序订阅工具 `src/utils/subscribe.ts`**：
   ```ts
   export type ReplySubscriptionResult = "accept" | "reject" | "none";
   export async function requestReplySubscription(): Promise<ReplySubscriptionResult>;
   ```
   - 每次调用时读取 `(process.env.TARO_APP_SUBSCRIBE_TEMPLATE_REPLY ?? "").trim()`；为空返回 `"none"`（不调用微信接口）。
   - `Taro.requestSubscribeMessage({ tmplIds: [id] })` 返回中该 templateId 对应值为 `"accept"` → `"accept"`；其它（`reject` / `ban` / `filter`）→ `"reject"`；调用抛异常 → `"none"`。
6. **小程序界面**：
   - 「我的」页已登录菜单卡片增加「订阅回复通知」行（放在「关于与协议」之后、「退出登录」之前），点击调用 `requestReplySubscription()`：`accept` → toast「已开启回复通知」；`reject` → toast「已取消订阅」；`none` → toast「暂未配置回复通知」。
   - `CommentSection` 的 `handleSubmit` 在通过登录与空内容校验后、调用 `createComment` 之前执行 `void requestReplySubscription();`（在用户点击手势内触发，不等待结果、不影响评论提交）。
7. **环境变量与文档**：
   - 主仓库 `.env.example` 增加 `WECHAT_SUBSCRIBE_TEMPLATE_REPLY`（可选）与 `WECHAT_SUBSCRIBE_MINIPROGRAM_STATE`（可选，`developer` / `trial` / `formal`，默认 `formal`）。
   - 小程序 `.env.development` / `.env.production` 增加 `TARO_APP_SUBSCRIBE_TEMPLATE_REPLY=`（占位留空）。
   - 两个 README 说明：在微信公众平台「订阅消息」选择 / 创建一次性模板（建议字段：`thing1` 评论内容、`thing2` 回复内容、`time3` 时间；字段键不同则调整 `src/lib/notify.ts` 的 `buildReplyTemplateData`），把模板 ID 同时填入主仓库 `WECHAT_SUBSCRIBE_TEMPLATE_REPLY` 与小程序 `TARO_APP_SUBSCRIBE_TEMPLATE_REPLY`；开发 / 体验版联调时设置 `WECHAT_SUBSCRIBE_MINIPROGRAM_STATE=developer` 或 `trial`。
8. **测试**：主仓库 `wechat.test.ts` 增加 `sendSubscribeMessage` 用例、新增 `notify.test.ts`、`comment-routes.test.ts` 增加通知触发断言；小程序新增 `subscribe.test.ts`。

## 4. 方案取舍

- **只做评论回复通知（已确认）**：一对一直达、一次性订阅即可；未选新文章广播（需订阅额度记录表）。
- **异步 fire-and-forget 发送（已选）**：不阻塞、不影响评论创建结果；未选 await 发送（增加响应延迟与失败面）。
- **通知逻辑集中在 `src/lib/notify.ts`（已选）**：条件、截断、模板数据、页面路径可单测；route 仅负责调用。
- **模板字段固定为 `thing1/thing2/time3` 并在 README 说明需与微信后台模板对齐（已选）**：未选后台可配置字段映射（复杂，无界面）。
- **小程序两个触发点：「我的」页订阅行 + 评论提交时顺带请求（已选）**：菜单给主动订阅入口，提交评论时提示用户订阅一次。

## 5. 验证

主仓库：

- `npm test`：`sendSubscribeMessage`（成功 payload / URL / miniprogramState 默认与显式传入、40001 重试一次、43101 或其它非 0 `ok:false`、缺凭据 / 空 openid / 空 templateId / 网络异常 `ok:false`）；`notifyCommentReply`（未配置模板不查库不发送、父评论不存在 / 自己回复自己 / 作者无 openid / 文章不存在不发送、成功发送且 `thing1` / `thing2` 截断 ≤20 字、`time3` 匹配 `YYYY-MM-DD HH:mm`、page 带 slug、发送失败只打日志不抛出）；评论路由（顶级评论不触发通知、回复触发 `notifyCommentReply` 参数正确、通知函数抛错 / 拒绝不影响 200 响应）；`npx tsc --noEmit`、`npm run build` 通过。
- curl 冒烟：带 token 回复他人评论返回 200（未配置模板时无通知）；响应时间不受通知影响。

小程序：

- `npm test`（新增 `subscribe.test.ts`：未配置模板返回 `none` 且不调用微信接口；accept / reject / ban 映射；抛异常返回 `none`）、`npm run build:weapp`、`npm run smoke:runtime` 通过。
- 微信开发者工具 / 真机人工验证：配置模板 ID 后，点「我的 → 订阅回复通知」弹出微信订阅授权并提示结果；提交评论 / 回复时弹出订阅请求且评论正常提交；另一用户回复后，父评论作者收到订阅消息并能点开文章（需 `WECHAT_SUBSCRIBE_MINIPROGRAM_STATE` 与线上 / 体验版一致）。

## 6. 留给实现者的决定

- 截断函数实现细节（省略号、按 code point 还是 UTF-16 长度）与日志文案。
- 订阅提示 toast 文案与菜单行顺序。
- README 说明结构。
