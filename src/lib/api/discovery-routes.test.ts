import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));

const { getCachedPublishedPostBySlug } = vi.hoisted(() => ({
  getCachedPublishedPostBySlug: vi.fn(),
}));
vi.mock("@/lib/api/queries", () => ({ getCachedPublishedPostBySlug }));

const { getRelatedPosts, getAuthorProfile, getAuthorPosts } = vi.hoisted(() => ({
  getRelatedPosts: vi.fn(),
  getAuthorProfile: vi.fn(),
  getAuthorPosts: vi.fn(),
}));
vi.mock("@/lib/api/discovery", () => ({ getRelatedPosts, getAuthorProfile, getAuthorPosts }));

import { GET as relatedRoute } from "@/app/api/v1/posts/[slug]/related/route";
import { GET as authorRoute } from "@/app/api/v1/authors/[id]/route";
import { GET as authorPostsRoute } from "@/app/api/v1/authors/[id]/posts/route";

const BASE = "https://blog.example.com";
const createdAt = new Date("2026-12-01T00:00:00.000Z");

const cachedPost = {
  id: "p1",
  title: "标题",
  slug: "hello",
  content: "# hi",
  excerpt: null,
  coverImage: null,
  publishedAt: createdAt,
  createdAt,
  updatedAt: createdAt,
  readingTime: 8,
  tags: [{ tag: { id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" } }],
  author: { id: "u1", name: "陈博", image: null, bio: null },
};

const relatedPost = {
  id: "p2",
  title: "相关文章",
  slug: "related-post",
  excerpt: null,
  coverImage: "/images/cover.svg",
  publishedAt: createdAt,
  createdAt,
  readingTime: 5,
  viewCount: 2,
  tags: [],
  author: { name: "陈博", image: null },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", BASE);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/v1/posts/[slug]/related", () => {
  it("rejects an invalid slug with 400", async () => {
    const res = await relatedRoute(new Request(`${BASE}/api/v1/posts/x/related`), {
      params: Promise.resolve({ slug: "a".repeat(201) }),
    });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的文章标识" });
  });

  it("rejects an invalid limit with 400 before querying", async () => {
    const res = await relatedRoute(new Request(`${BASE}/api/v1/posts/hello/related?limit=11`), {
      params: Promise.resolve({ slug: "hello" }),
    });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "limit 参数无效" });
    expect(getCachedPublishedPostBySlug).not.toHaveBeenCalled();
  });

  it("returns 404 for missing or unpublished posts", async () => {
    getCachedPublishedPostBySlug.mockResolvedValue(null);
    const res = await relatedRoute(new Request(`${BASE}/api/v1/posts/hello/related`), {
      params: Promise.resolve({ slug: "hello" }),
    });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "文章不存在" });
  });

  it("returns an empty list when the post has no tags", async () => {
    getCachedPublishedPostBySlug.mockResolvedValue({ ...cachedPost, tags: [] });
    const res = await relatedRoute(new Request(`${BASE}/api/v1/posts/hello/related`), {
      params: Promise.resolve({ slug: "hello" }),
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: [] });
    expect(getRelatedPosts).not.toHaveBeenCalled();
  });

  it("returns serialized related posts", async () => {
    getCachedPublishedPostBySlug.mockResolvedValue(cachedPost);
    getRelatedPosts.mockResolvedValue([relatedPost]);
    const res = await relatedRoute(new Request(`${BASE}/api/v1/posts/hello/related?limit=3`), {
      params: Promise.resolve({ slug: "hello" }),
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: [
        {
          id: "p2",
          title: "相关文章",
          slug: "related-post",
          excerpt: null,
          coverImage: `${BASE}/images/cover.svg`,
          publishedAt: "2026-12-01T00:00:00.000Z",
          createdAt: "2026-12-01T00:00:00.000Z",
          readingTime: 5,
          viewCount: 2,
          tags: [],
          author: { name: "陈博", image: null },
        },
      ],
    });
    expect(getRelatedPosts).toHaveBeenCalledWith("p1", ["t1"], 3);
  });

  it("returns 500 when the query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getCachedPublishedPostBySlug.mockResolvedValue(cachedPost);
    getRelatedPosts.mockRejectedValue(new Error("db down"));
    const res = await relatedRoute(new Request(`${BASE}/api/v1/posts/hello/related`), {
      params: Promise.resolve({ slug: "hello" }),
    });
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "加载失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});

describe("GET /api/v1/authors/[id]", () => {
  it("rejects an invalid id with 400", async () => {
    const res = await authorRoute(new Request(`${BASE}/api/v1/authors/x`), {
      params: Promise.resolve({ id: "   " }),
    });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的作者标识" });
  });

  it("returns 404 when the author is missing", async () => {
    getAuthorProfile.mockResolvedValue(null);
    const res = await authorRoute(new Request(`${BASE}/api/v1/authors/u-missing`), {
      params: Promise.resolve({ id: "u-missing" }),
    });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "作者不存在" });
  });

  it("returns the serialized author profile", async () => {
    getAuthorProfile.mockResolvedValue({
      id: "u1",
      name: "陈博",
      image: "/images/a.svg",
      bio: "简介",
      postCount: 3,
    });
    const res = await authorRoute(new Request(`${BASE}/api/v1/authors/u1`), {
      params: Promise.resolve({ id: "u1" }),
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: {
        id: "u1",
        name: "陈博",
        image: `${BASE}/images/a.svg`,
        bio: "简介",
        postCount: 3,
      },
    });
  });

  it("returns 500 when the query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getAuthorProfile.mockRejectedValue(new Error("db down"));
    const res = await authorRoute(new Request(`${BASE}/api/v1/authors/u1`), {
      params: Promise.resolve({ id: "u1" }),
    });
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "加载失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});

describe("GET /api/v1/authors/[id]/posts", () => {
  it("rejects invalid pagination with 400", async () => {
    const res = await authorPostsRoute(new Request(`${BASE}/api/v1/authors/u1/posts?pageSize=21`), {
      params: Promise.resolve({ id: "u1" }),
    });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "pageSize 取值范围为 1–20" });
    expect(getAuthorProfile).not.toHaveBeenCalled();
    expect(getAuthorPosts).not.toHaveBeenCalled();
  });

  it("returns 404 when the author is missing", async () => {
    getAuthorProfile.mockResolvedValue(null);
    const res = await authorPostsRoute(new Request(`${BASE}/api/v1/authors/u-missing/posts`), {
      params: Promise.resolve({ id: "u-missing" }),
    });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "作者不存在" });
    expect(getAuthorPosts).not.toHaveBeenCalled();
  });

  it("returns serialized author posts with pagination", async () => {
    getAuthorProfile.mockResolvedValue({ id: "u1", name: "陈博", image: null, bio: null, postCount: 1 });
    getAuthorPosts.mockResolvedValue({
      posts: [relatedPost],
      pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
    });
    const res = await authorPostsRoute(new Request(`${BASE}/api/v1/authors/u1/posts`), {
      params: Promise.resolve({ id: "u1" }),
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: [
        {
          id: "p2",
          title: "相关文章",
          slug: "related-post",
          excerpt: null,
          coverImage: `${BASE}/images/cover.svg`,
          publishedAt: "2026-12-01T00:00:00.000Z",
          createdAt: "2026-12-01T00:00:00.000Z",
          readingTime: 5,
          viewCount: 2,
          tags: [],
          author: { name: "陈博", image: null },
        },
      ],
      pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 },
    });
    expect(getAuthorPosts).toHaveBeenCalledWith("u1", { page: 1, pageSize: 10 });
  });

  it("returns 500 when the query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getAuthorProfile.mockResolvedValue({ id: "u1", name: "陈博", image: null, bio: null, postCount: 1 });
    getAuthorPosts.mockRejectedValue(new Error("db down"));
    const res = await authorPostsRoute(new Request(`${BASE}/api/v1/authors/u1/posts`), {
      params: Promise.resolve({ id: "u1" }),
    });
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "加载失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
