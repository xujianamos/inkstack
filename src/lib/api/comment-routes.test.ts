import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { after } = vi.hoisted(() => ({ after: vi.fn() }));
vi.mock("next/server", () => ({ after }));

const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({
  getApiUser,
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));

const { findPublishedPostIdBySlug } = vi.hoisted(() => ({ findPublishedPostIdBySlug: vi.fn() }));
vi.mock("@/lib/api/interactions", () => ({ findPublishedPostIdBySlug }));

const { getApprovedComments, findCommentParent } = vi.hoisted(() => ({
  getApprovedComments: vi.fn(),
  findCommentParent: vi.fn(),
}));
vi.mock("@/lib/api/comments", () => ({ getApprovedComments, findCommentParent }));

const { msgSecCheck } = vi.hoisted(() => ({ msgSecCheck: vi.fn() }));
vi.mock("@/lib/wechat", () => ({ msgSecCheck }));

const { createComment } = vi.hoisted(() => ({ createComment: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { comment: { create: createComment } } }));

const { notifyCommentReply } = vi.hoisted(() => ({ notifyCommentReply: vi.fn(async () => {}) }));
vi.mock("@/lib/notify", () => ({ notifyCommentReply }));

import {
  GET as getCommentsRoute,
  POST as postCommentRoute,
} from "@/app/api/v1/posts/[slug]/comments/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER", wechatOpenId: "o-1" };
const createdAt = new Date("2026-12-02T00:00:00.000Z");

function params(slug: string) {
  return { params: Promise.resolve({ slug }) };
}

