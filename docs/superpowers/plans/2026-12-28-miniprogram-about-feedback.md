# 小程序「关于 / 协议 / 反馈」Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新增小程序「关于」「隐私政策」「用户协议」「反馈与建议」页面与入口，后端新增反馈提交接口、`Feedback` 表与管理后台「用户反馈」页面。

**Architecture:** 主仓库 `fullstack-blog` 新增 `Feedback` 模型迁移、`POST /api/v1/feedback` 路由（Bearer 可选）、后台 `/admin/feedback` 页面与删除 Server Action。小程序 `inkstack-miniprogram` 新增四个页面、「我的」页入口、`submitFeedback` 服务函数。

**Tech Stack:** Next.js 16 Route Handlers / Server Actions、Prisma 7、vitest；Taro 4 + React + TypeScript、vitest。

**Spec:** `docs/superpowers/specs/2026-12-28-miniprogram-about-feedback-design.md`

## Global Constraints

- 两个仓库：主仓库 `fullstack-blog/`（当前分支 `feat/miniprogram-about-feedback`）；小程序仓库 `../inkstack-miniprogram/`（分支 `feat/miniprogram`）。
- 反馈接口 Bearer 可选：`getApiUser` 为 null（无 token / 无效 / 过期）都按游客处理，**不返回 401**。
- 反馈校验：`content` trim 后 1–1000 字符（`"反馈内容不能为空"` / `"反馈内容不能超过 1000 字符"`）；`contact` 可选，trim 后 ≤100 字符（`"联系方式不能超过 100 个字符"`），trim 后空串存 `null`；无效 JSON → 400 `"无效的请求体"`；成功 200 `{ data: { received: true } }`；意外异常 500 `{ error: "提交失败，请稍后重试" }`。
- 迁移：`Feedback` 表 `feedbacks`（`userId` 可空、`content @db.Text`、`contact` 可空、`createdAt`，`@@index([createdAt])`），`User` 增加 `feedbacks Feedback[]`，`onDelete: SetNull`；Prisma 7 迁移后必须单独执行 `npx prisma generate`。
- 后台删除反馈：`checkAdmin()` 鉴权，成功删除写审计日志 `action: "feedback.delete"`；`/admin/feedback` 用 `connection()` + `requireAdmin("/admin/feedback")`（与 `/admin/logs` 一致）。
- 小程序页面：`pages/about`（关于）、`pages/privacy`（隐私政策静态页）、`pages/agreement`（用户协议静态页）、`pages/feedback`（反馈表单）；协议文本静态写在小程序内（要点见 Task 5）。
- 小程序内联样式中的字号必须用 `Taro.pxTransform(number)`（不要写死 `"26px"`，否则绕过后会放大 ~2 倍）。
- 每个任务只 `git add` 列出的文件，禁止 `git add -A`；commit message 以 `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>` 结尾。
- 小程序仓库开工前仍有未提交的无关文件（`babel.config.js`、`config/index.ts`、`project.config.json`、`src/pages/mine/index.config.ts`、`src/pages/mine/index.scss`、`design/`、`docs/`），不要动它们。

## Review Focus

- 反馈接口带无效 / 过期 token 时仍返回 200（`userId` 为 null），不返回 401（Task 2 测试）。
- `contact` 仅空白串时存 `null`；`content` / `contact` 首尾空白被 trim 后校验与存储（Task 2 测试）。
- 反馈内容或联系方式超长返回 400 且不写库（Task 2 测试）。
- 后台删除反馈在非管理员时被 `checkAdmin` 拒绝且不删除（Task 3 实现 + 构建检查；无 Server Action 测试设施）。
- 迁移 `feedbacks` 表 `createdAt` 非空带默认值、`userId` 可空且外键 `SET NULL`（Task 1 迁移 SQL 检查 + `prisma migrate status`）。

---

