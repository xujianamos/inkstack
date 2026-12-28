# 小程序评论、回复与微信内容安全设计文档

日期：2026-12-28
项目：fullstack-blog（主仓库，Next.js + Prisma + Auth.js）+ inkstack-miniprogram（小程序独立仓库，Taro）

## 1. 背景与意图

小程序的点赞、收藏与「我的收藏」已完成。评论是「登录后互动闭环」的最后一块：让登录用户在文章详情页查看评论、发表评论、回复一级评论、删除自己的评论；同时按微信小程序审核要求接入**文本内容安全检测（`msgSecCheck`）**，覆盖评论正文与昵称修改。复用网站端已有的 `Comment` 表（嵌套、`approved` 字段、默认通过审核），与网站数据互通。

## 2. 范围

### 目标

- 主仓库：
  - `src/lib/wechat.ts` 新增 `msgSecCheck`（微信文本内容安全 v2，支持 token 失效重试）
  - `getApiUser` 返回 `wechatOpenId`（供内容安全接口传 openid）
  - 新增 `GET /api/v1/posts/[slug]/comments`（公开；Bearer 可选，用于计算 `canDelete`）
  - 新增 `POST /api/v1/posts/[slug]/comments`（需 Bearer；发表评论或回复一级评论；先过 `msgSecCheck`）
  - 新增 `DELETE /api/v1/comments/[id]`（需 Bearer；仅作者本人；顶级评论连同直接回复一起删除）
  - `PATCH /api/v1/me` 修改昵称前调用 `msgSecCheck`（scene 1）
  - 文档（README）与单测
- 小程序：
  - 文章详情页新增评论区组件：评论列表（顶级评论 + 回复）、发表评论、回复顶级评论、删除自己的评论（二次确认）、未登录引导到「我的」tab、加载 / 空 / 错误状态
  - 接口层（`fetchComments` / `createComment` / `deleteComment`）与类型、测试
  - README 更新

### 非目标

- 不做头像 `mediaCheckAsync` 异步图片检测（后续单独评估）
- 不改网站端评论 Server Action、评论页面与管理后台审核逻辑
- 不做先审后发队列、评论举报、评论点赞、@ 提及、图片评论、评论分页
- 不做多级嵌套回复（只支持回复顶级评论，与网站端只展示一层回复一致）
- 不做「我的评论」列表（属于模块 B）

### 反目标

- 不新增数据库迁移（复用 `Comment` 表）
- 不把评论数据放进 `"use cache"`；Route Handler 不调用 `updateTag`
- 不改变现有 `/api/v1/me` 除昵称安全检测外的任何行为
- 不在小程序端解析评论中的 HTML（正文按纯文本渲染）

## 3. 约束与前提

1. **数据模型**：复用 `Comment`（`id/content/authorId/postId/parentId/approved/createdAt/updatedAt`），`approved` 默认 `true`（沿用网站端「先发后审，管理员可隐藏」）。`Comment` 自关联没有 `onDelete: Cascade`，删除顶级评论必须在事务内先删直接回复再删自身。
2. **内容安全接口**：`POST https://api.weixin.qq.com/wxa/msg_sec_check?access_token=<token>`，JSON `{ content, version: 2, scene, openid }`；`scene`：1 = 资料、2 = 评论（本设计只用 1 和 2）。响应 `result.suggest`：`pass` 通过；`risky` / `review` 拒绝；旧版 `errcode === 87014` 也视为拒绝。`errcode === 40001`（access_token 失效）清缓存重试一次（与 `getPhoneNumber` 相同）。
3. **失败策略（fail closed）**：缺少微信凭据、获取 access_token 失败、HTTP / 解析错误、非 0 errcode、缺少 `result` 对象都视为**检测服务不可用**，拒绝本次发布并提示稍后重试；openid 为空同样按服务不可用处理。避免微信接口异常时绕过审核。
4. **错误文案**：
   - 评论未通过：400 `{ error: "评论内容未通过安全检测，请修改后重试" }`
   - 昵称未通过：400 `{ error: "昵称未通过安全检测，请修改后重试" }`
   - 检测服务不可用：502 `{ error: "内容安全检测失败，请稍后重试" }`
