# 小程序手机号换绑 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 允许已绑定手机号的用户通过 `POST /api/v1/me/phone` 换绑手机号，并在小程序端加确认交互。

**Architecture:** 主仓库 `fullstack-blog` 移除手机号路由中「已绑定直接 400」的拦截，其余占用校验与 P2002 处理保持不变；小程序 `inkstack-miniprogram` 在「我的」页换绑前增加确认弹窗并区分成功提示。

**Tech Stack:** Next.js 16 Route Handlers、Prisma、vitest；Taro 4 + React + TypeScript。

**Spec:** `docs/superpowers/specs/2026-12-28-miniprogram-phone-rebind-design.md`

## Global Constraints

- 两个仓库：主仓库 `fullstack-blog/`（分支 `feat/miniprogram-phone-rebind`）；小程序仓库 `../inkstack-miniprogram/`（分支 `feat/miniprogram`）。
- 不新增数据库迁移、不改其它接口与文案：401 `"请先登录"`、400 `"无效的手机号 code"`、502（微信返回的错误文案）、400 `"该手机号已绑定其他账号"`、500 `"绑定失败，请稍后重试"`。
- 同号码重复授权成功；号码被其他账号占用（查询或 P2002）仍 400。
- 小程序确认弹窗在拿到微信 code 之后、调用 `bindMyPhone` 之前；取消则不请求。
- 每个任务只 `git add` 列出的文件；commit message 以 `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>` 结尾。
- 小程序仓库既有未提交无关文件（`babel.config.js`、`config/index.ts`、`project.config.json`、`src/pages/mine/index.config.ts`、`src/pages/mine/index.scss`、`design/`、`docs/`）不要动。

## Review Focus

- 已绑定用户换绑成功后 `db.user.update` 写入新号码并返回新 `User`（Task 1 测试）。
- 换绑到其他账号已占用的号码 400 且不更新（Task 1 测试）。
- 非法 code / 微信失败 / 未登录仍按原状态码与文案返回（Task 1 既有 + 新增测试）。
- 小程序取消确认弹窗时不调用 `bindMyPhone`（Task 2 实现 + 构建检查；页面无单测设施）。

---

### Task 1: 放开手机号换绑并更新测试与文档

**Files:**
- Modify: `src/app/api/v1/me/phone/route.ts`
- Modify: `src/lib/api/auth-routes.test.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: 现有 `getPhoneNumber`、`db.user.findFirst/update`。
- Produces: `POST /api/v1/me/phone` 对已绑定用户也执行换绑流程，成功返回更新后的 `ApiUser`。

- [ ] **Step 1: Update tests to fail** — `src/lib/api/auth-routes.test.ts` 中把 `describe("POST /api/v1/me/phone")` 末尾的用例 `rejects binding when a phone is already set without calling wechat` 替换为：

```ts
  it("rebinds the phone for a user who already has one", async () => {
    getApiUser.mockResolvedValue({ ...USER, phone: "13800000000" });
    getPhoneNumber.mockResolvedValue({ ok: true, phone: "13900000000" });
    dbMock.findFirst.mockResolvedValue(null);
    dbMock.update.mockResolvedValue({ ...USER, phone: "13900000000" });

    const res = await bindPhoneRoute(jsonRequest(`${BASE}/api/v1/me/phone`, { code: "p1" }));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: { id: "u1", name: "微信用户", image: null, phone: "13900000000", role: "USER" },
    });
    expect(getPhoneNumber).toHaveBeenCalledWith("p1");
    expect(dbMock.findFirst).toHaveBeenCalledWith({
      where: { phone: "13900000000", NOT: { id: "u1" } },
      select: { id: true },
    });
    expect(dbMock.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { phone: "13900000000" },
    });
  });

  it("rejects a rebind to a phone owned by another account", async () => {
    getApiUser.mockResolvedValue({ ...USER, phone: "13800000000" });
    getPhoneNumber.mockResolvedValue({ ok: true, phone: "13900000000" });
    dbMock.findFirst.mockResolvedValueOnce({ id: "other" });

    const res = await bindPhoneRoute(jsonRequest(`${BASE}/api/v1/me/phone`, { code: "p1" }));

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "该手机号已绑定其他账号" });
    expect(dbMock.update).not.toHaveBeenCalled();
  });