### Task 1: `Feedback` 数据模型与迁移

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_add_feedback/migration.sql`

**Interfaces:**
- Produces: Prisma 客户端 `db.feedback`（`Feedback` 模型，字段 `id/userId/content/contact/createdAt`，关系 `user`）。

- [ ] **Step 1: Update the Prisma schema**

`User` 模型关联区（`bookmarks Bookmark[]` 之后）增加：

```prisma
  feedbacks Feedback[]
```

文件末尾追加：

```prisma
// 用户反馈（小程序「反馈与建议」）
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

- [ ] **Step 2: Generate and apply the migration**

Run: `npx prisma migrate dev --name add_feedback`
Expected: 生成 `prisma/migrations/<timestamp>_add_feedback/migration.sql` 并应用成功。

若 `migrate dev` 因 shadow database 等原因失败，改为手写迁移文件（目录名当前时间戳），内容：

```sql
-- CreateTable
CREATE TABLE "feedbacks" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "content" TEXT NOT NULL,
    "contact" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feedbacks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "feedbacks_createdAt_idx" ON "feedbacks"("createdAt");

-- AddForeignKey
ALTER TABLE "feedbacks" ADD CONSTRAINT "feedbacks_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
```

然后 `npx prisma migrate deploy`。

- [ ] **Step 3: Regenerate Prisma client and verify**

Run: `npx prisma generate`
Run: `npx prisma migrate status` → 数据库 schema 已是最新。
检查迁移 SQL 包含 `CREATE TABLE "feedbacks"`、`createdAt` 的 `NOT NULL DEFAULT CURRENT_TIMESTAMP`、外键 `ON DELETE SET NULL`。
Run: `npm test && npx tsc --noEmit` → 全部 PASS。

- [ ] **Step 4: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat: add feedback model and migration" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 2: `POST /api/v1/feedback` 接口

**Files:**
- Create: `src/app/api/v1/feedback/route.ts`
- Test: `src/lib/api/feedback-routes.test.ts`

**Interfaces:**
- Consumes: `db`（`@/lib/db`）；`getApiUser`（`@/lib/api/client-auth`）；zod。
- Produces: `POST /api/v1/feedback` body `{ content, contact? }` → 200 `{ data: { received: true } }`；400 / 500 见约束。

- [ ] **Step 1: Write failing route tests** — 创建 `src/lib/api/feedback-routes.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({ getApiUser }));

const { createFeedback } = vi.hoisted(() => ({ createFeedback: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { feedback: { create: createFeedback } } }));

import { POST as postFeedback } from "@/app/api/v1/feedback/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER", wechatOpenId: "o-1" };

function jsonRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request(`${BASE}/api/v1/feedback`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  getApiUser.mockResolvedValue(null);
  createFeedback.mockResolvedValue({});
});

describe("POST /api/v1/feedback", () => {
  it("rejects an invalid json body with 400", async () => {
    const res = await postFeedback(
      new Request(`${BASE}/api/v1/feedback`, { method: "POST", body: "not-json" }),
    );
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的请求体" });
    expect(createFeedback).not.toHaveBeenCalled();
  });

  it("validates content and contact length", async () => {
    const blank = await postFeedback(jsonRequest({ content: "   " }));
    expect(blank.status).toBe(400);
    await expect(blank.json()).resolves.toEqual({ error: "反馈内容不能为空" });

    const missing = await postFeedback(jsonRequest({}));
    expect(missing.status).toBe(400);
    await expect(missing.json()).resolves.toEqual({ error: "反馈内容不能为空" });

    const long = await postFeedback(jsonRequest({ content: "a".repeat(1001) }));
    expect(long.status).toBe(400);
    await expect(long.json()).resolves.toEqual({ error: "反馈内容不能超过 1000 字符" });

    const longContact = await postFeedback(
      jsonRequest({ content: "很好用", contact: "a".repeat(101) }),
    );
    expect(longContact.status).toBe(400);
    await expect(longContact.json()).resolves.toEqual({ error: "联系方式不能超过 100 个字符" });
    expect(createFeedback).not.toHaveBeenCalled();
  });

  it("accepts guest feedback even with an invalid token", async () => {
    const res = await postFeedback(
      jsonRequest(
        { content: "  很好用  ", contact: "   " },
        { authorization: "Bearer invalid" },
      ),
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: { received: true } });
    expect(createFeedback).toHaveBeenCalledWith({
      data: { content: "很好用", contact: null, userId: null },
    });
  });

  it("associates feedback with the logged-in user and trims contact", async () => {
    getApiUser.mockResolvedValue(USER);
    const res = await postFeedback(jsonRequest({ content: "建议", contact: "  a@b.c  " }));
    expect(res.status).toBe(200);
    expect(createFeedback).toHaveBeenCalledWith({
      data: { content: "建议", contact: "a@b.c", userId: "u1" },
    });
  });

  it("returns 500 when saving fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    createFeedback.mockRejectedValue(new Error("db down"));
    const res = await postFeedback(jsonRequest({ content: "很好用" }));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "提交失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
```

