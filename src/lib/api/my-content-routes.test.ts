import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({
  getApiUser,
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));

const { getLikedPosts, getMyComments } = vi.hoisted(() => ({
  getLikedPosts: vi.fn(),
  getMyComments: vi.fn(),
}));
vi.mock("@/lib/api/my-content", () => ({ getLikedPosts, getMyComments }));

import { GET as getMyLikesRoute } from "@/app/api/v1/me/likes/route";
import { GET as getMyCommentsRoute } from "@/app/api/v1/me/comments/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER", wechatOpenId: "o-1" };
const createdAt = new Date("2026-12-01T00:00:00.000Z");

const likedPost = {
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

describe("GET /api/v1/me/likes", () => {
  it("returns 401 without a valid token", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await getMyLikesRoute(new Request(`${BASE}/api/v1/me/likes`));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "请先登录" });
    expect(getLikedPosts).not.toHaveBeenCalled();
  });

  it("rejects invalid pagination with 400", async () => {
    const res = await getMyLikesRoute(new Request(`${BASE}/api/v1/me/likes?pageSize=21`));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "pageSize 取值范围为 1–20" });
    expect(getLikedPosts).not.toHaveBeenCalled();
  });

  it("returns serialized liked posts with pagination", async () => {
    getLikedPosts.mockResolvedValue({
      posts: [likedPost],
      pagination: { page: 2, pageSize: 5, total: 6, totalPages: 2 },
    });
    const res = await getMyLikesRoute(new Request(`${BASE}/api/v1/me/likes?page=2&pageSize=5`));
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
    expect(getLikedPosts).toHaveBeenCalledWith("u1", { page: 2, pageSize: 5 });
  });

  it("returns an empty page past the last page", async () => {
    getLikedPosts.mockResolvedValue({
      posts: [],
      pagination: { page: 5, pageSize: 10, total: 1, totalPages: 1 },
    });
    const res = await getMyLikesRoute(new Request(`${BASE}/api/v1/me/likes?page=5`));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ data: [] });
  });

  it("returns 500 when the query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getLikedPosts.mockRejectedValue(new Error("db down"));
    const res = await getMyLikesRoute(new Request(`${BASE}/api/v1/me/likes`));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "加载失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});

describe("GET /api/v1/me/comments", () => {
  it("returns 401 without a valid token", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await getMyCommentsRoute(new Request(`${BASE}/api/v1/me/comments`));
    expect(res.status).toBe(401);
    expect(getMyComments).not.toHaveBeenCalled();
  });

  it("rejects invalid pagination with 400", async () => {
    const res = await getMyCommentsRoute(new Request(`${BASE}/api/v1/me/comments?page=0`));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "page 参数无效" });
    expect(getMyComments).not.toHaveBeenCalled();
  });

  it("returns serialized my comments with pagination", async () => {
    getMyComments.mockResolvedValue({
      comments: [
        {
          id: "c1",
          content: "你好",
          createdAt: new Date("2026-12-02T00:00:00.000Z"),
          parentId: null,
          post: { slug: "hello", title: "标题" },
        },
      ],
      pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
    });
    const res = await getMyCommentsRoute(new Request(`${BASE}/api/v1/me/comments`));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: [
        {
          id: "c1",
          content: "你好",
          createdAt: "2026-12-02T00:00:00.000Z",
          parentId: null,
          post: { slug: "hello", title: "标题" },
        },
      ],
      pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
    });
    expect(getMyComments).toHaveBeenCalledWith("u1", { page: 1, pageSize: 10 });
  });

  it("returns 500 when the query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getMyComments.mockRejectedValue(new Error("db down"));
    const res = await getMyCommentsRoute(new Request(`${BASE}/api/v1/me/comments`));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "加载失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
