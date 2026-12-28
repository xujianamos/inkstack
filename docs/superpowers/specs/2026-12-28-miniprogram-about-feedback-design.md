# 小程序「关于 / 协议 / 反馈」设计文档（P2 模块 E）

日期：2026-12-28
项目：fullstack-blog（主仓库，Next.js + Prisma）+ inkstack-miniprogram（小程序独立仓库，Taro）

## 1. 背景与意图

第三优先级从合规模块开始：小程序需要一个「关于」页、「隐私政策」「用户协议」静态页，以及「反馈与建议」入口（提交到后端，管理后台可以查看与删除）。协议页直接写在小程序内的静态页面，关于页动态读取站点标题 / 描述与小程序版本号；反馈不要求登录（登录用户自动关联账号）。

## 2. 范围

### 目标

- 主仓库：
  - 新增 `Feedback` 数据模型与迁移（`feedbacks` 表）
  - 新增 `POST /api/v1/feedback`（Bearer 可选；body `{ content, contact? }`）
  - 管理后台新增 `/admin/feedback` 页面（最近 200 条，支持删除）与删除 Server Action、导航入口、日志动作标签
  - README 与单测
- 小程序：
  - 新增页面：`pages/about/index`（关于）、`pages/privacy/index`（隐私政策，静态）、`pages/agreement/index`（用户协议，静态）、`pages/feedback/index`（反馈与建议表单）
  - 「我的」页入口：已登录菜单加「反馈与建议」「关于与协议」两行；未登录视图也提供这两个入口（反馈与协议不依赖登录）
  - 接口层 `submitFeedback`、类型、README、页面注册

### 非目标

- 不做反馈回复 / 通知 / 状态流转（后台只支持查看与删除）
- 不做协议内容的在线编辑（静态页面文本；后续需要可由后台维护再单独做）
- 不做反馈内容安全检测（反馈不公开展示，仅管理后台可见）
- 不做反馈限流 / 防刷
- 不改网站端前台页面

### 反目标

- 不破坏现有 `/api/v1` 鉴权与响应约定；反馈接口对未登录与无效 token 都不返回 401（按游客处理）
- 不新增依赖；不在小程序里引入富文本解析（协议页用纯文本段落 + 标题）

## 3. 约束与前提

1. **数据模型**（新增迁移 `add_feedback`）：
   ```prisma
   model Feedback {
     id        String   @id @default(cuid())
     userId    String?
     content   String   @db.Text
     contact   String?
     createdAt DateTime @default(now())

     user User? @relation(fields: [userId], references: [id], onDelete: SetNull)

     @@index([createdAt])
     @@map("feedbacks")
   }
   ```
   `User` 增加反向关系 `feedbacks Feedback[]`。迁移后执行 `npx prisma generate`（Prisma 7 的 `migrate dev` 不会自动更新类型）。
2. **`POST /api/v1/feedback`**：
   - Bearer 可选：`getApiUser(request)` 返回用户则记录 `userId`；无 token、无效或过期 token 均按游客处理（`userId: null`），不返回 401。
   - Body zod：`content` trim 后 1–1000 字符（`"反馈内容不能为空"` / `"反馈内容不能超过 1000 字符"`）；`contact` 可选，trim 后 ≤ 100 字符（`"联系方式不能超过 100 个字符"`）；`contact` trim 后为空串视为 null。
   - JSON 解析失败 → 400 `"无效的请求体"`；创建成功 200 `{ data: { received: true } }`；意外异常 500 `{ error: "提交失败，请稍后重试" }`。
3. **管理后台**：
   - 新增 `src/app/actions/feedback.ts`：`deleteFeedback(id)` Server Action（`checkAdmin` 鉴权；找不到 404 语义的 `{ success: false, error: "反馈不存在" }`；删除成功写审计日志 `action: "feedback.delete"`）。
   - `/admin/feedback` 服务端页面：`connection()` + `requireAdmin("/admin/feedback")`（与 `/admin/logs` 一致），按 `createdAt` 倒序取 200 条，关联用户（`name`、`email`）展示；每行「删除」按钮（客户端组件 `DeleteFeedbackButton`，模式同 `DeletePostButton`）。
   - `AdminNav` 的「系统」分组增加「用户反馈」入口；`/admin/logs` 的 `ACTION_LABELS` 增加 `"feedback.delete": "删除反馈"`。