Run: `npx vitest run src/lib/api/feedback-routes.test.ts`
Expected: FAIL（路由模块不存在）。

- [ ] **Step 2: Implement `src/app/api/v1/feedback/route.ts`**

```ts
import { z } from "zod";
import { db } from "@/lib/db";
import { getApiUser } from "@/lib/api/client-auth";

const bodySchema = z.object({
  content: z
    .string({ error: "反馈内容不能为空" })
    .trim()
    .min(1, "反馈内容不能为空")
    .max(1000, "反馈内容不能超过 1000 字符"),
  contact: z
    .string({ error: "联系方式格式无效" })
    .trim()
    .max(100, "联系方式不能超过 100 个字符")
    .optional(),
});

export async function POST(request: Request) {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ error: "无效的请求体" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "数据验证失败" },
      { status: 400 },
    );
  }

  try {
    const user = await getApiUser(request);
    const contact = parsed.data.contact ? parsed.data.contact.trim() || null : null;
    await db.feedback.create({
      data: {
        content: parsed.data.content,
        contact,
        userId: user?.id ?? null,
      },
    });
    return Response.json({ data: { received: true } });
  } catch (error) {
    console.error("Failed to create feedback:", error);
    return Response.json({ error: "提交失败，请稍后重试" }, { status: 500 });
  }
}
```

Run: `npx vitest run src/lib/api/feedback-routes.test.ts`
Expected: PASS。

- [ ] **Step 3: Commit**

```bash
git add src/app/api/v1/feedback/route.ts src/lib/api/feedback-routes.test.ts
git commit -m "feat: add feedback submission endpoint" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 3: 管理后台用户反馈页面与主仓库文档

**Files:**
- Create: `src/app/actions/feedback.ts`
- Create: `src/components/admin/DeleteFeedbackButton.tsx`
- Create: `src/app/admin/feedback/page.tsx`
- Modify: `src/components/admin/AdminNav.tsx`
- Modify: `src/app/admin/logs/page.tsx`
- Modify: `README.md`

**Interfaces:**
- Consumes: `checkAdmin`（`@/lib/admin`）、`recordAuditLog`（`@/lib/audit`）、`requireAdmin`（`@/lib/auth`）、`db`。
- Produces: `deleteFeedback(id: string): Promise<{ success: true; message: string } | { success: false; error: string }>`；`/admin/feedback` 页面；导航「用户反馈」。

- [ ] **Step 1: Server Action `src/app/actions/feedback.ts`**

```ts
"use server";

import { checkAdmin } from "@/lib/admin";
import { recordAuditLog } from "@/lib/audit";
import { db } from "@/lib/db";

export type FeedbackActionResult =
  | { success: true; message: string }
  | { success: false; error: string };