function jsonRequest(body: unknown) {
  return new Request(`${BASE}/api/v1/posts/hello/comments`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  after.mockImplementation(async (cb: () => Promise<void> | void) => {
    await cb();
  });
  vi.stubEnv("NEXT_PUBLIC_APP_URL", BASE);
  getApiUser.mockResolvedValue(null);
  findPublishedPostIdBySlug.mockResolvedValue("p1");
  getApprovedComments.mockResolvedValue([]);
  msgSecCheck.mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/v1/posts/[slug]/comments", () => {
  const threads = [
    {
      id: "c1",
      content: "顶级",
      createdAt,
      authorId: "u1",
      author: { name: "微信用户", image: "/images/a.svg" },
      replies: [
        {
          id: "c2",
          content: "回复",
          createdAt,
          authorId: "u2",
          author: { name: null, image: null },
        },
      ],
    },
  ];

  it("rejects an invalid slug with 400", async () => {
    const res = await getCommentsRoute(
      new Request(`${BASE}/api/v1/posts/x/comments`),
      params("a".repeat(201)),
    );
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的文章标识" });
  });

  it("returns 404 for missing or unpublished posts", async () => {
    findPublishedPostIdBySlug.mockResolvedValue(null);
    const res = await getCommentsRoute(new Request(`${BASE}/api/v1/posts/hello/comments`), params("hello"));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "文章不存在" });
  });

  it("returns threads with canDelete false for guests and invalid tokens", async () => {
    getApprovedComments.mockResolvedValue(threads);
    const res = await getCommentsRoute(
      new Request(`${BASE}/api/v1/posts/hello/comments`, {
        headers: { authorization: "Bearer invalid" },
      }),
      params("hello"),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data[0]).toMatchObject({
      id: "c1",
      canDelete: false,
      author: { name: "微信用户", image: `${BASE}/images/a.svg` },
      replies: [{ id: "c2", canDelete: false, replies: [] }],
    });
  });

  it("marks canDelete true for the author when authenticated", async () => {
    getApiUser.mockResolvedValue(USER);
    getApprovedComments.mockResolvedValue(threads);
    const res = await getCommentsRoute(new Request(`${BASE}/api/v1/posts/hello/comments`), params("hello"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data[0].canDelete).toBe(true);
    expect(body.data[0].replies[0].canDelete).toBe(false);
  });

  it("returns 500 when the query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getApprovedComments.mockRejectedValue(new Error("db down"));
    const res = await getCommentsRoute(new Request(`${BASE}/api/v1/posts/hello/comments`), params("hello"));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "加载失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});

describe("POST /api/v1/posts/[slug]/comments", () => {
  const created = {
    id: "c1",
    content: "你好",
    createdAt,
    authorId: "u1",
    author: { name: "微信用户", image: "/images/a.svg" },
  };

  it("returns 401 without a valid token", async () => {
    const res = await postCommentRoute(jsonRequest({ content: "你好" }), params("hello"));
    expect(res.status).toBe(401);
    expect(findPublishedPostIdBySlug).not.toHaveBeenCalled();
  });

  it("rejects an invalid slug with 400", async () => {
    getApiUser.mockResolvedValue(USER);
    const res = await postCommentRoute(jsonRequest({ content: "你好" }), params("a".repeat(201)));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的文章标识" });
  });

  it("rejects an invalid json body with 400", async () => {
    getApiUser.mockResolvedValue(USER);
    const res = await postCommentRoute(
      new Request(`${BASE}/api/v1/posts/hello/comments`, { method: "POST", body: "not-json" }),
      params("hello"),
    );
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的请求体" });
  });

  it("validates content length", async () => {
    getApiUser.mockResolvedValue(USER);
    const blank = await postCommentRoute(jsonRequest({ content: "   " }), params("hello"));
    expect(blank.status).toBe(400);
    await expect(blank.json()).resolves.toEqual({ error: "评论内容不能为空" });

    const missing = await postCommentRoute(jsonRequest({}), params("hello"));
    expect(missing.status).toBe(400);
    await expect(missing.json()).resolves.toEqual({ error: "评论内容不能为空" });

    const long = await postCommentRoute(jsonRequest({ content: "a".repeat(5001) }), params("hello"));
    expect(long.status).toBe(400);
    await expect(long.json()).resolves.toEqual({ error: "评论不能超过 5000 字符" });
  });

  it("returns 404 for missing or unpublished posts", async () => {
    getApiUser.mockResolvedValue(USER);
    findPublishedPostIdBySlug.mockResolvedValue(null);
    const res = await postCommentRoute(jsonRequest({ content: "你好" }), params("hello"));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "文章不存在" });
  });

  it("rejects replies to missing, hidden or cross-post parents", async () => {
    getApiUser.mockResolvedValue(USER);

    findCommentParent.mockResolvedValueOnce(null);
    const missing = await postCommentRoute(
      jsonRequest({ content: "回复", parentId: "missing" }),
      params("hello"),
    );
    expect(missing.status).toBe(400);
    await expect(missing.json()).resolves.toEqual({ error: "父评论不存在" });

    findCommentParent.mockResolvedValueOnce({ id: "c9", postId: "p-other", parentId: null, approved: true });
    const otherPost = await postCommentRoute(
      jsonRequest({ content: "回复", parentId: "c9" }),
      params("hello"),
    );
    expect(otherPost.status).toBe(400);

    findCommentParent.mockResolvedValueOnce({ id: "c9", postId: "p1", parentId: null, approved: false });
    const hidden = await postCommentRoute(
      jsonRequest({ content: "回复", parentId: "c9" }),
      params("hello"),
    );
    expect(hidden.status).toBe(400);
    expect(createComment).not.toHaveBeenCalled();
  });

  it("rejects replies to replies with 400", async () => {
    getApiUser.mockResolvedValue(USER);
    findCommentParent.mockResolvedValue({ id: "c2", postId: "p1", parentId: "c1", approved: true });
    const res = await postCommentRoute(
      jsonRequest({ content: "回复", parentId: "c2" }),
      params("hello"),
    );
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "只能回复一级评论" });
    expect(createComment).not.toHaveBeenCalled();
  });

  it("rejects risky content with 400 before creating", async () => {
    getApiUser.mockResolvedValue(USER);
    msgSecCheck.mockResolvedValue({ ok: false, rejected: true });
    const res = await postCommentRoute(jsonRequest({ content: "坏内容" }), params("hello"));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "评论内容未通过安全检测，请修改后重试" });
    expect(msgSecCheck).toHaveBeenCalledWith("坏内容", "o-1", 2);
    expect(createComment).not.toHaveBeenCalled();
  });

  it("returns 502 when the security service is unavailable or openid is missing", async () => {
    getApiUser.mockResolvedValue(USER);
    msgSecCheck.mockResolvedValue({ ok: false, rejected: false });
    const unavailable = await postCommentRoute(jsonRequest({ content: "你好" }), params("hello"));
    expect(unavailable.status).toBe(502);
    await expect(unavailable.json()).resolves.toEqual({ error: "内容安全检测失败，请稍后重试" });

    vi.clearAllMocks();
    getApiUser.mockResolvedValue({ ...USER, wechatOpenId: null });
    findPublishedPostIdBySlug.mockResolvedValue("p1");
    const noOpenid = await postCommentRoute(jsonRequest({ content: "你好" }), params("hello"));
    expect(noOpenid.status).toBe(502);
    expect(msgSecCheck).not.toHaveBeenCalled();
    expect(createComment).not.toHaveBeenCalled();
  });

  it("creates a top-level comment and trims its content", async () => {
    getApiUser.mockResolvedValue(USER);
    createComment.mockResolvedValue(created);
    const res = await postCommentRoute(jsonRequest({ content: "  你好  " }), params("hello"));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: {
        id: "c1",
        content: "你好",
        createdAt: "2026-12-02T00:00:00.000Z",
        author: { name: "微信用户", image: `${BASE}/images/a.svg` },
        canDelete: true,
        replies: [],
      },
    });
    expect(createComment).toHaveBeenCalledWith({
      data: { content: "你好", authorId: "u1", postId: "p1", parentId: undefined },
      include: { author: { select: { name: true, image: true } } },
    });
    expect(notifyCommentReply).not.toHaveBeenCalled();
  });

  it("creates a reply to a top-level comment", async () => {
    getApiUser.mockResolvedValue(USER);
    findCommentParent.mockResolvedValue({ id: "c1", postId: "p1", parentId: null, approved: true });
    createComment.mockResolvedValue({ ...created, content: "回复" });
    const res = await postCommentRoute(
      jsonRequest({ content: "回复", parentId: "c1" }),
      params("hello"),
    );
    expect(res.status).toBe(200);
    expect(createComment).toHaveBeenCalledWith({
      data: { content: "回复", authorId: "u1", postId: "p1", parentId: "c1" },
      include: { author: { select: { name: true, image: true } } },
    });
    expect(notifyCommentReply).toHaveBeenCalledWith({
      parentId: "c1",
      replierId: "u1",
      postId: "p1",
      slug: "hello",
      content: "回复",
    });
  });

  it("still succeeds when reply notification rejects", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getApiUser.mockResolvedValue(USER);
    findCommentParent.mockResolvedValue({ id: "c1", postId: "p1", parentId: null, approved: true });
    createComment.mockResolvedValue({ ...created, content: "回复" });
    notifyCommentReply.mockRejectedValueOnce(new Error("notify boom"));

    const res = await postCommentRoute(
      jsonRequest({ content: "回复", parentId: "c1" }),
      params("hello"),
    );
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(errorSpy).toHaveBeenCalled());
    errorSpy.mockRestore();
  });

  it("returns 500 when creating the comment fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getApiUser.mockResolvedValue(USER);
    createComment.mockRejectedValue(new Error("db down"));
    const res = await postCommentRoute(jsonRequest({ content: "你好" }), params("hello"));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "评论失败，请稍后重试" });
    errorSpy.mockRestore();
  });
  it("schedules reply notifications with after()", async () => {
    getApiUser.mockResolvedValue(USER);
    findCommentParent.mockResolvedValue({ id: "c1", postId: "p1", parentId: null, approved: true });
    createComment.mockResolvedValue({ ...created, content: "回复" });
    const res = await postCommentRoute(
      jsonRequest({ content: "回复", parentId: "c1" }),
      params("hello"),
    );
    expect(res.status).toBe(200);
    expect(after).toHaveBeenCalledTimes(1);
    expect(typeof after.mock.calls[0][0]).toBe("function");
  });
});