4. **小程序页面**：
   - `pages/about/index`：`fetchSite()` 取站点标题 / 描述展示；版本号取 `Taro.getAccountInfoSync?.().miniProgram?.version || "1.0.0"`（取不到时回退 "1.0.0"）；提供「隐私政策」「用户协议」「反馈与建议」入口；标题「关于」。
   - `pages/privacy/index`：标题「隐私政策」，静态文本（标题 + 段落）：说明收集的数据（微信登录获取的用户标识 openid；用户授权提供的头像、昵称、手机号；用户主动提交的评论与反馈）、本地存储（浏览历史、搜索历史、字号偏好仅存本机）、用途、存储与删除方式（我的 → 注销账号 / 修改资料；反馈删除）、第三方服务（微信登录与内容安全接口）与联系方式（通过「反馈与建议」联系）。
   - `pages/agreement/index`：标题「用户协议」，静态文本：服务说明、账号与行为规范（不得发布违法、广告、骚扰内容；评论发布前经微信内容安全检测）、内容版权、服务变更与免责、协议更新方式。
   - `pages/feedback/index`：标题「反馈与建议」；说明文案（可不登录匿名反馈，登录后反馈会关联账号）；多行输入 `<Textarea maxlength={1000}>`、可选联系方式 `<Input maxlength={100}>`；「提交」按钮（`submitting` 或内容 trim 为空时禁用）；提交调用 `submitFeedback({ content, contact })`，成功 toast「感谢你的反馈」并清空输入，失败 toast `ApiError.message`。
5. **「我的」页入口**：已登录菜单卡片在「浏览历史」后加入「反馈与建议」→ `/pages/feedback/index`、「关于与协议」→ `/pages/about/index`；未登录游客视图在「浏览历史」链接下方加一行「反馈与建议 · 关于与协议」（两个 `Text` 链接，中间「·」）。
6. **接口层**：`src/services/api.ts` 新增 `submitFeedback(input: { content: string; contact?: string }, baseUrl?: string): Promise<void>` → `requestJson("POST", "/api/v1/feedback", { content, contact }, baseUrl)`；校验 `body?.data?.received === true` 否则 `malformedPayload()`。
7. **页面注册**：`src/app.config.ts` 的 `pages` 加入 `pages/about/index`、`pages/privacy/index`、`pages/agreement/index`、`pages/feedback/index`。
8. **文档**：主仓库 `README.md` 接口表追加 `POST /api/v1/feedback` 与后台「用户反馈」菜单说明；小程序 `README.md` 追加反馈 / 关于 / 协议说明。
9. **测试**：主仓库新增反馈接口路由测试；小程序 `api.test.ts` 新增 `submitFeedback` 用例。

## 4. 方案取舍

- **协议文本放小程序静态页（已选）**：无需后端内容维护，审核时入口稳定；关于页动态展示站点信息和版本号。未选后台可编辑（需要扩展站点设置与富文本渲染）。
- **反馈不要求登录（已选）**：降低反馈门槛；登录用户通过可选 Bearer 自动关联账号。未选强制登录（功能受限）。
- **反馈不接 `msgSecCheck`（已选）**：反馈仅管理员可见、不公开展示；未选接入（增加复杂度与失败面）。
- **后台只做列表 + 删除（已选）**：满足查看与清理需求；未选回复、标记状态等流程。

## 5. 验证

主仓库：

- `npm test`：`src/lib/api/feedback-routes.test.ts` 覆盖 400（无效 JSON / 空内容 / 超长内容 / 超长 contact）、200 游客（userId null）、200 带有效 Bearer（关联 userId）、无效 token 按游客处理、500；`npx tsc --noEmit`、`npm run build` 通过；`npx prisma migrate status` 最新。
- 后台 `/admin/feedback` 在有 / 无反馈时正常渲染，删除按钮可用（Server Action 鉴权沿用 `checkAdmin`）。

小程序：

- `npm test`（新增 `submitFeedback` 成功 / 异常响应格式用例）、`npm run build:weapp`、`npm run smoke:runtime` 通过。
- 微信开发者工具人工验证：「我的」页登录 / 未登录都有「反馈与建议」「关于与协议」入口；关于页展示站点标题 / 描述与版本号，能进入隐私政策 / 用户协议；反馈表单空内容拦截、提交成功提示并清空、失败提示服务端错误；隐私政策 / 用户协议页面排版正常。

## 6. 留给实现者的决定

- 反馈表单样式、输入框占位文案、提交后是否自动返回上一页。
- 关于页布局与版本号展示格式。
- 隐私政策 / 用户协议静态文本的段落措辞与排版（需覆盖第 3 节约束 4 中列出的要点）。
- 后台反馈列表表格列宽 / 截断方式；删除确认文案。
- README 文案措辞。
