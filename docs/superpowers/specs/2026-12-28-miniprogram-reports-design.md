# 小程序内容举报设计文档（P2 模块 G）

日期：2026-12-28
项目：fullstack-blog（主仓库，Next.js + Prisma）+ inkstack-miniprogram（小程序独立仓库，Taro）

## 1. 背景与意图

小程序评论与文章由用户生成 / 互动，需要提供**内容举报**能力：登录用户可举报文章或他人的评论（选择原因 + 可选补充说明），管理后台可查看举报列表并标记处理或删除记录。同一用户对同一对象只允许举报一次。

## 2. 范围

### 目标

- 主仓库：
  - 新增 `Report` 模型与迁移（`reports` 表）
  - 新增 `POST /api/v1/reports`（需 Bearer）
  - 管理后台新增 `/admin/reports` 页面（最近 200 条，展示被举报对象预览、举报人、原因、状态；支持「标记已处理 / 恢复待处理」与「删除」）+ 两个 Server Action + 导航入口 + 日志动作标签 + 日志分类
  - README 与单测
- 小程序：
  - 新增举报弹层组件 `ReportSheet`（原因单选 + 补充说明 + 提交 / 取消）
  - 文章详情页增加「举报文章」入口；评论区每条非本人评论（含回复）增加「举报」入口
  - 接口层 `submitReport`、类型、测试、README

### 非目标

- 不做举报自动处理、举报次数阈值、通知举报人处理结果
- 不做被举报内容的一键删除（管理员用现有评论 / 文章管理入口处理）
- 不支持举报用户 / 作者
- 不做举报内容安全检测与限流（仅登录用户可提交，同一对象唯一约束防重复）

### 反目标

- 不改变现有评论 / 文章接口与页面行为（仅在评论区加举报按钮，不影响回复 / 删除）
- 不暴露举报人信息给被举报人；只返回 `{ reported: true }`

## 3. 约束与前提

1. **数据模型**（迁移 `add_reports`）：
   ```prisma
   model Report {
     id         String   @id @default(cuid())
     reporterId String
     targetType String   // "post" | "comment"
     targetId   String
     reason     String   // "spam" | "abuse" | "illegal" | "other"
     detail     String?  @db.Text
     handled    Boolean  @default(false)
     createdAt  DateTime @default(now())

     reporter User @relation("ReportReporter", fields: [reporterId], references: [id], onDelete: Cascade)

     @@unique([reporterId, targetType, targetId])
     @@index([createdAt])
     @@index([handled])
     @@map("reports")
   }
   ```
   `User` 增加 `reports Report[] @relation("ReportReporter")`。`reporterId` 删除用户时级联删除举报。
2. **`POST /api/v1/reports`**（需 Bearer，未登录 401 `"请先登录"`）：
   - Body zod：`targetType` 仅 `"post"` / `"comment"`（错误 `"无效的举报对象"`）；`targetId` trim 非空（`"无效的举报对象"`）；`reason` 仅 `"spam"` / `"abuse"` / `"illegal"` / `"other"`（`"无效的举报原因"`）；`detail` 可选，trim 后 ≤200 字（`"补充说明不能超过 200 字符"`），空串存 `null`。
   - JSON 解析失败 400 `"无效的请求体"`；zod 失败 400 首条 message。
   - 目标存在性：`post` → `db.post.findFirst({ where: { id: targetId, published: true }, select: { id: true } })`；`comment` → `db.comment.findUnique({ where: { id: targetId }, select: { id: true, approved: true, post: { select: { published: true } } } })` 要求存在、`approved: true`、所属文章 `published: true`；不满足 → 404 `"举报的内容不存在"`。
   - 创建 `db.report.create({ data: { reporterId: user.id, targetType, targetId, reason, detail } })`；唯一约束冲突（`P2002`）→ 400 `"你已举报过该内容"`；成功 200 `{ data: { reported: true } }`；意外异常 500 `{ error: "举报失败，请稍后重试" }`。