5. **评论校验**：`content` trim 后 1–5000 字符，否则 400 `"评论内容不能为空"` / `"评论不能超过 5000 字符"`；`parentId` 可选。父评论必须存在、属于同一篇文章、`approved: true` 且为顶级评论（`parentId === null`），否则 400 `"父评论不存在"`；父评论本身是回复时 400 `"只能回复一级评论"`。
6. **鉴权与权限**：沿用 `Authorization: Bearer <token>`（`getApiUser` / `unauthorizedResponse()`，未登录 401 `"请先登录"`）。GET 评论的 Bearer 为可选：无效 / 过期 token 按未登录处理（不返回 401）。`canDelete` 仅当 token 用户就是该评论作者时为 `true`。删除他人评论 403 `"无权删除该评论"`，评论不存在 404 `"评论不存在"`。
7. **slug 与文章校验**：slug 经 `parsePostSlug`（400 `"无效的文章标识"`）；只允许已发布文章，不存在或未发布 404 `"文章不存在"`（复用 `findPublishedPostIdBySlug`）。
8. **响应约定**：成功 `{ data }`，失败 `{ error }`；作者头像经 `normalizeImageUrl(image, NEXT_PUBLIC_APP_URL)` 归一化为同域代理地址。评论列表按 `createdAt` 升序（与网站端一致）。
9. **缓存**：评论接口实时查询数据库，不走 `"use cache"`；网站端 `getPostBySlug` 用请求级 React `cache()`，因此写操作无需失效缓存。
10. **小程序端**：评论正文用 `<Text>` 渲染；未登录点「回复」或提交评论时弹窗引导 `Taro.switchTab({ url: "/pages/mine/index" })`；遇到 401 清除本地 token（`clearStoredToken()`）并提示「登录已失效，请重新登录」；发表 / 删除失败用 `Taro.showToast` 展示服务端 `ApiError.message`。

## 4. 方案取舍

- **`canDelete` 由服务端计算（已选）**：GET 评论接口可选校验 Bearer，返回每条评论的 `canDelete`。未选小程序保存用户 id 再比较：需要扩展登录本地存储并多一次 `/api/v1/me` 请求，且权限判断不该依赖客户端。
- **只允许回复顶级评论、深度 1（已选）**：与网站端详情只查询「顶级评论 + 直接回复」的结构一致，避免回复的回复在列表里看不到。未选任意深度嵌套（展示与数据一致性更复杂，收益低）。
- **内容安全 fail closed（已选）**：检测服务不可用时拒绝发布并提示稍后重试。未选 fail open：微信审核风险高。
- **顶级评论连带直接回复一起删除（已选）**：与网站端后台 `deleteCommentAdmin` 行为一致，事务内先删回复再删评论。未选「有回复禁止删除」：体验差；未选把回复提升为顶级评论：语义混乱。
- **评论列表不分页（已选）**：个人博客评论量小，一次返回整棵一级评论树，简化小程序实现；体量变大后再加分页。

## 5. 微信内容安全封装（`src/lib/wechat.ts`）

```ts
export type MsgSecCheckScene = 1 | 2 | 3 | 4;
export type MsgSecCheckResult = { ok: true } | { ok: false; rejected: boolean };

export async function msgSecCheck(
  content: string,
  openid: string,
  scene: MsgSecCheckScene,
  fetchImpl?: typeof fetch,
): Promise<MsgSecCheckResult>;
```

- 未配置凭据 / openid 为空 / `getAccessToken` 返回 null / 网络或 HTTP 异常 / 响应无法解析 / 非 0 errcode 且非 87014 → `{ ok: false, rejected: false }`（仅打日志，不输出 secret / token）。
- `errcode === 40001`：`clearAccessTokenCache()` 后重新取 token 重试一次，仍失败按上一条处理。
- `errcode === 87014`，或 `result.suggest` 为 `"risky"` / `"review"` → `{ ok: false, rejected: true }`。
- `result.suggest === "pass"` 且 errcode 为 0 / 缺省 → `{ ok: true }`；缺少 `result` 对象 → 服务不可用。
- 路由层按 `rejected` 映射为第 3 节约束中的 400 / 502 文案。

`src/lib/api/client-auth.ts`：`AuthenticatedUser` 增加 `wechatOpenId: string | null`，`getApiUser` 的 `select` 增加 `wechatOpenId`。

## 6. 主仓库：数据访问、序列化与接口

### 6.1 数据访问与序列化

- `src/lib/api/comments.ts`（新文件，或按现有风格并入其他模块，由实现者决定）：
  - `getApprovedComments(postId: string)`：查询 `approved: true`、`parentId: null` 的顶级评论，按 `createdAt` 升序，`include` 作者（`name`、`image`）与 `replies`（`where: { approved: true }`、`orderBy: { createdAt: "asc" }`、`include` 作者）；同时返回 `authorId` 供 `canDelete` 判断。
  - `findApprovedTopLevelComment(postId: string, parentId: string)`（或等价查询）：返回 `{ id, postId, parentId, approved }` 或 null，供 POST 校验父评论。
- `src/lib/api/serialize.ts`：
  - 新增类型：
    ```ts
    export type ApiComment = {
      id: string;
      content: string;
      createdAt: string;
      author: { name: string | null; image: string | null };
      canDelete: boolean;
      replies: ApiComment[];
    };
    ```
  - 新增 `serializeComment(comment, { baseUrl, canDelete }): ApiComment`（不输出 `authorId`、`approved`、`parentId`；`author.image` 经 `normalizeImageUrl`）；`serializeCommentThread(comment, { baseUrl, userId })` 把顶级评论及其 `replies` 转成 `ApiComment`（每条评论 `canDelete = comment.authorId === userId`，回复的 `replies: []`）。

