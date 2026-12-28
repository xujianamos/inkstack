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

const { exchangeCodeForSession, getPhoneNumber, msgSecCheck } = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(),
  getPhoneNumber: vi.fn(),
  msgSecCheck: vi.fn(),
}));
vi.mock("@/lib/wechat", () => ({ exchangeCodeForSession, getPhoneNumber, msgSecCheck }));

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
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER", wechatOpenId: "o-1" };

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
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_test");
  msgSecCheck.mockResolvedValue({ ok: true });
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

    const missing = await loginRoute(jsonRequest(`${BASE}/api/v1/auth/wechat/login`, {}));
    expect(missing.status).toBe(400);
    await expect(missing.json()).resolves.toEqual({ error: "无效的登录 code" });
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

    const missing = await patchMeRoute(jsonRequest(`${BASE}/api/v1/me`, {}));
    expect(missing.status).toBe(400);
    await expect(missing.json()).resolves.toEqual({ error: "昵称不能为空" });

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
    expect(msgSecCheck).toHaveBeenCalledWith("新昵称", "o-1", 1);
  });

  it("rejects nicknames that fail content security with 400", async () => {
    getApiUser.mockResolvedValue(USER);
    msgSecCheck.mockResolvedValue({ ok: false, rejected: true });
    const res = await patchMeRoute(jsonRequest(`${BASE}/api/v1/me`, { name: "坏昵称" }));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "昵称未通过安全检测，请修改后重试" });
    expect(dbMock.update).not.toHaveBeenCalled();
  });

  it("returns 502 when the content security service is unavailable", async () => {
    getApiUser.mockResolvedValue(USER);
    msgSecCheck.mockResolvedValue({ ok: false, rejected: false });
    const res = await patchMeRoute(jsonRequest(`${BASE}/api/v1/me`, { name: "新昵称" }));
    expect(res.status).toBe(502);
    await expect(res.json()).resolves.toEqual({ error: "内容安全检测失败，请稍后重试" });
    expect(dbMock.update).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/me/phone", () => {
  it("returns 401 when not authenticated", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await bindPhoneRoute(jsonRequest(`${BASE}/api/v1/me/phone`, { code: "p1" }));
    expect(res.status).toBe(401);
    expect(getPhoneNumber).not.toHaveBeenCalled();
  });

  it("rejects a missing phone code with a chinese error", async () => {
    getApiUser.mockResolvedValue(USER);
    const res = await bindPhoneRoute(jsonRequest(`${BASE}/api/v1/me/phone`, {}));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的手机号 code" });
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
