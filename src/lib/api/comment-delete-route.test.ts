import { beforeEach, describe, expect, it, vi } from "vitest";

const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({
  getApiUser,
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));

const { findUnique, deleteMany, deleteComment, transaction } = vi.hoisted(() => ({
  findUnique: vi.fn(),
  deleteMany: vi.fn(),
  deleteComment: vi.fn(),
  transaction: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    comment: { findUnique, deleteMany, delete: deleteComment },
    $transaction: transaction,
  },
}));

import { DELETE as deleteCommentRoute } from "@/app/api/v1/comments/[id]/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER", wechatOpenId: "o-1" };

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

function deleteRequest() {
  return new Request(`${BASE}/api/v1/comments/c1`, { method: "DELETE" });
}

beforeEach(() => {
  vi.clearAllMocks();
  getApiUser.mockResolvedValue(USER);
  transaction.mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops));
  deleteMany.mockResolvedValue({ count: 1 });
  deleteComment.mockResolvedValue({});
});

describe("DELETE /api/v1/comments/[id]", () => {
  it("returns 401 without a valid token", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await deleteCommentRoute(deleteRequest(), params("c1"));
    expect(res.status).toBe(401);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("rejects a blank id with 400", async () => {
    const res = await deleteCommentRoute(deleteRequest(), params("   "));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的评论标识" });
  });

  it("returns 404 when the comment is missing", async () => {
    findUnique.mockResolvedValue(null);
    const res = await deleteCommentRoute(deleteRequest(), params("c1"));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "评论不存在" });
  });

  it("returns 403 when deleting someone else's comment", async () => {
    findUnique.mockResolvedValue({ id: "c1", authorId: "u2" });
    const res = await deleteCommentRoute(deleteRequest(), params("c1"));
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({ error: "无权删除该评论" });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("deletes the comment with its direct replies in a transaction", async () => {
    findUnique.mockResolvedValue({ id: "c1", authorId: "u1" });
    const res = await deleteCommentRoute(deleteRequest(), params("c1"));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: { deleted: true } });
    expect(deleteMany).toHaveBeenCalledWith({ where: { parentId: "c1" } });
    expect(deleteComment).toHaveBeenCalledWith({ where: { id: "c1" } });
    expect(transaction).toHaveBeenCalled();
  });

  it("returns 500 when the delete fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    findUnique.mockRejectedValue(new Error("db down"));
    const res = await deleteCommentRoute(deleteRequest(), params("c1"));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "删除失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