### 6.2 `GET /api/v1/posts/[slug]/comments`

- 公开接口；`getApiUser(request)` 可选（无效 token 返回 null，不 401）。
- slug 校验 → `findPublishedPostIdBySlug` → 404 `"文章不存在"`。
- 查询 `getApprovedComments(post.id)`，用 `serializeCommentThread` 序列化（`baseUrl = NEXT_PUBLIC_APP_URL ?? ""`，`userId = user?.id ?? null`）。
- 成功 200：`{ data: ApiComment[] }`；意外异常 500 `{ error: "加载失败，请稍后重试" }`。

### 6.3 `POST /api/v1/posts/[slug]/comments`

- 需 Bearer（401）→ slug 校验（400）→ 文章校验（404）。
- Body JSON：解析失败 400 `"无效的请求体"`；zod：`content` 字符串 trim 后 1–5000（提示文案见约束 5），`parentId` 可选非空字符串。
- `parentId` 存在时校验父评论（约束 5）。
- 调 `msgSecCheck(content, user.wechatOpenId ?? "", 2)`；`user.wechatOpenId` 为空按服务不可用处理（502 `"内容安全检测失败，请稍后重试"`）。
  - `{ ok: false, rejected: true }` → 400 `"评论内容未通过安全检测，请修改后重试"`
  - `{ ok: false, rejected: false }` → 502 `"内容安全检测失败，请稍后重试"`
- 创建评论：`db.comment.create({ data: { content, authorId: user.id, postId, parentId }, include: { author: { select: { name: true, image: true } } } })`，`approved` 使用默认 `true`（或显式写入）。
- 返回 200 `{ data: ApiComment }`（`replies: []`、`canDelete: true`）；意外异常 500 `{ error: "评论失败，请稍后重试" }`。

### 6.4 `DELETE /api/v1/comments/[id]`

- 需 Bearer（401）。
- `db.comment.findUnique({ where: { id }, select: { id: true, authorId: true } })`：不存在 404 `"评论不存在"`；`authorId !== user.id` → 403 `"无权删除该评论"`。
- 事务删除：`db.$transaction([db.comment.deleteMany({ where: { parentId: id } }), db.comment.delete({ where: { id } })])`。
- 返回 200 `{ data: { deleted: true } }`；意外异常 500 `{ error: "删除失败，请稍后重试" }`。

### 6.5 `PATCH /api/v1/me`（修改）

- zod 校验通过后、更新昵称前：调 `msgSecCheck(name, user.wechatOpenId ?? "", 1)`。
  - 拒绝 → 400 `"昵称未通过安全检测，请修改后重试"`
  - 服务不可用 → 502 `"内容安全检测失败，请稍后重试"`
- 其余行为不变（含返回 `{ data: ApiUser }`）。

### 6.6 文档

- 主仓库 `README.md` 接口表补充 3 个评论接口与昵称检测说明；小程序 `README.md` 补充评论区能力。

## 7. 小程序端（inkstack-miniprogram）

### 7.1 类型与接口层

- `src/types/api.ts`：新增 `ApiComment = { id: string; content: string; createdAt: string; author: { name: string | null; image: string | null }; canDelete: boolean; replies: ApiComment[] }`。
- `src/services/api.ts`：
  - `fetchComments(slug: string, baseUrl?: string): Promise<ApiComment[]>` → `GET /api/v1/posts/${encodeURIComponent(slug)}/comments`（`request` 自动带 Bearer）；校验 `body.data` 为数组且每项含 `id/content/createdAt` 字符串、`author` 对象、`canDelete` 布尔、`replies` 数组，否则抛 `malformedPayload()`。
  - `createComment(slug: string, input: { content: string; parentId?: string }, baseUrl?: string): Promise<ApiComment>` → `POST /api/v1/posts/${encodeURIComponent(slug)}/comments`，body `{ content, parentId }`（`parentId` 为 undefined 时不发送或原样序列化均可，服务端按缺省处理）；校验返回 `data` 同 `ApiComment` 结构。
  - `deleteComment(id: string, baseUrl?: string): Promise<void>` → `DELETE /api/v1/comments/${encodeURIComponent(id)}`；校验 `body?.data?.deleted === true`，否则 `malformedPayload()`。

### 7.2 评论区组件

新建 `src/components/CommentSection/index.tsx` + `index.scss`（`props: { slug: string }`），在文章详情页 `post-article` 之后（`!loading && post` 分支内、操作栏之前）渲染 `<CommentSection slug={slug} />`。

