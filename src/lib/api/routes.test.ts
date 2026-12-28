import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }));
vi.mock("@/lib/settings", () => ({ getSiteSettings: vi.fn() }));
vi.mock("@/lib/api/queries", () => ({
  getCachedPosts: vi.fn(),
  getCachedPublicTags: vi.fn(),
  getCachedPublishedPostBySlug: vi.fn(),
}));
vi.mock("@/lib/posts", () => ({
  getPostViewCount: vi.fn(),
  incrementViewCount: vi.fn(async () => {}),
}));

const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({
  getApiUser,
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));
const { getPostInteractionState } = vi.hoisted(() => ({ getPostInteractionState: vi.fn() }));
vi.mock("@/lib/api/interactions", () => ({ getPostInteractionState }));

import { GET as getPostDetail } from "@/app/api/v1/posts/[slug]/route";
import { GET as getPostsRoute } from "@/app/api/v1/posts/route";
import { GET as getSiteRoute } from "@/app/api/v1/site/route";
import { GET as getTagsRoute } from "@/app/api/v1/tags/route";
import { getCachedPosts, getCachedPublishedPostBySlug, getCachedPublicTags } from "@/lib/api/queries";
import { getPostViewCount, incrementViewCount } from "@/lib/posts";
import { getSiteSettings } from "@/lib/settings";

const BASE = "https://blog.example.com";
const createdAt = "2026-12-01T00:00:00.000Z";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", BASE);
  getApiUser.mockResolvedValue(null);
  getPostInteractionState.mockResolvedValue({
    likeCount: 0,
    bookmarkCount: 0,
    liked: false,
    bookmarked: false,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/v1/site", () => {
  it("returns serialized site settings", async () => {
    vi.mocked(getSiteSettings).mockResolvedValue({
      siteTitle: "墨栈 InkStack",
      siteDescription: "desc",
      defaultCoverImage: "/images/cover.svg",
      navLinks: [{ label: "首页", href: "/" }],
    });
    const res = await getSiteRoute();
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: {
        siteTitle: "墨栈 InkStack",
        siteDescription: "desc",
        defaultCoverImage: `${BASE}/images/cover.svg`,
      },
    });
  });
});

describe("GET /api/v1/tags", () => {
  it("returns tags with counts", async () => {
    vi.mocked(getCachedPublicTags).mockResolvedValue([
      { id: "t1", name: "Next.js", slug: "nextjs", description: null, color: "#000000", postCount: 2 },
    ]);
    const res = await getTagsRoute();
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: [{ id: "t1", name: "Next.js", slug: "nextjs", description: null, color: "#000000", postCount: 2 }],
    });
  });
});

