import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany, findFirst, findUnique, postFindMany, postCount } = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  findUnique: vi.fn(),
  postFindMany: vi.fn(),
  postCount: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  db: {
    tag: { findMany },
    post: { findFirst, findUnique, findMany: postFindMany, count: postCount },
  },
}));

import { getPostViewCount, getPosts, getPublicTags, getPublishedPostBySlug } from "./posts";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getPublicTags", () => {
  it("drops tags without published posts and sorts by postCount desc then name asc", async () => {
    findMany.mockResolvedValue([
      { id: "t1", name: "React", slug: "react", description: null, color: "#0ea5e9", posts: [{ postId: "p1" }] },
      { id: "t2", name: "CSS", slug: "css", description: "样式", color: "#db2777", posts: [{ postId: "p2" }, { postId: "p3" }] },
      { id: "t3", name: "草稿标签", slug: "draft-only", description: null, color: "#000000", posts: [] },
      { id: "t4", name: "Axios", slug: "axios", description: null, color: "#111111", posts: [{ postId: "p4" }] },
    ]);

    const result = await getPublicTags();

    expect(result).toEqual([
      { id: "t2", name: "CSS", slug: "css", description: "样式", color: "#db2777", postCount: 2 },
      { id: "t4", name: "Axios", slug: "axios", description: null, color: "#111111", postCount: 1 },
      { id: "t1", name: "React", slug: "react", description: null, color: "#0ea5e9", postCount: 1 },
    ]);
    const args = findMany.mock.calls[0][0];
    expect(args.select.posts.where).toEqual({ post: { published: true } });
  });
});

describe("getPublishedPostBySlug", () => {
  it("filters by slug and published: true", async () => {
    findFirst.mockResolvedValue(null);
    await getPublishedPostBySlug("frontend-trends-2027-draft");
    expect(findFirst.mock.calls[0][0].where).toEqual({
      slug: "frontend-trends-2027-draft",
      published: true,
    });
  });
});

describe("getPostViewCount", () => {
  it("returns the stored count or null when the post is missing", async () => {
    findUnique.mockResolvedValueOnce({ viewCount: 42 });
    await expect(getPostViewCount("p1")).resolves.toBe(42);
    findUnique.mockResolvedValueOnce(null);
    await expect(getPostViewCount("missing")).resolves.toBeNull();
  });
});

describe("getPosts sort and featured", () => {
  it("orders by viewCount desc for hot and filters featured", async () => {
    postFindMany.mockResolvedValue([]);
    postCount.mockResolvedValue(0);

    await getPosts({ published: true, sort: "hot", featured: true });

    const args = postFindMany.mock.calls[0][0];
    expect(args.where).toEqual({ published: true, featured: true });
    expect(args.orderBy).toEqual([{ viewCount: "desc" }, { publishedAt: "desc" }]);
  });

  it("keeps the default latest ordering without sort", async () => {
    postFindMany.mockResolvedValue([]);
    postCount.mockResolvedValue(0);

    await getPosts({ published: true });

    const args = postFindMany.mock.calls[0][0];
    expect(args.orderBy).toEqual({ publishedAt: "desc" });
    expect(args.where).toEqual({ published: true });
  });
});
