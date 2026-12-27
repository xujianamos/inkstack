import { beforeEach, describe, expect, it, vi } from "vitest";

const { cacheLife, cacheTag } = vi.hoisted(() => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
}));
vi.mock("next/cache", () => ({ cacheLife, cacheTag }));

const { getPosts, getPublicTags, getPublishedPostBySlug } = vi.hoisted(() => ({
  getPosts: vi.fn(),
  getPublicTags: vi.fn(),
  getPublishedPostBySlug: vi.fn(),
}));
vi.mock("@/lib/posts", () => ({ getPosts, getPublicTags, getPublishedPostBySlug }));

import {
  getCachedPosts,
  getCachedPublishedPostBySlug,
  getCachedPublicTags,
} from "./queries";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("cached query wrappers", () => {
  it("getCachedPosts forwards options and tags the posts cache", async () => {
    const result = { posts: [], pagination: { page: 1, pageSize: 10, total: 0, totalPages: 0 } };
    getPosts.mockResolvedValue(result);

    await expect(
      getCachedPosts({ page: 1, pageSize: 10, tagSlug: "nextjs", search: "cache", published: true }),
    ).resolves.toBe(result);
    expect(getPosts).toHaveBeenCalledWith({
      page: 1,
      pageSize: 10,
      tagSlug: "nextjs",
      search: "cache",
      published: true,
    });
    expect(cacheTag).toHaveBeenCalledWith("posts");
    expect(cacheLife).toHaveBeenCalledWith({ revalidate: 3600, stale: 3600, expire: 86400 });
  });

  it("getCachedPublicTags and getCachedPublishedPostBySlug tag the posts cache", async () => {
    getPublicTags.mockResolvedValue([]);
    getPublishedPostBySlug.mockResolvedValue(null);

    await getCachedPublicTags();
    await getCachedPublishedPostBySlug("hello");

    expect(getPublicTags).toHaveBeenCalledTimes(1);
    expect(getPublishedPostBySlug).toHaveBeenCalledWith("hello");
    expect(cacheTag).toHaveBeenCalledTimes(2);
    expect(cacheTag).toHaveBeenNthCalledWith(1, "posts");
    expect(cacheTag).toHaveBeenNthCalledWith(2, "posts");
  });
});
