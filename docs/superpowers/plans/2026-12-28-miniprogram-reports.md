# 小程序内容举报 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新增文章 / 评论举报能力：后端 `Report` 表与 `POST /api/v1/reports`、管理后台举报列表与处理动作、小程序举报弹层与文章 / 评论入口。

**Architecture:** 主仓库 `fullstack-blog` 新增 `Report` Prisma 模型迁移、举报路由、后台 `/admin/reports` 与 Server Actions。小程序 `inkstack-miniprogram` 新增 `submitReport` 服务、`ReportSheet` 组件并接入文章详情页与 `CommentSection`。

**Tech Stack:** Next.js 16 Route Handlers / Server Actions、Prisma 7、vitest；Taro 4 + React + TypeScript、vitest。

**Spec:** `docs/superpowers/specs/2026-12-28-miniprogram-reports-design.md`

## Global Constraints

- 两个仓库：主仓库 `fullstack-blog/`（分支 `feat/miniprogram-reports`）；小程序仓库 `../inkstack-miniprogram/`（分支 `feat/miniprogram`）。
- 举报接口需 Bearer（401 `{ error: "请先登录" }`）；zod 错误文案：`"无效的举报对象"`、`"无效的举报原因"`、`"补充说明不能超过 200 字符"`、`"无效的请求体"`；目标不存在 / 未发布 / 评论未通过审核 → 404 `{ error: "举报的内容不存在" }`；重复举报 400 `{ error: "你已举报过该内容" }`；成功 200 `{ data: { reported: true } }`；意外异常 500 `{ error: "举报失败，请稍后重试" }`。
- 不新增除 `Report` 表外的迁移；Prisma 7 迁移后单独执行 `npx prisma generate`。
- 后台操作均 `checkAdmin()` 鉴权并写审计日志（`report.handle` / `report.delete`）；页面用 `connection()` + `requireAdmin("/admin/reports")`。
- 小程序：`ReportSheet` 未登录 → 弹窗引导 `Taro.switchTab({ url: "/pages/mine/index" })`；401 → `clearStoredToken()` + toast「登录已失效，请重新登录」；其他人错误 toast `ApiError.message`；本人评论不显示举报；未选原因不能提交。
- 每个任务只 `git add` 列出的文件，禁止 `git add -A`；commit message 以 `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>` 结尾。
- 小程序仓库既有未提交无关文件（`babel.config.js`、`config/index.ts`、`project.config.json`、`src/pages/mine/index.config.ts`、`src/pages/mine/index.scss`、`design/`、`docs/`）不要动。

## Review Focus

- 举报接口未登录 401、无效 JSON / 非法 targetType / 非法 reason / 超长 detail 400 且不写库（Task 2 测试）。
- 被举报文章未发布、评论不存在 / 未通过审核 / 所属文章未发布 → 404「举报的内容不存在」（Task 2 测试）。
- 同一用户对同一对象重复举报（P2002）→ 400「你已举报过该内容」（Task 2 测试）。
- 举报接口只返回 `{ reported: true }`，不泄露举报人 / 其他信息（Task 2 测试断言响应体）。
- 迁移 `reports` 表有 `(reporterId, targetType, targetId)` 唯一约束、`handled` 默认 false、外键级联删除（Task 1 迁移 SQL 检查）。

---

### Task 1: `Report` 数据模型与迁移

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_add_reports/migration.sql`

**Interfaces:**
- Produces: Prisma 客户端 `db.report`（字段 `id/reporterId/targetType/targetId/reason/detail/handled/createdAt`，关系 `reporter`）。

- [ ] **Step 1: Update schema**

`User` 关联区（`feedbacks Feedback[]` 之后）增加：

```prisma
  reports   Report[] @relation("ReportReporter")