export async function deleteFeedback(id: string): Promise<FeedbackActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };
  if (!id) return { success: false, error: "缺少反馈 ID" };

  const feedback = await db.feedback.findUnique({
    where: { id },
    select: { id: true, content: true },
  });
  if (!feedback) return { success: false, error: "反馈不存在" };

  try {
    await db.feedback.delete({ where: { id } });
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "feedback.delete",
      target: id,
      detail: `删除反馈：${feedback.content.slice(0, 50)}`,
    });
    return { success: true, message: "反馈已删除" };
  } catch (error) {
    console.error("Failed to delete feedback:", error);
    return { success: false, error: "删除失败，请稍后重试" };
  }
}
```

- [ ] **Step 2: Client delete button `src/components/admin/DeleteFeedbackButton.tsx`**

参照 `DeletePostButton`：

```tsx
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { deleteFeedback } from "@/app/actions/feedback";

export function DeleteFeedbackButton({ feedbackId }: { feedbackId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleDelete = async () => {
    if (!window.confirm("确定要删除这条反馈吗？此操作不可恢复。")) {
      return;
    }
    setLoading(true);
    try {
      const result = await deleteFeedback(feedbackId);
      if (!result.success) {
        alert(result.error);
        return;
      }
      router.refresh();
    } catch (error) {
      console.error(error);
      alert("删除失败，请稍后重试");
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleDelete}
      disabled={loading}
      className="rounded border border-red-200 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
    >
      {loading ? "删除中..." : "删除"}
    </button>
  );
}
```

- [ ] **Step 3: Admin page `src/app/admin/feedback/page.tsx`**

```tsx
import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { DeleteFeedbackButton } from "@/components/admin/DeleteFeedbackButton";

export const metadata = {
  title: "用户反馈 - 管理后台",
};

const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export default function AdminFeedbackPage() {
  return (
    <Suspense fallback={<p className="text-gray-500">加载中...</p>}>
      <AdminFeedbackContent />
    </Suspense>
  );
}

async function AdminFeedbackContent() {
  await connection();
  await requireAdmin("/admin/feedback");

  const feedbacks = await db.feedback.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      content: true,
      contact: true,
      createdAt: true,
      user: { select: { name: true, email: true } },
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">用户反馈</h1>
        <p className="mt-1 text-sm text-gray-500">来自小程序「反馈与建议」的提交（最近 200 条）</p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/40">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-500 dark:border-gray-800 dark:bg-gray-900/60">
            <tr>
              <th className="px-4 py-3 font-medium">时间</th>
              <th className="px-4 py-3 font-medium">用户</th>
              <th className="px-4 py-3 font-medium">联系方式</th>
              <th className="px-4 py-3 font-medium">内容</th>
              <th className="px-4 py-3 font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {feedbacks.map((feedback) => (
              <tr key={feedback.id} className="hover:bg-gray-50/60 dark:hover:bg-gray-800/40">
                <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">
                  {dateTimeFormatter.format(feedback.createdAt)}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-sm">
                  {feedback.user?.name ?? feedback.user?.email ?? "游客"}
                </td>
                <td className="max-w-[180px] truncate px-4 py-3 text-sm text-gray-600 dark:text-gray-400">
                  {feedback.contact ?? "-"}
                </td>
                <td className="max-w-md px-4 py-3 text-sm text-gray-700 dark:text-gray-300">
                  <p className="whitespace-pre-wrap break-words">{feedback.content}</p>
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <DeleteFeedbackButton feedbackId={feedback.id} />
                </td>
              </tr>
            ))}
            {feedbacks.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-gray-500">
                  暂无反馈
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Navigation and log label**

- `src/components/admin/AdminNav.tsx`：在「系统」分组的 `items` 中（`/admin/settings` 之后、`/admin/logs` 之前或之后均可）增加：

```tsx
      {
        href: "/admin/feedback",
        label: "用户反馈",
        icon: (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden>
            <path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.5 8.6 8.6 0 0 1-3.9-.9L3 21l1.9-5.1A8.6 8.6 0 0 1 4 11.5 8.4 8.4 0 0 1 12.5 3 8.4 8.4 0 0 1 21 11.5z" />
          </svg>
        ),
      },
```

- `src/app/admin/logs/page.tsx` 的 `ACTION_LABELS` 增加：`"feedback.delete": "删除反馈",`。

- [ ] **Step 5: Update `README.md`（主仓库）**

- 接口表追加：`| POST /api/v1/feedback | 小程序反馈与建议提交（Bearer 可选；body { content, contact? }） |`
- 管理后台菜单表追加：`| 用户反馈 | /admin/feedback | 查看并删除小程序用户反馈 |`

- [ ] **Step 6: Run the full backend suite, typecheck and build**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: 全部通过。

- [ ] **Step 7: Commit**

```bash
git add src/app/actions/feedback.ts src/components/admin/DeleteFeedbackButton.tsx src/app/admin/feedback/page.tsx src/components/admin/AdminNav.tsx src/app/admin/logs/page.tsx README.md
git commit -m "feat: add admin feedback page and delete action" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 4: 小程序反馈接口层

以下任务的工作目录为 `../inkstack-miniprogram`。

**Files:**
- Modify: `src/services/api.ts`
- Modify: `src/services/api.test.ts`

**Interfaces:**
- Consumes: `requestJson`、`malformedPayload`（`src/services/api.ts` 内部）。
- Produces: `export async function submitFeedback(input: { content: string; contact?: string }, baseUrl?: string): Promise<void>`

- [ ] **Step 1: Add failing test** — `src/services/api.test.ts` 的 import 加入 `submitFeedback`，新增：

```ts
it("submits feedback and rejects unexpected payloads", async () => {
  requestJson.mockResolvedValueOnce({ data: { received: true } });
  await expect(
    submitFeedback({ content: "很好用", contact: "a@b.c" }, "https://x"),
  ).resolves.toBeUndefined();
  expect(requestJson).toHaveBeenCalledWith(
    "POST",
    "/api/v1/feedback",
    { content: "很好用", contact: "a@b.c" },
    "https://x",
  );

  requestJson.mockResolvedValueOnce({ data: { received: false } });
  const error = await submitFeedback({ content: "x" }, "https://x").catch((e) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error.message).toBe("数据格式异常，请稍后重试");
});
```

Run: `npx vitest run src/services/api.test.ts`
Expected: FAIL（函数未导出）。

- [ ] **Step 2: Implement `submitFeedback` in `src/services/api.ts`**

```ts
export async function submitFeedback(
  input: { content: string; contact?: string },
  baseUrl?: string,
): Promise<void> {
  const body = await requestJson<{ data: { received: boolean } }>(
    "POST",
    "/api/v1/feedback",
    { content: input.content, contact: input.contact },
    baseUrl,
  );
  if (!body?.data || body.data.received !== true) {
    throw malformedPayload();
  }
}
```

Run: `npx vitest run src/services/api.test.ts`
Expected: PASS。

- [ ] **Step 3: Commit**（在小程序仓库）

```bash
git add src/services/api.ts src/services/api.test.ts
git commit -m "feat: add feedback api service" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 5: 小程序关于 / 协议 / 反馈页面与入口

**Files:**
- Create: `src/pages/about/index.tsx`
- Create: `src/pages/about/index.config.ts`
- Create: `src/pages/about/index.scss`
- Create: `src/pages/privacy/index.tsx`
- Create: `src/pages/privacy/index.config.ts`
- Create: `src/pages/privacy/index.scss`
- Create: `src/pages/agreement/index.tsx`
- Create: `src/pages/agreement/index.config.ts`
- Create: `src/pages/agreement/index.scss`
- Create: `src/pages/feedback/index.tsx`
- Create: `src/pages/feedback/index.config.ts`
- Create: `src/pages/feedback/index.scss`
- Modify: `src/pages/mine/index.tsx`
- Modify: `src/app.config.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: `submitFeedback`（Task 4）；`fetchSite`；`ApiError`；`Taro`。
- Produces: 4 个页面与「我的」页入口；页面注册。

- [ ] **Step 1: About page**（`src/pages/about/index.tsx` + `index.config.ts` + `index.scss`）

- `index.config.ts`：`navigationBarTitleText: "关于"`。
- `index.tsx`：

```tsx
import { useEffect, useState } from "react";
import { Text, View } from "@tarojs/components";
import Taro from "@tarojs/taro";
import { fetchSite } from "@/services/api";
import "./index.scss";

function getAppVersion(): string {
  try {
    const info = Taro.getAccountInfoSync();
    return info?.miniProgram?.version || "1.0.0";
  } catch {
    return "1.0.0";
  }
}

export default function AboutPage() {
  const [siteTitle, setSiteTitle] = useState("墨栈博客");
  const [siteDescription, setSiteDescription] = useState("");
  const version = getAppVersion();

  useEffect(() => {
    fetchSite()
      .then((site) => {
        if (site.siteTitle) setSiteTitle(site.siteTitle);
        if (site.siteDescription) setSiteDescription(site.siteDescription);
      })
      .catch(() => {});
  }, []);

  return (
    <View className="about-page">
      <View className="about-card">
        <Text className="about-title">{siteTitle}</Text>
        {siteDescription ? <Text className="about-desc">{siteDescription}</Text> : null}
        <Text className="about-version">版本 {version}</Text>
      </View>

      <View className="about-links">
        <View
          className="about-link"
          onClick={() => Taro.navigateTo({ url: "/pages/privacy/index" })}
        >
          <Text className="about-link-text">隐私政策</Text>
          <Text className="about-link-arrow">›</Text>
        </View>
        <View
          className="about-link"
          onClick={() => Taro.navigateTo({ url: "/pages/agreement/index" })}
        >
          <Text className="about-link-text">用户协议</Text>
          <Text className="about-link-arrow">›</Text>
        </View>
        <View
          className="about-link"
          onClick={() => Taro.navigateTo({ url: "/pages/feedback/index" })}
        >
          <Text className="about-link-text">反馈与建议</Text>
          <Text className="about-link-arrow">›</Text>
        </View>
      </View>

      <Text className="about-footer">墨栈 InkStack</Text>
    </View>
  );
}
```

- `index.scss`：页面 `#f5f6f8` 背景、白色圆角卡片（标题 36px 加粗、描述 26px `#6b7280`、版本 24px `#9ca3af`）、链接列表（白底圆角行，右侧 `›`）、底部品牌文字居中。

- [ ] **Step 2: Privacy policy page**（`src/pages/privacy/index.tsx` + `index.config.ts` + `index.scss`）

- `index.config.ts`：`navigationBarTitleText: "隐私政策"`。
- `index.tsx`：静态文本段落（`View className="doc-page"`，每个小节 `<Text className="doc-heading">` + `<Text className="doc-paragraph">`），文本要点（可微调措辞，需覆盖以下内容）：

  1. 引言：本隐私政策说明「墨栈博客」微信小程序如何收集、使用、存储和删除你的信息。使用小程序即表示你同意本政策。
  2. 我们收集的信息：
     - 微信登录：你登录时通过微信授权获取你的微信用户标识（openid），用于识别账号；
     - 头像与昵称：由你在「我的」页面使用微信头像、昵称能力主动提供；
     - 手机号：由你主动授权提供（可选），用于账号绑定与安全；
     - 互动内容：你发表的评论、点赞、收藏、反馈内容；
     - 本地信息：浏览历史、搜索历史、字号偏好仅保存在你的设备本地，不会上传服务器（除非你主动提交反馈）。
  3. 信息的使用：提供登录、个人资料、评论 / 点赞 / 收藏等互动功能，以及回复你的反馈；评论与昵称提交前会经微信内容安全接口检测。
  4. 信息的存储与保护：账号与互动数据存储在服务端数据库中；我们采取合理的技术措施保护数据安全。
  5. 信息的删除：可在「我的」页面修改昵称 / 头像，或注销账号（注销后个人资料与登录信息将被删除）；反馈可通过「反馈与建议」申请删除。
  6. 第三方服务：微信登录、微信内容安全检测接口（由腾讯提供）。
  7. 联系我们：如有疑问或请求，请通过小程序内「反馈与建议」提交。
  8. 政策更新：本政策可能随功能调整而更新，更新后会在小程序内公示。

- `index.scss`：`.doc-page` 内边距、`#ffffff` 背景或 `#f5f6f8`；`.doc-heading` 30px 加粗 `#111827`；`.doc-paragraph` 26px `#4b5563` 行高 1.8、`white-space: pre-wrap`、段间距 20px。

- [ ] **Step 3: User agreement page**（`src/pages/agreement/index.tsx` + `index.config.ts` + `index.scss`）

- `index.config.ts`：`navigationBarTitleText: "用户协议"`。
- `index.tsx`：同样式静态段落，要点：

  1. 服务说明：本小程序为「墨栈博客」的内容浏览与互动入口，提供文章阅读、搜索、评论、点赞、收藏等能力。
  2. 账号与行为规范：你应妥善保管账号，不得利用小程序发布违法、侵权、广告推销、骚扰他人等内容；你发表的评论、昵称会经微信内容安全检测，违规内容可能被拒绝或删除。
  3. 内容与版权：小程序内文章内容版权归原作者所有，未经许可不得转载用于商业用途；你发表的评论内容授权我们在小程序内展示。
  4. 服务变更与免责：我们可能调整或中止部分功能；因不可抗力或第三方服务异常导致的服务中断不承担责任。
  5. 协议更新：协议可能随功能调整而更新，更新后在小程序内公示，继续使用视为接受更新后的协议。

- 样式复用 `.doc-page` 体系（可单独文件）。

- [ ] **Step 4: Feedback page**（`src/pages/feedback/index.tsx` + `index.config.ts` + `index.scss`）

- `index.config.ts`：`navigationBarTitleText: "反馈与建议"`。
- `index.tsx`：

```tsx
import { useState } from "react";
import { Button, Input, Text, Textarea, View } from "@tarojs/components";
import Taro from "@tarojs/taro";
import { submitFeedback } from "@/services/api";
import { ApiError } from "@/services/request";
import "./index.scss";

export default function FeedbackPage() {
  const [content, setContent] = useState("");
  const [contact, setContact] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (submitting) return;
    const trimmed = content.trim();
    if (!trimmed) {
      Taro.showToast({ title: "反馈内容不能为空", icon: "none" });
      return;
    }
    setSubmitting(true);
    try {
      const contactValue = contact.trim();
      await submitFeedback({
        content: trimmed,
        contact: contactValue ? contactValue : undefined,
      });
      setContent("");
      setContact("");
      Taro.showToast({ title: "感谢你的反馈", icon: "none" });
    } catch (e) {
      Taro.showToast({
        title: e instanceof ApiError ? e.message : "提交失败，请稍后重试",
        icon: "none",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View className="feedback-page">
      <Text className="feedback-tip">欢迎提出建议或报告问题；可不登录匿名反馈，登录后反馈会关联你的账号。</Text>
      <View className="feedback-field">
        <Text className="feedback-label">反馈内容</Text>
        <Textarea
          className="feedback-textarea"
          value={content}
          maxlength={1000}
          placeholder="请描述你的建议或遇到的问题（最多 1000 字）"
          onInput={(e) => setContent(e.detail.value)}
        />
      </View>
      <View className="feedback-field">
        <Text className="feedback-label">联系方式（选填）</Text>
        <Input
          className="feedback-input"
          value={contact}
          maxlength={100}
          placeholder="邮箱、微信号或手机号"
          onInput={(e) => setContact(e.detail.value)}
        />
      </View>
      <Button
        className="feedback-submit"
        disabled={submitting || content.trim() === ""}
        onClick={() => void handleSubmit()}
      >
        {submitting ? "提交中..." : "提交"}
      </Button>
    </View>
  );
}
```

- `index.scss`：页面 `#f5f6f8`、提示文字 24px `#6b7280`、字段卡片白底圆角（label 26px `#374151`、textarea 边框圆角 min-height 240px、input 边框圆角）、提交按钮主题色 `#1f6feb` 圆角 + disabled 半透明。

- [ ] **Step 5: Mine entries, page registration, README**

- `src/pages/mine/index.tsx`：
  - 已登录菜单卡片「浏览历史」行之后加入两行：

```tsx
<View
  className="mine-menu-row"
  onClick={() => Taro.navigateTo({ url: "/pages/feedback/index" })}
>
  <Text className="mine-menu-text">反馈与建议</Text>
  <Text className="mine-menu-arrow">›</Text>
</View>
<View
  className="mine-menu-row"
  onClick={() => Taro.navigateTo({ url: "/pages/about/index" })}
>
  <Text className="mine-menu-text">关于与协议</Text>
  <Text className="mine-menu-arrow">›</Text>
</View>
```

  - 未登录游客视图：「浏览历史」链接下方加一行「反馈与建议 · 关于与协议」：

```tsx
<View className="mine-guest-links" style={{ display: "flex", justifyContent: "center", marginTop: Taro.pxTransform(20) }}>
  <Text
    style={{ fontSize: Taro.pxTransform(26), color: "#1f6feb", marginRight: Taro.pxTransform(24) }}
    onClick={() => Taro.navigateTo({ url: "/pages/feedback/index" })}
  >
    反馈与建议
  </Text>
  <Text
    style={{ fontSize: Taro.pxTransform(26), color: "#1f6feb" }}
    onClick={() => Taro.navigateTo({ url: "/pages/about/index" })}
  >
    关于与协议
  </Text>
</View>
```

- `src/app.config.ts`：`pages` 注册 `"pages/about/index"`、`"pages/privacy/index"`、`"pages/agreement/index"`、`"pages/feedback/index"`（放在 `"pages/history/index"` 之后即可）。
- `README.md`（小程序）：追加 `- 关于与反馈：「我的」页提供「反馈与建议」「关于与协议」入口；反馈可不登录提交，管理后台可在「用户反馈」查看与删除；隐私政策与用户协议为小程序内静态页面。`

- [ ] **Step 6: Verify**

Run（小程序仓库）：`npm test && npm run build:weapp && npm run smoke:runtime`
Expected: 测试 PASS、构建成功、`APP_LOADED_OK`。

- [ ] **Step 7: Commit**（在小程序仓库）

```bash
git add src/pages/about src/pages/privacy src/pages/agreement src/pages/feedback src/pages/mine/index.tsx src/app.config.ts README.md
git commit -m "feat: add about, agreement and feedback pages to mini program" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## 最终验证（全部任务完成后）

- 主仓库：`npm test && npx tsc --noEmit && npm run build` 全部通过；`npx prisma migrate status` 显示最新。
- 小程序仓库：`npm test && npm run build:weapp && npm run smoke:runtime` 全部通过。
- 微信开发者工具人工验证（spec 第 5 节）：「我的」页登录 / 未登录都有「反馈与建议」「关于与协议」入口；关于页展示站点标题 / 描述与版本号，能进入隐私政策 / 用户协议 / 反馈；反馈表单空内容拦截、提交成功提示并清空、失败提示服务端错误；协议页面排版正常。
