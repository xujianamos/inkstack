import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({
  getApiUser,
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));

const { getBookmarkedPosts } = vi.hoisted(() => ({ getBookmarkedPosts: vi.fn() }));
vi.mock("@/lib/api/interactions", () => ({ getBookmarkedPosts }));

import { GET as bookmarksRoute } from "@/app/api/v1/me/bookmarks/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER" };
const createdAt = new Date("2026-12-01T00:00:00.000Z");

const bookmarkPost = {
  id: "p1",
  title: "标题",
  slug: "hello",
  excerpt: null,
  coverImage: "/images/cover.svg",
  publishedAt: createdAt,
  createdAt,
  readingTime: 8,
  viewCount: 10,
  tags: [],
  author: { name: "陈博", image: null },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", BASE);
  getApiUser.mockResolvedValue(USER);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/v1/me/bookmarks", () => {
  it("returns 401 without a valid token", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await bookmarksRoute(new Request(`${BASE}/api/v1/me/bookmarks`));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "请先登录" });
    expect(getBookmarkedPosts).not.toHaveBeenCalled();
  });

  it("rejects invalid pagination with 400", async () => {
    const res = await bookmarksRoute(new Request(`${BASE}/api/v1/me/bookmarks?pageSize=21`));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "pageSize 取值范围为 1–20" });
    expect(getBookmarkedPosts).not.toHaveBeenCalled();
  });

  it("returns serialized bookmarks with pagination", async () => {
    getBookmarkedPosts.mockResolvedValue({
      posts: [bookmarkPost],
      pagination: { page: 2, pageSize: 5, total: 6, totalPages: 2 },
    });
    const res = await bookmarksRoute(
      new Request(`${BASE}/api/v1/me/bookmarks?page=2&pageSize=5`),
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: [
        {
          id: "p1",
          title: "标题",
          slug: "hello",
          excerpt: null,
          coverImage: `${BASE}/images/cover.svg`,
          publishedAt: "2026-12-01T00:00:00.000Z",
          createdAt: "2026-12-01T00:00:00.000Z",
          readingTime: 8,
          viewCount: 10,
          tags: [],
          author: { name: "陈博", image: null },
        },
      ],
      pagination: { page: 2, pageSize: 5, total: 6, totalPages: 2 },
    });
    expect(getBookmarkedPosts).toHaveBeenCalledWith("u1", { page: 2, pageSize: 5 });
  });

  it("returns an empty page past the last page", async () => {
    getBookmarkedPosts.mockResolvedValue({
      posts: [],
      pagination: { page: 5, pageSize: 10, total: 1, totalPages: 1 },
    });
    const res = await bookmarksRoute(new Request(`${BASE}/api/v1/me/bookmarks?page=5`));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ data: [] });
  });

  it("returns 500 when the query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getBookmarkedPosts.mockRejectedValue(new Error("db down"));
    const res = await bookmarksRoute(new Request(`${BASE}/api/v1/me/bookmarks`));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "加载失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