```

文件末尾追加：

```prisma
// 内容举报（小程序文章 / 评论）
model Report {
  id         String   @id @default(cuid())
  reporterId String
  targetType String
  targetId   String
  reason     String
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

- [ ] **Step 2: Migrate and generate**

Run: `npx prisma migrate dev --name add_reports`
若 `migrate dev` 不可用，手写迁移 `report`：建表（`id TEXT PK`、`reporterId TEXT NOT NULL`、`targetType TEXT NOT NULL`、`targetId TEXT NOT NULL`、`reason TEXT NOT NULL`、`detail TEXT`、`handled BOOLEAN NOT NULL DEFAULT false`、`createdAt TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP`）、唯一索引 `reports_reporterId_targetType_targetId_key`、普通索引 `reports_createdAt_idx` / `reports_handled_idx`、外键 `reports_reporterId_fkey` → `users(id)` `ON DELETE CASCADE ON UPDATE CASCADE`；然后 `npx prisma migrate deploy`。

Run: `npx prisma generate && npx prisma migrate status`
Expected: 迁移应用成功、schema 最新；迁移 SQL 包含唯一约束、`handled` 默认 false、`ON DELETE CASCADE`。
Run: `npm test && npx tsc --noEmit` → PASS。

- [ ] **Step 3: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat: add report model and migration" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 2: `POST /api/v1/reports` 接口

**Files:**
- Create: `src/app/api/v1/reports/route.ts`
- Test: `src/lib/api/report-routes.test.ts`

**Interfaces:**
- Consumes: `db`（`post.findFirst`、`comment.findUnique`、`report.create`）；`getApiUser` / `unauthorizedResponse`。
- Produces: `POST /api/v1/reports` body `{ targetType, targetId, reason, detail? }` → 200 `{ data: { reported: true } }`。

- [ ] **Step 1: Write failing tests** — 创建 `src/lib/api/report-routes.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({
  getApiUser,
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));

const { postFindFirst, commentFindUnique, createReport } = vi.hoisted(() => ({
  postFindFirst: vi.fn(),
  commentFindUnique: vi.fn(),
  createReport: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    post: { findFirst: postFindFirst },
    comment: { findUnique: commentFindUnique },
    report: { create: createReport },
  },
}));

import { POST as postReportRoute } from "@/app/api/v1/reports/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER", wechatOpenId: "o-1" };

function jsonRequest(body: unknown) {
  return new Request(`${BASE}/api/v1/reports`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  getApiUser.mockResolvedValue(USER);
  createReport.mockResolvedValue({});
});

describe("POST /api/v1/reports", () => {
  it("returns 401 without a valid token", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await postReportRoute(jsonRequest({ targetType: "post", targetId: "p1", reason: "spam" }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "请先登录" });
    expect(postFindFirst).not.toHaveBeenCalled();
  });

  it("rejects invalid json and invalid fields with 400", async () => {
    const badJson = await postReportRoute(
      new Request(`${BASE}/api/v1/reports`, { method: "POST", body: "not-json" }),
    );
    expect(badJson.status).toBe(400);
    await expect(badJson.json()).resolves.toEqual({ error: "无效的请求体" });

    const badType = await postReportRoute(
      jsonRequest({ targetType: "user", targetId: "x", reason: "spam" }),
    );
    expect(badType.status).toBe(400);
    await expect(badType.json()).resolves.toEqual({ error: "无效的举报对象" });

    const badReason = await postReportRoute(
      jsonRequest({ targetType: "post", targetId: "p1", reason: "hate" }),
    );
    expect(badReason.status).toBe(400);
    await expect(badReason.json()).resolves.toEqual({ error: "无效的举报原因" });

    const longDetail = await postReportRoute(
      jsonRequest({ targetType: "post", targetId: "p1", reason: "spam", detail: "a".repeat(201) }),
    );
    expect(longDetail.status).toBe(400);
    await expect(longDetail.json()).resolves.toEqual({ error: "补充说明不能超过 200 字符" });
    expect(createReport).not.toHaveBeenCalled();
  });

  it("returns 404 when the target is missing or not visible", async () => {
    postFindFirst.mockResolvedValueOnce(null);
    const missingPost = await postReportRoute(
      jsonRequest({ targetType: "post", targetId: "p-missing", reason: "spam" }),
    );
    expect(missingPost.status).toBe(404);
    await expect(missingPost.json()).resolves.toEqual({ error: "举报的内容不存在" });

    commentFindUnique.mockResolvedValueOnce(null);
    const missingComment = await postReportRoute(
      jsonRequest({ targetType: "comment", targetId: "c-missing", reason: "abuse" }),
    );
    expect(missingComment.status).toBe(404);
    await expect(missingComment.json()).resolves.toEqual({ error: "举报的内容不存在" });

    commentFindUnique.mockResolvedValueOnce({ id: "c1", approved: false, post: { published: true } });
    const hidden = await postReportRoute(
      jsonRequest({ targetType: "comment", targetId: "c1", reason: "abuse" }),
    );
    expect(hidden.status).toBe(404);

    commentFindUnique.mockResolvedValueOnce({ id: "c1", approved: true, post: { published: false } });
    const unpublishedPost = await postReportRoute(
      jsonRequest({ targetType: "comment", targetId: "c1", reason: "abuse" }),
    );
    expect(unpublishedPost.status).toBe(404);
    expect(createReport).not.toHaveBeenCalled();
  });

  it("creates a post report with trimmed optional detail", async () => {
    postFindFirst.mockResolvedValue({ id: "p1" });
    const res = await postReportRoute(
      jsonRequest({ targetType: "post", targetId: " p1 ", reason: "illegal", detail: "  含违规内容  " }),
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: { reported: true } });
    expect(postFindFirst).toHaveBeenCalledWith({
      where: { id: "p1", published: true },
      select: { id: true },
    });
    expect(createReport).toHaveBeenCalledWith({
      data: {
        reporterId: "u1",
        targetType: "post",
        targetId: "p1",
        reason: "illegal",
        detail: "含违规内容",
      },
    });
  });

  it("creates a comment report and stores blank detail as null", async () => {
    commentFindUnique.mockResolvedValue({ id: "c1", approved: true, post: { published: true } });
    const res = await postReportRoute(
      jsonRequest({ targetType: "comment", targetId: "c1", reason: "other", detail: "   " }),
    );
    expect(res.status).toBe(200);
    expect(createReport).toHaveBeenCalledWith({
      data: {
        reporterId: "u1",
        targetType: "comment",
        targetId: "c1",
        reason: "other",
        detail: null,
      },
    });
  });

  it("rejects a duplicate report (P2002)", async () => {
    postFindFirst.mockResolvedValue({ id: "p1" });
    createReport.mockRejectedValueOnce(Object.assign(new Error("unique"), { code: "P2002" }));
    const res = await postReportRoute(
      jsonRequest({ targetType: "post", targetId: "p1", reason: "spam" }),
    );
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "你已举报过该内容" });
  });

  it("returns 500 when saving fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    postFindFirst.mockResolvedValue({ id: "p1" });
    createReport.mockRejectedValue(new Error("db down"));
    const res = await postReportRoute(
      jsonRequest({ targetType: "post", targetId: "p1", reason: "spam" }),
    );
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "举报失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
```

Run: `npx vitest run src/lib/api/report-routes.test.ts`
Expected: FAIL（路由模块不存在）。

- [ ] **Step 2: Implement `src/app/api/v1/reports/route.ts`**

- `getApiUser(request)` → 无则 `unauthorizedResponse()`。
- 解析 JSON（失败 400 `"无效的请求体"`）；zod：

```ts
const bodySchema = z.object({
  targetType: z.enum(["post", "comment"], { error: "无效的举报对象" }),
  targetId: z.string({ error: "无效的举报对象" }).trim().min(1, "无效的举报对象"),
  reason: z.enum(["spam", "abuse", "illegal", "other"], { error: "无效的举报原因" }),
  detail: z
    .string({ error: "补充说明格式无效" })
    .trim()
    .max(200, "补充说明不能超过 200 字符")
    .optional(),
});
```

- `try` 内：校验目标存在性（文章 `findFirst({ where: { id: targetId, published: true }, select: { id: true } })`；评论 `findUnique({ where: { id: targetId }, select: { id: true, approved: true, post: { select: { published: true } } } })`，要求 `approved && post.published`），不满足返回 404 `"举报的内容不存在"`。
- `detail = parsed.data.detail ? parsed.data.detail.trim() || null : null`；`db.report.create({ data: { reporterId: user.id, targetType, targetId, reason, detail } })`；成功 `Response.json({ data: { reported: true } })`；catch 中 `P2002`（`(error as { code?: unknown } | null)?.code === "P2002"`）→ 400 `"你已举报过该内容"`；其它打日志 `"Failed to create report:"` → 500 `"举报失败，请稍后重试"`。

Run: `npx vitest run src/lib/api/report-routes.test.ts`
Expected: PASS。

- [ ] **Step 3: Commit**

```bash
git add src/app/api/v1/reports/route.ts src/lib/api/report-routes.test.ts
git commit -m "feat: add content report endpoint" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 3: 管理后台举报页面与主仓库文档

**Files:**
- Create: `src/app/actions/report.ts`
- Create: `src/components/admin/ReportActions.tsx`
- Create: `src/app/admin/reports/page.tsx`
- Modify: `src/components/admin/AdminNav.tsx`
- Modify: `src/app/admin/logs/page.tsx`
- Modify: `README.md`

**Interfaces:**
- Consumes: `checkAdmin`、`recordAuditLog`、`requireAdmin`、`db`。
- Produces: `setReportHandled(id, handled)`、`deleteReport(id)` Server Actions；`/admin/reports` 页面。

- [ ] **Step 1: Server Actions `src/app/actions/report.ts`**

```ts
"use server";

import { checkAdmin } from "@/lib/admin";
import { recordAuditLog } from "@/lib/audit";
import { db } from "@/lib/db";

export type ReportActionResult =
  | { success: true; message: string }
  | { success: false; error: string };

export async function setReportHandled(id: string, handled: boolean): Promise<ReportActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };
  if (!id) return { success: false, error: "缺少举报 ID" };

  const report = await db.report.findUnique({ where: { id }, select: { id: true, targetType: true, targetId: true } });
  if (!report) return { success: false, error: "举报不存在" };

  try {
    await db.report.update({ where: { id }, data: { handled } });
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "report.handle",
      target: id,
      detail: `${handled ? "标记已处理" : "恢复待处理"}：${report.targetType} ${report.targetId}`,
    });
    return { success: true, message: handled ? "已标记处理" : "已恢复待处理" };
  } catch (error) {
    console.error("Failed to update report:", error);
    return { success: false, error: "操作失败，请稍后重试" };
  }
}

