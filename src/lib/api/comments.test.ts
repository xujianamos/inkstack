import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany, findUnique } = vi.hoisted(() => ({
  findMany: vi.fn(),
  findUnique: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: { comment: { findMany, findUnique } } }));

import { findCommentParent, getApprovedComments } from "./comments";

const createdAt = new Date("2026-12-01T00:00:00.000Z");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getApprovedComments", () => {
  it("queries approved top-level comments with approved replies oldest first", async () => {
    const rows = [
      {
        id: "c1",
        content: "顶级",
        createdAt,
        authorId: "u1",
        author: { name: "微信用户", image: null },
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
    findMany.mockResolvedValue(rows);

    await expect(getApprovedComments("p1")).resolves.toEqual(rows);
    const args = findMany.mock.calls[0][0];
    expect(args.where).toEqual({ postId: "p1", approved: true, parentId: null });
    expect(args.orderBy).toEqual({ createdAt: "asc" });
    expect(args.select.replies.where).toEqual({ approved: true });
    expect(args.select.replies.orderBy).toEqual({ createdAt: "asc" });
  });
});

describe("findCommentParent", () => {
  it("loads the parent comment fields used for reply validation", async () => {
    findUnique.mockResolvedValueOnce({ id: "c1", postId: "p1", parentId: null, approved: true });
    await expect(findCommentParent("c1")).resolves.toEqual({
      id: "c1",
      postId: "p1",
      parentId: null,
      approved: true,
    });
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: "c1" },
      select: { id: true, postId: true, parentId: true, approved: true },
    });

    findUnique.mockResolvedValueOnce(null);
    await expect(findCommentParent("missing")).resolves.toBeNull();
  });
});
