import { beforeEach, describe, expect, it, vi } from "vitest";

const { postFindMany, postCount, userFindUnique } = vi.hoisted(() => ({
  postFindMany: vi.fn(),
  postCount: vi.fn(),
  userFindUnique: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    post: { findMany: postFindMany, count: postCount },
    user: { findUnique: userFindUnique },
  },
}));

import { getAuthorPosts, getAuthorProfile, getRelatedPosts } from "./discovery";

const createdAt = new Date("2026-12-01T00:00:00.000Z");

const postRow = {
  id: "p2",
  title: "相关文章",
  slug: "related-post",
  excerpt: null,
  coverImage: null,
  publishedAt: createdAt,
  createdAt,
  readingTime: 5,
  viewCount: 2,
  tags: [{ tag: { id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" } }],
  author: { name: "陈博", image: null },
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getRelatedPosts", () => {
  it("queries published posts sharing tags and excludes the current post", async () => {
    postFindMany.mockResolvedValue([postRow]);
    await expect(getRelatedPosts("p1", ["t1", "t2"], 5)).resolves.toEqual([postRow]);

    const args = postFindMany.mock.calls[0][0];
    expect(args.where).toEqual({
      published: true,
      id: { not: "p1" },
      tags: { some: { tagId: { in: ["t1", "t2"] } } },
    });
    expect(args.orderBy).toEqual({ publishedAt: "desc" });
    expect(args.take).toBe(5);
  });
});

describe("getAuthorProfile", () => {
  it("loads the user and counts published posts", async () => {
    userFindUnique.mockResolvedValue({ id: "u1", name: "陈博", image: "/images/a.svg", bio: "简介" });
    postCount.mockResolvedValue(3);

    await expect(getAuthorProfile("u1")).resolves.toEqual({
      id: "u1",
      name: "陈博",
      image: "/images/a.svg",
      bio: "简介",
      postCount: 3,
    });
    expect(userFindUnique).toHaveBeenCalledWith({
      where: { id: "u1" },
      select: { id: true, name: true, image: true, bio: true },
    });
    expect(postCount).toHaveBeenCalledWith({ where: { authorId: "u1", published: true } });
  });

  it("returns null when the user is missing", async () => {
    userFindUnique.mockResolvedValue(null);
    await expect(getAuthorProfile("missing")).resolves.toBeNull();
    expect(postCount).not.toHaveBeenCalled();
  });
});

describe("getAuthorPosts", () => {
  it("queries published posts by the author newest first", async () => {
    postFindMany.mockResolvedValue([postRow]);
    postCount.mockResolvedValue(1);

    await expect(getAuthorPosts("u1", { page: 2, pageSize: 10 })).resolves.toEqual({
      posts: [postRow],
      pagination: { page: 2, pageSize: 10, total: 1, totalPages: 1 },
    });

    const args = postFindMany.mock.calls[0][0];
    expect(args.where).toEqual({ authorId: "u1", published: true });
    expect(args.orderBy).toEqual({ publishedAt: "desc" });
    expect(args.skip).toBe(10);
    expect(args.take).toBe(10);
  });
});
