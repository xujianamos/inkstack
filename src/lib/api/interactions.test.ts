import { beforeEach, describe, expect, it, vi } from "vitest";

const { like, bookmark, post } = vi.hoisted(() => ({
  like: { count: vi.fn(), findUnique: vi.fn(), create: vi.fn(), delete: vi.fn() },
  bookmark: {
    count: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
    findMany: vi.fn(),
  },
  post: { findFirst: vi.fn() },
}));

vi.mock("@/lib/db", () => ({ db: { like, bookmark, post } }));

import {
  findPublishedPostIdBySlug,
  getBookmarkedPosts,
  getPostInteractionState,
  togglePostBookmark,
  togglePostLike,
} from "./interactions";

const createdAt = new Date("2026-12-01T00:00:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getPostInteractionState", () => {
  it("returns counts and false flags for guests without per-user queries", async () => {
    like.count.mockResolvedValue(5);
    bookmark.count.mockResolvedValue(2);

    await expect(getPostInteractionState("p1", null)).resolves.toEqual({
      likeCount: 5,
      bookmarkCount: 2,
      liked: false,
      bookmarked: false,
    });
    expect(like.findUnique).not.toHaveBeenCalled();
    expect(bookmark.findUnique).not.toHaveBeenCalled();
  });

  it("returns per-user flags when logged in", async () => {
    like.count.mockResolvedValue(5);
    bookmark.count.mockResolvedValue(2);
    like.findUnique.mockResolvedValue({ userId: "u1", postId: "p1" });
    bookmark.findUnique.mockResolvedValue(null);

    await expect(getPostInteractionState("p1", "u1")).resolves.toEqual({
      likeCount: 5,
      bookmarkCount: 2,
      liked: true,
      bookmarked: false,
    });
    expect(like.findUnique).toHaveBeenCalledWith({
      where: { userId_postId: { userId: "u1", postId: "p1" } },
    });
  });
});

describe("togglePostLike", () => {
  it("creates a like when missing", async () => {
    like.findUnique.mockResolvedValue(null);
    like.create.mockResolvedValue({});
    like.count.mockResolvedValue(1);

    await expect(togglePostLike("u1", "p1")).resolves.toEqual({ liked: true, likeCount: 1 });
    expect(like.create).toHaveBeenCalledWith({ data: { userId: "u1", postId: "p1" } });
  });

  it("deletes a like when present", async () => {
    like.findUnique.mockResolvedValue({ userId: "u1", postId: "p1" });
    like.delete.mockResolvedValue({});
    like.count.mockResolvedValue(0);

    await expect(togglePostLike("u1", "p1")).resolves.toEqual({ liked: false, likeCount: 0 });
    expect(like.delete).toHaveBeenCalledWith({
      where: { userId_postId: { userId: "u1", postId: "p1" } },
    });
  });

  it("treats a duplicate create (P2002) as liked", async () => {
    like.findUnique.mockResolvedValue(null);
    like.create.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
    like.count.mockResolvedValue(1);

    await expect(togglePostLike("u1", "p1")).resolves.toEqual({ liked: true, likeCount: 1 });
  });

  it("treats a missing delete (P2025) as not liked", async () => {
    like.findUnique.mockResolvedValue({ userId: "u1", postId: "p1" });
    like.delete.mockRejectedValue(Object.assign(new Error("missing"), { code: "P2025" }));
    like.count.mockResolvedValue(0);

    await expect(togglePostLike("u1", "p1")).resolves.toEqual({ liked: false, likeCount: 0 });
  });

  it("rethrows unexpected errors", async () => {
    like.findUnique.mockResolvedValue(null);
    like.create.mockRejectedValue(new Error("boom"));

    await expect(togglePostLike("u1", "p1")).rejects.toThrow("boom");
  });
});

describe("togglePostBookmark", () => {
  it("creates and deletes a bookmark", async () => {
    bookmark.findUnique.mockResolvedValue(null);
    bookmark.create.mockResolvedValue({});
    bookmark.count.mockResolvedValue(1);
    await expect(togglePostBookmark("u1", "p1")).resolves.toEqual({
      bookmarked: true,
      bookmarkCount: 1,
    });

    bookmark.findUnique.mockResolvedValue({ userId: "u1", postId: "p1" });
    bookmark.delete.mockResolvedValue({});
    bookmark.count.mockResolvedValue(0);
    await expect(togglePostBookmark("u1", "p1")).resolves.toEqual({
      bookmarked: false,
      bookmarkCount: 0,
    });
  });
});

describe("getBookmarkedPosts", () => {
  it("queries published bookmarks newest first and maps post summaries", async () => {
    bookmark.findMany.mockResolvedValue([
      {
        post: {
          id: "p1",
          title: "标题",
          slug: "hello",
          excerpt: null,
          coverImage: null,
          publishedAt: createdAt,
          createdAt,
          readingTime: 8,
          viewCount: 10,
          tags: [{ tag: { id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" } }],
          author: { name: "陈博", image: null },
        },
      },
    ]);
    bookmark.count.mockResolvedValue(11);

    await expect(getBookmarkedPosts("u1", { page: 2, pageSize: 10 })).resolves.toEqual({
      posts: [
        {
          id: "p1",
          title: "标题",
          slug: "hello",
          excerpt: null,
          coverImage: null,
          publishedAt: createdAt,
          createdAt,
          readingTime: 8,
          viewCount: 10,
          tags: [{ tag: { id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" } }],
          author: { name: "陈博", image: null },
        },
      ],
      pagination: { page: 2, pageSize: 10, total: 11, totalPages: 2 },
    });

    const args = bookmark.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ userId: "u1", post: { published: true } });
    expect(args.orderBy).toEqual({ createdAt: "desc" });
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
    expect(bookmark.count).toHaveBeenCalledWith({
      where: { userId: "u1", post: { published: true } },
    });
  });
});

describe("findPublishedPostIdBySlug", () => {
  it("looks up only published posts and returns the id or null", async () => {
    post.findFirst.mockResolvedValueOnce({ id: "p1" });
    await expect(findPublishedPostIdBySlug("hello")).resolves.toBe("p1");
    expect(post.findFirst).toHaveBeenCalledWith({
      where: { slug: "hello", published: true },
      select: { id: true },
    });

    post.findFirst.mockResolvedValueOnce(null);
    await expect(findPublishedPostIdBySlug("draft")).resolves.toBeNull();
  });
});