3. **管理后台**：
   - `src/app/actions/report.ts`：`setReportHandled(id, handled)`、`deleteReport(id)`（`checkAdmin` + 写审计日志 `report.handle` / `report.delete`，结果类型同 `FeedbackActionResult` 风格）。
   - `/admin/reports` 服务端页面：`connection()` + `requireAdmin("/admin/reports")`；取最近 200 条（含 `reporter { name, email }`），批量查询关联文章（`title/slug`）与评论（`content` + 所属文章 `title/slug`）用于展示；列：时间 / 举报人 / 类型 / 被举报内容（文章或评论，链接到网站对应文章 `/blog/[slug]` 或评论管理 `/admin/comments`）/ 原因 / 说明 / 状态 / 操作（切换处理状态按钮 + 删除按钮，客户端组件 `ReportActions`，操作后 `router.refresh()`）。
   - `AdminNav` 的「内容」分组增加「内容举报」；`/admin/logs` 的 `ACTION_LABELS` 增加 `report.handle`: `"处理举报"`、`report.delete`: `"删除举报"`，`CATEGORIES` 增加 `{ key: "report", label: "举报" }`。
4. **小程序端**：
   - 类型：`ApiReportTargetType = "post" | "comment"`、`ApiReportReason = "spam" | "abuse" | "illegal" | "other"`。
   - 服务：`submitReport(input, baseUrl?)` → POST `/api/v1/reports` body `{ targetType, targetId, reason, detail }`；校验 `data.reported === true`。
   - `src/components/ReportSheet/index.tsx` + `.scss`：props `{ visible, targetType, targetId, onClose }`；遮罩 + 底部弹层；标题「举报」+ 说明文案；4 个原因单选行（垃圾广告 / 人身攻击或骚扰 / 违法违规 / 其他）；可选补充说明 Textarea（`maxlength={200}`）；取消 / 提交按钮（未选原因或提交中禁用）。提交前若无本地 token → 弹窗提示登录并切到「我的」tab；调 `submitReport` 成功 toast「举报已提交」、重置并 `onClose()`；401 清 token + toast「登录已失效，请重新登录」；其它错误 toast `ApiError.message`。
   - 文章详情页：在 `post-article` 末尾（作者简介之后）加右对齐「举报文章」文字按钮；未登录点击弹窗「需要登录 / 登录后才能举报」引导到「我的」tab；已登录打开 `ReportSheet`（`targetType: "post"`, `targetId: post.id`）。
   - 评论区（`CommentSection`）：顶级评论与回复的操作行中，为**非本人**评论（`canDelete === false`）增加「举报」按钮；未登录点击弹窗引导登录（`requireLogin` 的 action 类型扩展为 `"回复" | "评论" | "举报"`）；已登录打开 `ReportSheet`（`targetType: "comment"`, `targetId: comment.id`）。本人评论不显示举报。
5. **文档**：主仓库 README 接口表加 `POST /api/v1/reports`、后台菜单表加「内容举报」；小程序 README 追加举报说明。
6. **测试**：主仓库 `report-routes.test.ts`；小程序 `api.test.ts` 加 `submitReport` 用例。

## 4. 方案取舍

- **`targetType` + `targetId` 多态（已选）**：一张表覆盖文章与评论，避免两张表；未选分别两张举报表（重复逻辑）。
- **同一用户对同一对象唯一举报（已选）**：数据库唯一约束防重复；未选允许多次（刷量）。
- **后台只做标记处理与删除记录（已选）**：被举报内容用现有评论 / 文章管理处理；未选一键删除内容（范围与风险变大）。
- **评论区仅对非本人评论显示举报（已选）**：避免举报自己；文章举报入口在详情页底部。

## 5. 验证

主仓库：

- `npm test`：`report-routes.test.ts` 覆盖 401、400（无效 JSON / 非法 targetType / 非法 reason / 空 targetId / 超长 detail）、404（文章不存在或未发布 / 评论不存在 / 评论未通过审核 / 评论所属文章未发布）、200 文章举报与评论举报（`detail` trim、空串为 null）、P2002 重复举报 400、500；`npx tsc --noEmit`、`npm run build` 通过；`npx prisma migrate status` 最新。
- 后台 `/admin/reports` 有 / 无举报时正常渲染；标记处理 / 删除按钮可用。

小程序：

- `npm test`（新增 `submitReport` 成功 / 异常载荷用例）、`npm run build:weapp`、`npm run smoke:runtime` 通过。
- 微信开发者工具人工验证：未登录点「举报文章」/评论「举报」弹登录引导；登录后打开举报弹层，未选原因不能提交，提交成功 toast 并关闭；对同一内容重复举报提示「你已举报过该内容」；本人评论不显示「举报」；后台能看到新举报并可标记处理 / 删除。

## 6. 留给实现者的决定

- 举报弹层样式、原因文案、按钮布局；「举报文章」入口样式。
- 后台举报预览的排版、原因中文映射与截断方式。
- README 文案措辞。