export async function deleteReport(id: string): Promise<ReportActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };
  if (!id) return { success: false, error: "缺少举报 ID" };

  const report = await db.report.findUnique({ where: { id }, select: { id: true, targetType: true, targetId: true } });
  if (!report) return { success: false, error: "举报不存在" };

  try {
    await db.report.delete({ where: { id } });
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "report.delete",
      target: id,
      detail: `删除举报：${report.targetType} ${report.targetId}`,
    });
    return { success: true, message: "举报已删除" };
  } catch (error) {
    console.error("Failed to delete report:", error);
    return { success: false, error: "删除失败，请稍后重试" };
  }
}
```

- [ ] **Step 2: Client actions `src/components/admin/ReportActions.tsx`**

Props `{ reportId: string; handled: boolean }`；两个按钮：
- 处理切换按钮：`await setReportHandled(reportId, !handled)` 成功后 `router.refresh()`；失败 `alert(result.error)`。
- 删除按钮：`window.confirm("确定要删除这条举报记录吗？")` 后 `await deleteReport(reportId)` 成功 `router.refresh()`。
按钮样式参照 `DeleteFeedbackButton`（主按钮 `rounded border px-3 py-1.5 text-xs ...`，删除红色）。

- [ ] **Step 3: Admin page `src/app/admin/reports/page.tsx`**

- `metadata.title = "内容举报 - 管理后台"`；Suspense + `connection()` + `requireAdmin("/admin/reports")`。
- 查询：
  ```ts
  const reports = await db.report.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true, targetType: true, targetId: true, reason: true, detail: true,
      handled: true, createdAt: true,
      reporter: { select: { name: true, email: true } },
    },
  });
  const postIds = reports.filter((r) => r.targetType === "post").map((r) => r.targetId);
  const commentIds = reports.filter((r) => r.targetType === "comment").map((r) => r.targetId);
  const posts = postIds.length ? await db.post.findMany({ where: { id: { in: postIds } }, select: { id: true, title: true, slug: true } }) : [];
  const comments = commentIds.length ? await db.comment.findMany({ where: { id: { in: commentIds } }, select: { id: true, content: true, post: { select: { slug: true, title: true } } } }) : [];
  ```
  建立 `postMap` / `commentMap`；原因映射 `{ spam: "垃圾广告", abuse: "人身攻击/骚扰", illegal: "违法违规", other: "其他" }`。
- 表格列：时间 / 举报人（`formatFeedbackUser` 风格：reporter.name ?? reporter.email ?? "已登录用户"）/ 类型（文章 / 评论）/ 被举报内容（文章：`<Link href={\`/blog/${slug}\`}>{title}</Link>`；评论：内容截断 + 所属文章标题链接；找不到时显示 `已删除（id）`）/ 原因 / 说明（detail ?? "-"）/ 状态（待处理 / 已处理）/ 操作（`<ReportActions reportId handled />`）。空状态「暂无举报」。

- [ ] **Step 4: Nav and logs labels**

- `AdminNav.tsx`「内容」分组增加「内容举报」（href `/admin/reports`，可用旗帜图标）。
- `logs/page.tsx`：`ACTION_LABELS` 增加 `"report.handle": "处理举报"`, `"report.delete": "删除举报"`；`CATEGORIES` 增加 `{ key: "report", label: "举报" }`。

- [ ] **Step 5: Update `README.md`（主仓库）**

接口表追加：`| POST /api/v1/reports | 举报文章 / 评论（需 Bearer；body { targetType, targetId, reason, detail? }） |`
后台菜单表追加：`| 内容举报 | /admin/reports | 查看举报、标记已处理 / 恢复、删除举报记录 |`

- [ ] **Step 6: Verify**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: 通过。

- [ ] **Step 7: Commit**

```bash
git add src/app/actions/report.ts src/components/admin/ReportActions.tsx src/app/admin/reports/page.tsx src/components/admin/AdminNav.tsx src/app/admin/logs/page.tsx README.md
git commit -m "feat: add admin reports page and actions" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 4: 小程序举报接口层与类型

以下任务的工作目录为 `../inkstack-miniprogram`。

**Files:**
- Modify: `src/types/api.ts`
- Modify: `src/services/api.ts`
- Modify: `src/services/api.test.ts`

**Interfaces:**
- Produces:
  - `export type ApiReportTargetType = "post" | "comment"`
  - `export type ApiReportReason = "spam" | "abuse" | "illegal" | "other"`
  - `export async function submitReport(input: { targetType: ApiReportTargetType; targetId: string; reason: ApiReportReason; detail?: string }, baseUrl?: string): Promise<void>`

- [ ] **Step 1: Write failing test** — `src/services/api.test.ts` import 加 `submitReport`，新增：

```ts
it("submits a report and rejects unexpected payloads", async () => {
  requestJson.mockResolvedValueOnce({ data: { reported: true } });
  await expect(
    submitReport(
      { targetType: "comment", targetId: "c1", reason: "abuse", detail: "说明" },
      "https://x",
    ),
  ).resolves.toBeUndefined();
  expect(requestJson).toHaveBeenCalledWith(
    "POST",
    "/api/v1/reports",
    { targetType: "comment", targetId: "c1", reason: "abuse", detail: "说明" },
    "https://x",
  );

  requestJson.mockResolvedValueOnce({ data: { reported: false } });
  const error = await submitReport({ targetType: "post", targetId: "p1", reason: "spam" }, "https://x").catch((e) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error.message).toBe("数据格式异常，请稍后重试");
});
```

Run: `npx vitest run src/services/api.test.ts`
Expected: FAIL。

- [ ] **Step 2: Implement types and service**

- `src/types/api.ts` 追加 `ApiReportTargetType`、`ApiReportReason`。
- `src/services/api.ts` 追加：

```ts
export async function submitReport(
  input: {
    targetType: ApiReportTargetType;
    targetId: string;
    reason: ApiReportReason;
    detail?: string;
  },
  baseUrl?: string,
): Promise<void> {
  const body = await requestJson<{ data: { reported: boolean } }>(
    "POST",
    "/api/v1/reports",
    {
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason,
      detail: input.detail,
    },
    baseUrl,
  );
  if (!body?.data || body.data.reported !== true) {
    throw malformedPayload();
  }
}
```

Run: `npx vitest run src/services/api.test.ts`
Expected: PASS。

- [ ] **Step 3: Commit**（在小程序仓库）

```bash
git add src/types/api.ts src/services/api.ts src/services/api.test.ts
git commit -m "feat: add report api service" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 5: 小程序举报弹层与文章 / 评论入口

**Files:**
- Create: `src/components/ReportSheet/index.tsx`
- Create: `src/components/ReportSheet/index.scss`
- Modify: `src/pages/post/index.tsx`
- Modify: `src/pages/post/index.scss`
- Modify: `src/components/CommentSection/index.tsx`
- Modify: `src/components/CommentSection/index.scss`
- Modify: `README.md`

**Interfaces:**
- Consumes: `submitReport`；`getStoredToken` / `clearStoredToken`；`ApiError`；`ApiReportReason` / `ApiReportTargetType`。
- Produces: `export default function ReportSheet({ visible, targetType, targetId, onClose }: { visible: boolean; targetType: ApiReportTargetType; targetId: string; onClose: () => void })`。

- [ ] **Step 1: Implement `src/components/ReportSheet/index.tsx` + `index.scss`**

- 状态：`reason: ApiReportReason | null`、`detail: string`、`submitting: boolean`；`useEffect` 当 `visible` 变为 false（或打开时）重置 `reason` / `detail`。
- `if (!visible) return null;`
- 原因选项常量：
  ```ts
  const REASONS: { key: ApiReportReason; label: string }[] = [
    { key: "spam", label: "垃圾广告" },
    { key: "abuse", label: "人身攻击或骚扰" },
    { key: "illegal", label: "违法违规" },
    { key: "other", label: "其他" },
  ];
  ```
- 提交：
  ```ts
  const handleSubmit = async () => {
    if (submitting) return;
    if (!reason) return;
    if (!getStoredToken()) {
      Taro.showModal({
        title: "需要登录",
        content: "登录后才能举报",
        confirmText: "去登录",
        success: (res) => {
          if (res.confirm) {
            onClose();
            Taro.switchTab({ url: "/pages/mine/index" });
          }
        },
      });
      return;
    }
    setSubmitting(true);
    try {
      await submitReport({ targetType, targetId, reason, detail: detail.trim() || undefined });
      Taro.showToast({ title: "举报已提交", icon: "none" });
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        clearStoredToken();
        Taro.showToast({ title: "登录已失效，请重新登录", icon: "none" });
        onClose();
      } else {
        Taro.showToast({
          title: e instanceof ApiError ? e.message : "举报失败，请稍后重试",
          icon: "none",
        });
      }
    } finally {
      setSubmitting(false);
    }
  };
  ```
- 渲染：遮罩 `report-mask`（点击 `onClose`，`stopPropagation` 阻止面板内冒泡）+ 底部面板 `report-panel`：标题「举报」、说明 `举报内容会由管理员核实处理`；原因行（`report-option`，选中加 `report-option--active`，点击 `setReason`）；`<Textarea className="report-detail" maxlength={200} placeholder="补充说明（选填）" value={detail} onInput={(e) => setDetail(e.detail.value)} />`；按钮行「取消」（`onClose`）与「提交举报」（`disabled={!reason || submitting}`）。
- `index.scss`：遮罩全屏半透明；底部面板圆角白底、内边距 + safe-area；选项行 28px 文本、选中改主题色 `#1f6feb` 并加边框/圆角；detail 输入框边框圆角；按钮样式协调（取消灰底、提交主题色）。

- [ ] **Step 2: Article detail page entry**

`src/pages/post/index.tsx`：
- import `ReportSheet`；状态 `const [reportOpen, setReportOpen] = useState(false);`
- `requireLogin` 的 action 类型扩展为 `"点赞" | "收藏" | "举报"`。
- 在 `post-article` 末尾（作者简介块之后、`</View>` 之前）加右对齐「举报文章」：

```tsx
<Text
  className="post-report"
  onClick={() => {
    if (!getStoredToken()) {
      requireLogin("举报");
      return;
    }
    setReportOpen(true);
  }}
>
  举报文章
</Text>
```

- 在 Fragment 末尾（`post-action-bar` 之后、TOC 遮罩同级）渲染：

```tsx
<ReportSheet
  visible={reportOpen}
  targetType="post"
  targetId={post.id}
  onClose={() => setReportOpen(false)}
/>
```

- `src/pages/post/index.scss` 追加 `.post-report { display: block; margin-top: 32px; text-align: right; font-size: 24px; color: #9ca3af; }`。

- [ ] **Step 3: Comment section entry**

`src/components/CommentSection/index.tsx`：
- import `ReportSheet`；`requireLogin` 的 action 类型扩展为 `"回复" | "评论" | "举报"`；新增 state `const [reportTarget, setReportTarget] = useState<ApiComment | null>(null);`
- 顶级评论操作行：在「回复」之后追加：

```tsx
{!comment.canDelete ? (
  <Text className="comment-report-btn" onClick={() => handleReport(comment)}>
    举报
  </Text>
) : null}
```

- 回复项操作行：`reply.canDelete ? 删除 : (<View className="comment-actions"><Text className="comment-report-btn" onClick={() => handleReport(reply)}>举报</Text></View>)`。
- `handleReport(comment: ApiComment)`：

```ts
const handleReport = (comment: ApiComment) => {
  if (!getStoredToken()) {
    setLoggedIn(false);
    requireLogin("举报");
    return;
  }
  setReportTarget(comment);
};
```

- 组件末尾（`comment-section` 的 `</View>` 内或外）渲染：

```tsx
<ReportSheet
  visible={reportTarget !== null}
  targetType="comment"
  targetId={reportTarget?.id ?? ""}
  onClose={() => setReportTarget(null)}
/>
```

- `src/components/CommentSection/index.scss` 追加 `.comment-report-btn { font-size: 24px; color: #9ca3af; margin-left: 32px; }`。

- [ ] **Step 4: Update `README.md`（小程序仓库）**

功能说明区追加：

```markdown
- 内容举报：文章详情页底部可「举报文章」，评论区的他人评论（含回复）可「举报」；需登录，选择原因（垃圾广告 / 人身攻击或骚扰 / 违法违规 / 其他）并可填写补充说明，同一内容同一用户只能举报一次；管理员在后台「内容举报」查看与处理。
```

- [ ] **Step 5: Verify**

Run（小程序仓库）：`npm test && npm run build:weapp && npm run smoke:runtime`
Expected: PASS、构建成功、`APP_LOADED_OK`。

- [ ] **Step 6: Commit**（在小程序仓库）

```bash
git add src/components/ReportSheet src/pages/post/index.tsx src/pages/post/index.scss src/components/CommentSection/index.tsx src/components/CommentSection/index.scss README.md
git commit -m "feat: add report sheet and report entries in mini program" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## 最终验证（全部任务完成后）

- 主仓库：`npm test && npx tsc --noEmit && npm run build` 全部通过；`npx prisma migrate status` 最新。
- 小程序仓库：`npm test && npm run build:weapp && npm run smoke:runtime` 全部通过。
- 微信开发者工具人工验证（spec 第 5 节）：未登录点「举报文章」/评论「举报」弹登录引导；登录后打开举报弹层，未选原因不能提交，提交成功 toast 并关闭；重复举报提示「你已举报过该内容」；本人评论不显示「举报」；后台能看到新举报并可标记处理 / 删除。