```

Run: `npx vitest run src/lib/api/auth-routes.test.ts`
Expected: FAIL（当前路由对已绑定用户直接 400）。

- [ ] **Step 2: Implement the change in `src/app/api/v1/me/phone/route.ts`**

删除 POST 开头：

```ts
  if (user.phone) {
    return Response.json({ error: "已绑定手机号" }, { status: 400 });
  }
```

其余逻辑不变（鉴权 → body 校验 → `getPhoneNumber` → 占用查询 → 更新 → 序列化返回；P2002 处理 400）。

- [ ] **Step 3: Update `README.md`（主仓库）**

把 `POST /api/v1/me/phone` 行说明改为：

```markdown
| `POST /api/v1/me/phone` | body `{ code }`（`getPhoneNumber` 的 code）绑定或更换手机号，需企业主体小程序；新号码被其他账号占用时返回 400 `该手机号已绑定其他账号` |
```

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run src/lib/api/auth-routes.test.ts && npx tsc --noEmit`
Expected: PASS、无类型错误。

- [ ] **Step 5: Commit**

```bash
git add src/app/api/v1/me/phone/route.ts src/lib/api/auth-routes.test.ts README.md
git commit -m "feat: allow rebinding phone number" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

### Task 2: 小程序换绑确认与提示

以下任务的工作目录为 `../inkstack-miniprogram`。

**Files:**
- Modify: `src/pages/mine/index.tsx`
- Modify: `README.md`

**Interfaces:**
- Consumes: 现有 `bindMyPhone`、`user?.phone`。
- Produces: `handleGetPhoneNumber` 在换绑前确认并区分成功提示。

- [ ] **Step 1: Update `handleGetPhoneNumber` in `src/pages/mine/index.tsx`**

在 `if (busy) return;` 之前加入换绑确认，并把成功 toast 改为区分首次绑定 / 换绑：

```ts
    const hadPhone = Boolean(user?.phone);
    if (hadPhone) {
      const confirm = await Taro.showModal({
        title: "更换手机号",
        content: "确认更换已绑定的手机号吗？",
        confirmText: "确认更换",
      });
      if (!confirm.confirm) return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const updated = await bindMyPhone(code);
      setUser(updated);
      Taro.showToast({ title: hadPhone ? "手机号已更新" : "手机号已绑定", icon: "none" });
    } catch (err) {
      if (!handleAuthFailure(err)) showError(err, "绑定失败，请稍后重试");
    } finally {
      setBusy(false);
    }
```

- [ ] **Step 2: Update `README.md`（小程序仓库）**

把「授权手机号（`getPhoneNumber` → `POST /api/v1/me/phone`，需企业主体小程序且绑定后不可自助修改）」改为「绑定 / 更换手机号（`getPhoneNumber` → `POST /api/v1/me/phone`，需企业主体小程序；已绑定时再次授权可换绑，换绑前有确认弹窗）」。

- [ ] **Step 3: Verify**

Run（小程序仓库）：`npm test && npm run build:weapp && npm run smoke:runtime`
Expected: 测试 PASS、构建成功、`APP_LOADED_OK`。

- [ ] **Step 4: Commit**（在小程序仓库）

```bash
git add src/pages/mine/index.tsx README.md
git commit -m "feat: add phone rebind confirmation in mine page" -m "Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>"
```

---

## 最终验证（全部任务完成后）

- 主仓库：`npm test && npx tsc --noEmit` 通过。
- 小程序仓库：`npm test && npm run build:weapp && npm run smoke:runtime` 通过。
- 微信开发者工具人工验证：已绑定用户点「修改」→ 微信授权 → 出现「确认更换已绑定的手机号吗？」→ 确认后 toast「手机号已更新」，取消不发请求；首次绑定流程不变。
