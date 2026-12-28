import { beforeEach, describe, expect, it, vi } from "vitest";

const { likeFindMany, likeCount, commentFindMany, commentCount } = vi.hoisted(() => ({
  likeFindMany: vi.fn(),
  likeCount: vi.fn(),
  commentFindMany: vi.fn(),
  commentCount: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    like: { findMany: likeFindMany, count: likeCount },
    comment: { findMany: commentFindMany, count: commentCount },
  },
}));

import { getLikedPosts, getMyComments } from "./my-content";

const createdAt = new Date("2026-12-01T00:00:00.000Z");
const commentAt = new Date("2026-12-02T00:00:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getLikedPosts", () => {
  it("queries published liked posts newest like first and maps post summaries", async () => {
    likeFindMany.mockResolvedValue([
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
    likeCount.mockResolvedValue(11);

    await expect(getLikedPosts("u1", { page: 2, pageSize: 10 })).resolves.toEqual({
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

    const args = likeFindMany.mock.calls[0][0];
    expect(args.where).toEqual({ userId: "u1", post: { published: true } });
    expect(args.orderBy).toEqual({ createdAt: "desc" });
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
    expect(likeCount).toHaveBeenCalledWith({
      where: { userId: "u1", post: { published: true } },
    });
  });
});

describe("getMyComments", () => {
  it("queries approved comments on published posts newest first", async () => {
    const rows = [
      {
        id: "c1",
        content: "你好",
        createdAt: commentAt,
        parentId: null,
        post: { slug: "hello", title: "标题" },
      },
    ];
    commentFindMany.mockResolvedValue(rows);
    commentCount.mockResolvedValue(5);

    await expect(getMyComments("u1", { page: 1, pageSize: 10 })).resolves.toEqual({
      comments: rows,
      pagination: { page: 1, pageSize: 10, total: 5, totalPages: 1 },
    });

    const args = commentFindMany.mock.calls[0][0];
    expect(args.where).toEqual({
      authorId: "u1",
      approved: true,
      post: { published: true },
    });
    expect(args.orderBy).toEqual({ createdAt: "desc" });
    expect(args.skip).toBe(0);
    expect(args.take).toBe(10);
    expect(args.select).toEqual({
      id: true,
      content: true,
      createdAt: true,
      parentId: true,
      post: { select: { slug: true, title: true } },
    });
    expect(commentCount).toHaveBeenCalledWith({
      where: { authorId: "u1", approved: true, post: { published: true } },
    });
  });
});