- **状态**：`comments`、`loading`、`error`、`input`、`replyTo: { id: string; authorName: string } | null`、`submitting`、`deletingId`、`loggedIn`（初始 `getStoredToken() !== null`）。
- **加载**：进入 / `slug` 变化时 `fetchComments(slug)`；加载中「加载中...」；失败显示错误文案 + 「重试」；空列表显示「暂无评论，来发表第一条评论吧」。
- **标题**：`评论 (${total})`，`total = comments.reduce((n, c) => n + 1 + c.replies.length, 0)`。
- **输入区**：
  - 未登录：显示「登录后参与评论」+「去登录」（`Taro.switchTab({ url: "/pages/mine/index" })`）。
  - 已登录：`<Textarea>`（`maxlength={5000}`，placeholder 为 `replyTo ? "回复 " + replyTo.authorName + "：" : "写下你的评论..."`）；回复时显示「取消回复」；「发表」按钮在 `submitting` 或内容 trim 为空时禁用。
  - 提交：trim 后为空 toast「评论内容不能为空」；调 `createComment(slug, { content, parentId: replyTo?.id })`；成功：顶级评论追加到列表末尾，回复追加到对应顶级评论的 `replies` 末尾，清空输入与 `replyTo`；401：`clearStoredToken()`、`setLoggedIn(false)`、toast「登录已失效，请重新登录」；其它错误 toast `ApiError.message`（如敏感内容提示）。
- **评论项**：
  - 头像 `resolveImageUrl(author.image)`（无头像显示占位圆点 / 首字）；昵称 `author.name?.trim() || "微信用户"`；时间 `formatDate(createdAt)`；正文 `<Text>`（CSS `white-space: pre-wrap` 保留换行）。
  - 顶级评论显示「回复」：未登录时 `Taro.showModal({ title: "需要登录", content: "登录后才能回复", confirmText: "去登录" })`，确认后切到「我的」tab；已登录设置 `replyTo = { id, authorName }` 并聚焦输入（可选）。
  - `canDelete` 为 true 时显示「删除」：`Taro.showModal` 二次确认（`comment.replies.length > 0` 时文案提示「删除后该评论下的回复也会一并删除」），确认后调 `deleteComment(comment.id)`：成功则从列表移除（顶级评论连同回复一起移除）；401 按上方处理；其它错误 toast `ApiError.message`。
  - 回复项缩进展示（较小头像），同样显示昵称、时间、正文、`canDelete` 时的「删除」；回复项不显示「回复」按钮（只支持回复顶级评论）。

### 7.3 测试

- `src/services/api.test.ts` 增加 `fetchComments` / `createComment` / `deleteComment` 的成功、路径编码、异常返回格式用例。
- 组件逻辑若不便于单测，至少保证接口层测试与 `npm run build:weapp` 通过（仓库现状页面组件无单测）。

## 8. 验证

主仓库：

- `npm test`：新增 `msgSecCheck`（pass / risky / review / 87014 / 40001 重试 / 缺凭据 / 网络错误 / 缺 result）、评论序列化、评论数据封装、`GET/POST /api/v1/posts/[slug]/comments` 与 `DELETE /api/v1/comments/[id]` 各分支（401/400/403/404/成功/敏感内容拒绝/检测服务失败/500），更新 `PATCH /api/v1/me` 测试（`msgSecCheck` 通过、拒绝 400、服务失败 502）与 `client-auth` 测试（select 含 `wechatOpenId`）。
- `npx tsc --noEmit`、`npm run build` 通过。
- curl 冒烟：无 token 发评论 → 401；空内容 → 400；不存在文章 → 404；带 token 发评论成功；回复评论成功；回复的回复 → 400 `"只能回复一级评论"`；删除他人评论 → 403；删除自己的顶级评论连同回复消失；未登录 GET 评论 `canDelete` 全为 false，带作者 token 时自己的评论为 true。

小程序：

- `npm test`、`npm run build:weapp`、`npm run smoke:runtime` 通过。
- 微信开发者工具人工验证：详情页展示评论与回复；未登录点「回复」/输入区去登录跳到「我的」tab；登录后发表评论、回复顶级评论、删除自己的评论（二次确认、带回复时提示级联删除）；敏感内容被拒后 toast 服务端提示；清掉 token 后发表触发 401 提示并回到未登录态；非本人评论不显示删除。

## 9. 留给实现者的决定

- 评论数据封装放新文件 `src/lib/api/comments.ts` 还是并入现有模块；父评论校验查询的组织方式。
- `CommentSection` 内部是否拆子组件、样式细节（头像尺寸、缩进、间距、颜色、按钮样式）。
- 输入框聚焦方式、回复提示条样式、空 / 错误状态文案与布局细节。
- `msgSecCheck` 内部日志文案与响应字段防御式读取的实现细节。
- README 文案的措辞与位置。
