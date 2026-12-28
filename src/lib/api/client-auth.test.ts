import { beforeEach, describe, expect, it, vi } from "vitest";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { user: { findUnique } } }));

const { verifyUserToken } = vi.hoisted(() => ({ verifyUserToken: vi.fn() }));
vi.mock("./tokens", () => ({ verifyUserToken }));

import { getApiUser, unauthorizedResponse } from "./client-auth";

const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER", wechatOpenId: "o-1" };

function req(authorization?: string) {
  return new Request("https://blog.example.com/api/v1/me", {
    headers: authorization ? { Authorization: authorization } : undefined,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getApiUser", () => {
  it("returns null without calling verify when the header is missing or not bearer", async () => {
    expect(await getApiUser(req())).toBeNull();
    expect(await getApiUser(req("Basic abc"))).toBeNull();
    expect(verifyUserToken).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("verifies the bearer token and loads the user", async () => {
    verifyUserToken.mockResolvedValue({ userId: "u1" });
    findUnique.mockResolvedValue(USER);
    await expect(getApiUser(req("Bearer token-1"))).resolves.toEqual(USER);
    expect(verifyUserToken).toHaveBeenCalledWith("token-1");
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: "u1" },
      select: { id: true, name: true, image: true, phone: true, role: true, wechatOpenId: true },
    });
  });

  it("returns null when the token is invalid or the user no longer exists", async () => {
    verifyUserToken.mockResolvedValue(null);
    expect(await getApiUser(req("Bearer bad"))).toBeNull();
    expect(findUnique).not.toHaveBeenCalled();

    verifyUserToken.mockResolvedValue({ userId: "gone" });
    findUnique.mockResolvedValue(null);
    expect(await getApiUser(req("Bearer gone-token"))).toBeNull();
  });
});

describe("unauthorizedResponse", () => {
  it("returns a 401 json error", async () => {
    const res = unauthorizedResponse();
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "请先登录" });
  });
});