describe("GET /api/v1/posts", () => {
  it("rejects invalid query with 400 without querying", async () => {
    const res = await getPostsRoute(new Request(`${BASE}/api/v1/posts?pageSize=21`));
    expect(res.status).toBe(400);
    expect(getCachedPosts).not.toHaveBeenCalled();
  });

  it("forwards filters and returns serialized list with pagination", async () => {
    vi.mocked(getCachedPosts).mockResolvedValue({
      posts: [
        {
          id: "p1",
          title: "标题",
          slug: "hello",
          excerpt: null,
          coverImage: "/images/cover.svg",
          publishedAt: new Date("2026-12-20T01:00:00.000Z"),
          createdAt: new Date(createdAt),
          readingTime: 8,
          viewCount: 10,
          tags: [{ tag: { id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" } }],
          author: { id: "u1", name: "陈博", image: null },
          _count: { comments: 0, likes: 0 },
        },
      ],
      pagination: { page: 2, pageSize: 5, total: 6, totalPages: 2 },
    } as never);

    const res = await getPostsRoute(
      new Request(`${BASE}/api/v1/posts?page=2&pageSize=5&tag=nextjs&search=cache`),
    );

    expect(res.status).toBe(200);
    expect(getCachedPosts).toHaveBeenCalledWith({
      page: 2,
      pageSize: 5,
      tagSlug: "nextjs",
      search: "cache",
      published: true,
    });
    const body = await res.json();
    expect(body.pagination).toEqual({ page: 2, pageSize: 5, total: 6, totalPages: 2 });
    expect(body.data[0]).toMatchObject({
      id: "p1",
      slug: "hello",
      coverImage: `${BASE}/images/cover.svg`,
      createdAt,
      tags: [{ id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" }],
      author: { name: "陈博", image: null },
    });
  });

  it("forwards sort and featured filters", async () => {
    vi.mocked(getCachedPosts).mockResolvedValue({
      posts: [],
      pagination: { page: 1, pageSize: 10, total: 0, totalPages: 0 },
    });
    const res = await getPostsRoute(new Request(`${BASE}/api/v1/posts?sort=hot&featured=true`));
    expect(res.status).toBe(200);
    expect(getCachedPosts).toHaveBeenCalledWith({
      page: 1,
      pageSize: 10,
      tagSlug: undefined,
      search: undefined,
      published: true,
      sort: "hot",
      featured: true,
    });
  });
});

describe("GET /api/v1/posts/[slug]", () => {
  const detailSource = {
    id: "p1",
    title: "标题",
    slug: "hello",
    content: "# 标题\n\n正文",
    excerpt: "摘要",
    coverImage: null,
    publishedAt: new Date("2026-12-20T01:00:00.000Z"),
    createdAt: new Date(createdAt),
    updatedAt: new Date("2026-12-21T00:00:00.000Z"),
    readingTime: 8,
    tags: [],
    author: { id: "u1", name: "陈博", image: null, bio: null },
  };

  it("returns 404 for missing or draft posts without incrementing views", async () => {
    vi.mocked(getCachedPublishedPostBySlug).mockResolvedValue(null);
    const res = await getPostDetail(
      new Request(`${BASE}/api/v1/posts/frontend-trends-2027-draft`),
      { params: Promise.resolve({ slug: "frontend-trends-2027-draft" }) },
    );
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "文章不存在" });
    expect(incrementViewCount).not.toHaveBeenCalled();
  });

  it("returns live pre-increment viewCount and increments asynchronously", async () => {
    vi.mocked(getCachedPublishedPostBySlug).mockResolvedValue(detailSource);
    vi.mocked(getPostViewCount).mockResolvedValue(42);

    const res = await getPostDetail(new Request(`${BASE}/api/v1/posts/hello`), {
      params: Promise.resolve({ slug: "hello" }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.content).toBe(detailSource.content);
    expect(body.data.viewCount).toBe(42);
    expect(incrementViewCount).toHaveBeenCalledWith("p1");
  });

  it("still returns 200 when incrementViewCount fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getCachedPublishedPostBySlug).mockResolvedValue(detailSource);
    vi.mocked(getPostViewCount).mockResolvedValue(42);
    vi.mocked(incrementViewCount).mockRejectedValueOnce(new Error("db down"));

    const res = await getPostDetail(new Request(`${BASE}/api/v1/posts/hello`), {
      params: Promise.resolve({ slug: "hello" }),
    });

    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(errorSpy).toHaveBeenCalled());
    errorSpy.mockRestore();
  });

  it("returns interaction counts and false flags for guests or invalid tokens", async () => {
    vi.mocked(getCachedPublishedPostBySlug).mockResolvedValue(detailSource);
    vi.mocked(getPostViewCount).mockResolvedValue(42);
    getPostInteractionState.mockResolvedValue({
      likeCount: 5,
      bookmarkCount: 2,
      liked: false,
      bookmarked: false,
    });

    const res = await getPostDetail(
      new Request(`${BASE}/api/v1/posts/hello`, {
        headers: { authorization: "Bearer invalid" },
      }),
      { params: Promise.resolve({ slug: "hello" }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toMatchObject({
      likeCount: 5,
      bookmarkCount: 2,
      liked: false,
      bookmarked: false,
    });
    expect(getPostInteractionState).toHaveBeenCalledWith("p1", null);
  });

  it("returns the current user's like and bookmark state", async () => {
    vi.mocked(getCachedPublishedPostBySlug).mockResolvedValue(detailSource);
    vi.mocked(getPostViewCount).mockResolvedValue(42);
    getApiUser.mockResolvedValue({
      id: "u1",
      name: "微信用户",
      image: null,
      phone: null,
      role: "USER",
    });
    getPostInteractionState.mockResolvedValue({
      likeCount: 5,
      bookmarkCount: 2,
      liked: true,
      bookmarked: true,
    });

    const res = await getPostDetail(new Request(`${BASE}/api/v1/posts/hello`), {
      params: Promise.resolve({ slug: "hello" }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toMatchObject({ liked: true, bookmarked: true });
    expect(getPostInteractionState).toHaveBeenCalledWith("p1", "u1");
  });
});
