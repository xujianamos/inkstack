import { beforeEach, describe, expect, it, vi } from "vitest";

const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({
  getApiUser,
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));

const { findPublishedPostIdBySlug, togglePostBookmark, togglePostLike } = vi.hoisted(() => ({
  findPublishedPostIdBySlug: vi.fn(),
  togglePostBookmark: vi.fn(),
  togglePostLike: vi.fn(),
}));
vi.mock("@/lib/api/interactions", () => ({
  findPublishedPostIdBySlug,
  togglePostBookmark,
  togglePostLike,
}));

import { POST as likeRoute } from "@/app/api/v1/posts/[slug]/like/route";
import { POST as bookmarkRoute } from "@/app/api/v1/posts/[slug]/bookmark/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER" };

function postRequest(path: string) {
  return new Request(`${BASE}${path}`, { method: "POST" });
}

function params(slug: string) {
  return { params: Promise.resolve({ slug }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  getApiUser.mockResolvedValue(USER);
});

describe("POST /api/v1/posts/[slug]/like", () => {
  it("returns 401 without a valid token and skips lookups", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await likeRoute(postRequest("/api/v1/posts/hello/like"), params("hello"));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "请先登录" });
    expect(findPublishedPostIdBySlug).not.toHaveBeenCalled();
  });

  it("rejects an invalid slug with 400", async () => {
    const res = await likeRoute(postRequest("/api/v1/posts/x/like"), params("a".repeat(201)));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的文章标识" });
  });

  it("returns 404 for missing or unpublished posts", async () => {
    findPublishedPostIdBySlug.mockResolvedValue(null);
    const res = await likeRoute(postRequest("/api/v1/posts/hello/like"), params("hello"));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "文章不存在" });
  });

  it("toggles the like with an empty request body", async () => {
    findPublishedPostIdBySlug.mockResolvedValue("p1");
    togglePostLike.mockResolvedValue({ liked: true, likeCount: 4 });
    const res = await likeRoute(postRequest("/api/v1/posts/hello/like"), params("hello"));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: { liked: true, likeCount: 4 } });
    expect(togglePostLike).toHaveBeenCalledWith("u1", "p1");
  });

  it("returns 500 when the toggle fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    findPublishedPostIdBySlug.mockResolvedValue("p1");
    togglePostLike.mockRejectedValue(new Error("db down"));
    const res = await likeRoute(postRequest("/api/v1/posts/hello/like"), params("hello"));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "操作失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});

describe("POST /api/v1/posts/[slug]/bookmark", () => {
  it("returns 401 without a valid token", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await bookmarkRoute(postRequest("/api/v1/posts/hello/bookmark"), params("hello"));
    expect(res.status).toBe(401);
  });

  it("returns 404 for missing or unpublished posts", async () => {
    findPublishedPostIdBySlug.mockResolvedValue(null);
    const res = await bookmarkRoute(postRequest("/api/v1/posts/hello/bookmark"), params("hello"));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "文章不存在" });
  });

  it("toggles the bookmark", async () => {
    findPublishedPostIdBySlug.mockResolvedValue("p1");
    togglePostBookmark.mockResolvedValue({ bookmarked: false, bookmarkCount: 2 });
    const res = await bookmarkRoute(postRequest("/api/v1/posts/hello/bookmark"), params("hello"));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: { bookmarked: false, bookmarkCount: 2 } });
    expect(togglePostBookmark).toHaveBeenCalledWith("u1", "p1");
  });

  it("returns 500 when the lookup throws", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    findPublishedPostIdBySlug.mockRejectedValue(new Error("db down"));
    const res = await bookmarkRoute(postRequest("/api/v1/posts/hello/bookmark"), params("hello"));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "操作失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
