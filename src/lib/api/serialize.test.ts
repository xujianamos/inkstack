import { describe, expect, it } from "vitest";
import {
  serializeAuthorProfile,
  serializeComment,
  serializeCommentThread,
  serializeMyComment,
  serializePostDetail,
  serializePostSummary,
  serializeSite,
  serializeTag,
  serializeUser,
} from "./serialize";

const BASE = "https://blog.example.com";
const tag = { id: "t1", name: "Next.js", slug: "nextjs", color: "#000000", description: null };
const cover = "https://abc.public.blob.vercel-storage.com/c.png";
const createdAt = new Date("2026-12-01T00:00:00.000Z");

const summarySource = {
  id: "p1",
  title: "标题",
  slug: "hello",
  excerpt: null,
  coverImage: cover,
  publishedAt: new Date("2026-12-20T01:00:00.000Z"),
  createdAt,
  readingTime: 8,
  viewCount: 1280,
  tags: [{ tag }],
  author: { name: "陈博", image: "/images/avatar-admin.svg" },
};

describe("serializePostSummary", () => {
  it("maps fields, flattens tags and normalizes urls", () => {
    expect(serializePostSummary(summarySource, { baseUrl: BASE })).toEqual({
      id: "p1",
      title: "标题",
      slug: "hello",
      excerpt: null,
      coverImage: `${BASE}/api/v1/images?url=${encodeURIComponent(cover)}`,
      publishedAt: "2026-12-20T01:00:00.000Z",
      createdAt: "2026-12-01T00:00:00.000Z",
      readingTime: 8,
      viewCount: 1280,
      tags: [{ id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" }],
      author: { name: "陈博", image: `${BASE}/images/avatar-admin.svg` },
    });
  });

  it("keeps null publishedAt and null coverImage", () => {
    const result = serializePostSummary(
      { ...summarySource, coverImage: null, publishedAt: null, tags: [], author: { name: null, image: null } },
      { baseUrl: BASE },
    );
    expect(result.coverImage).toBeNull();
    expect(result.publishedAt).toBeNull();
    expect(result.tags).toEqual([]);
    expect(result.author).toEqual({ name: null, image: null });
  });
});

describe("serializePostDetail", () => {
  it("keeps raw markdown content and uses the live viewCount", () => {
    const content = '# 标题\n\n<Callout type="info">\n提示\n</Callout>';
    const detail = serializePostDetail(
      {
        id: "p1",
        title: "标题",
        slug: "hello",
        content,
        excerpt: "摘要",
        coverImage: null,
        publishedAt: null,
        createdAt,
        updatedAt: new Date("2026-12-21T00:00:00.000Z"),
        readingTime: 8,
        tags: [{ tag }],
        author: { id: "u1", name: "陈博", image: null, bio: "简介" },
      },
      { baseUrl: BASE, viewCount: 42, likeCount: 7, bookmarkCount: 3, liked: true, bookmarked: false },
    );
    expect(detail.content).toBe(content);
    expect(detail.viewCount).toBe(42);
    expect(detail.likeCount).toBe(7);
    expect(detail.bookmarkCount).toBe(3);
    expect(detail.liked).toBe(true);
    expect(detail.bookmarked).toBe(false);
    expect(detail.publishedAt).toBeNull();
    expect(detail.updatedAt).toBe("2026-12-21T00:00:00.000Z");
    expect(detail.author).toEqual({ id: "u1", name: "陈博", image: null, bio: "简介" });
    expect(detail.tags).toEqual([{ id: "t1", name: "Next.js", slug: "nextjs", color: "#000000" }]);
  });
});

describe("serializeSite", () => {
  it("normalizes the default cover and keeps title/description", () => {
    expect(
      serializeSite(
        { siteTitle: "墨栈 InkStack", siteDescription: "desc", defaultCoverImage: "/images/cover.svg" },
        { baseUrl: BASE },
      ),
    ).toEqual({
      siteTitle: "墨栈 InkStack",
      siteDescription: "desc",
      defaultCoverImage: `${BASE}/images/cover.svg`,
    });
  });
});

describe("serializeTag", () => {
  it("keeps description and postCount", () => {
    expect(serializeTag({ ...tag, description: "描述", postCount: 3 })).toEqual({
      id: "t1",
      name: "Next.js",
      slug: "nextjs",
      color: "#000000",
      description: "描述",
      postCount: 3,
    });
  });
});

describe("serializeUser", () => {
  it("normalizes the avatar url and keeps profile fields", () => {
    expect(
      serializeUser(
        {
          id: "u1",
          name: "博主",
          image: "https://abc.public.blob.vercel-storage.com/avatars/a.png",
          phone: "13812345678",
          role: "USER",
        },
        { baseUrl: BASE },
      ),
    ).toEqual({
      id: "u1",
      name: "博主",
      image: `${BASE}/api/v1/images?url=${encodeURIComponent(
        "https://abc.public.blob.vercel-storage.com/avatars/a.png",
      )}`,
      phone: "13812345678",
      role: "USER",
    });
  });

  it("keeps null fields and relative avatar paths prefixed with base url", () => {
    expect(
      serializeUser(
        { id: "u2", name: null, image: "/images/a.svg", phone: null, role: "ADMIN" },
        { baseUrl: BASE },
      ),
    ).toEqual({
      id: "u2",
      name: null,
      image: `${BASE}/images/a.svg`,
      phone: null,
      role: "ADMIN",
    });
  });
});

describe("serializeComment", () => {
  it("normalizes the author image and copies canDelete", () => {
    const comment = {
      id: "c1",
      content: "你好",
      createdAt,
      authorId: "u1",
      author: { name: "微信用户", image: "/images/avatar-a.svg" },
    };
    expect(serializeComment(comment, { baseUrl: BASE, canDelete: true })).toEqual({
      id: "c1",
      content: "你好",
      createdAt: "2026-12-01T00:00:00.000Z",
      author: { name: "微信用户", image: `${BASE}/images/avatar-a.svg` },
      canDelete: true,
      replies: [],
    });
  });
});

describe("serializeCommentThread", () => {
  const reply = {
    id: "c2",
    content: "回复内容",
    createdAt: new Date("2026-12-02T00:00:00.000Z"),
    authorId: "u2",
    author: { name: null, image: null },
  };
  const thread = {
    id: "c1",
    content: "顶级评论",
    createdAt,
    authorId: "u1",
    author: { name: "微信用户", image: null },
    replies: [reply],
  };

  it("marks canDelete per author for the current user", () => {
    const result = serializeCommentThread(thread, { baseUrl: BASE, userId: "u1" });
    expect(result.canDelete).toBe(true);
    expect(result.replies).toHaveLength(1);
    expect(result.replies[0]).toEqual({
      id: "c2",
      content: "回复内容",
      createdAt: "2026-12-02T00:00:00.000Z",
      author: { name: null, image: null },
      canDelete: false,
      replies: [],
    });
  });

  it("marks all comments as non-deletable for guests", () => {
    const result = serializeCommentThread(thread, { baseUrl: BASE, userId: null });
    expect(result.canDelete).toBe(false);
    expect(result.replies[0].canDelete).toBe(false);
  });
});

describe("serializeMyComment", () => {
  it("serializes dates and keeps parentId and post info", () => {
    const createdAt = new Date("2026-12-02T00:00:00.000Z");
    expect(
      serializeMyComment({
        id: "c1",
        content: "你好",
        createdAt,
        parentId: "c0",
        post: { slug: "hello", title: "标题" },
      }),
    ).toEqual({
      id: "c1",
      content: "你好",
      createdAt: "2026-12-02T00:00:00.000Z",
      parentId: "c0",
      post: { slug: "hello", title: "标题" },
    });
  });
});

describe("serializeAuthorProfile", () => {
  it("normalizes the image and keeps fields", () => {
    expect(
      serializeAuthorProfile(
        { id: "u1", name: "陈博", image: "/images/avatar-admin.svg", bio: "简介", postCount: 3 },
        { baseUrl: BASE },
      ),
    ).toEqual({
      id: "u1",
      name: "陈博",
      image: `${BASE}/images/avatar-admin.svg`,
      bio: "简介",
      postCount: 3,
    });
  });
});
