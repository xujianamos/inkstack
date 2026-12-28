import { beforeEach, describe, expect, it, vi } from "vitest";

const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({
  getApiUser,
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));

const { postFindFirst, commentFindUnique, createReport } = vi.hoisted(() => ({
  postFindFirst: vi.fn(),
  commentFindUnique: vi.fn(),
  createReport: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: {
    post: { findFirst: postFindFirst },
    comment: { findUnique: commentFindUnique },
    report: { create: createReport },
  },
}));

import { POST as postReportRoute } from "@/app/api/v1/reports/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER", wechatOpenId: "o-1" };

function jsonRequest(body: unknown) {
  return new Request(`${BASE}/api/v1/reports`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  getApiUser.mockResolvedValue(USER);
  createReport.mockResolvedValue({});
});

describe("POST /api/v1/reports", () => {
  it("returns 401 without a valid token", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await postReportRoute(jsonRequest({ targetType: "post", targetId: "p1", reason: "spam" }));
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: "请先登录" });
    expect(postFindFirst).not.toHaveBeenCalled();
  });

  it("rejects invalid json and invalid fields with 400", async () => {
    const badJson = await postReportRoute(
      new Request(`${BASE}/api/v1/reports`, { method: "POST", body: "not-json" }),
    );
    expect(badJson.status).toBe(400);
    await expect(badJson.json()).resolves.toEqual({ error: "无效的请求体" });

    const badType = await postReportRoute(
      jsonRequest({ targetType: "user", targetId: "x", reason: "spam" }),
    );
    expect(badType.status).toBe(400);
    await expect(badType.json()).resolves.toEqual({ error: "无效的举报对象" });

    const badReason = await postReportRoute(
      jsonRequest({ targetType: "post", targetId: "p1", reason: "hate" }),
    );
    expect(badReason.status).toBe(400);
    await expect(badReason.json()).resolves.toEqual({ error: "无效的举报原因" });

    const longDetail = await postReportRoute(
      jsonRequest({ targetType: "post", targetId: "p1", reason: "spam", detail: "a".repeat(201) }),
    );
    expect(longDetail.status).toBe(400);
    await expect(longDetail.json()).resolves.toEqual({ error: "补充说明不能超过 200 字符" });
    expect(createReport).not.toHaveBeenCalled();
  });

  it("returns 404 when the target is missing or not visible", async () => {
    postFindFirst.mockResolvedValueOnce(null);
    const missingPost = await postReportRoute(
      jsonRequest({ targetType: "post", targetId: "p-missing", reason: "spam" }),
    );
    expect(missingPost.status).toBe(404);
    await expect(missingPost.json()).resolves.toEqual({ error: "举报的内容不存在" });

    commentFindUnique.mockResolvedValueOnce(null);
    const missingComment = await postReportRoute(
      jsonRequest({ targetType: "comment", targetId: "c-missing", reason: "abuse" }),
    );
    expect(missingComment.status).toBe(404);
    await expect(missingComment.json()).resolves.toEqual({ error: "举报的内容不存在" });

    commentFindUnique.mockResolvedValueOnce({ id: "c1", approved: false, post: { published: true } });
    const hidden = await postReportRoute(
      jsonRequest({ targetType: "comment", targetId: "c1", reason: "abuse" }),
    );
    expect(hidden.status).toBe(404);

    commentFindUnique.mockResolvedValueOnce({ id: "c1", approved: true, post: { published: false } });
    const unpublishedPost = await postReportRoute(
      jsonRequest({ targetType: "comment", targetId: "c1", reason: "abuse" }),
    );
    expect(unpublishedPost.status).toBe(404);
    expect(createReport).not.toHaveBeenCalled();
  });

  it("creates a post report with trimmed optional detail", async () => {
    postFindFirst.mockResolvedValue({ id: "p1" });
    const res = await postReportRoute(
      jsonRequest({ targetType: "post", targetId: " p1 ", reason: "illegal", detail: "  含违规内容  " }),
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: { reported: true } });
    expect(postFindFirst).toHaveBeenCalledWith({
      where: { id: "p1", published: true },
      select: { id: true },
    });
    expect(createReport).toHaveBeenCalledWith({
      data: {
        reporterId: "u1",
        targetType: "post",
        targetId: "p1",
        reason: "illegal",
        detail: "含违规内容",
      },
    });
  });

  it("creates a comment report and stores blank detail as null", async () => {
    commentFindUnique.mockResolvedValue({ id: "c1", approved: true, post: { published: true } });
    const res = await postReportRoute(
      jsonRequest({ targetType: "comment", targetId: "c1", reason: "other", detail: "   " }),
    );
    expect(res.status).toBe(200);
    expect(createReport).toHaveBeenCalledWith({
      data: {
        reporterId: "u1",
        targetType: "comment",
        targetId: "c1",
        reason: "other",
        detail: null,
      },
    });
  });

  it("rejects a duplicate report (P2002)", async () => {
    postFindFirst.mockResolvedValue({ id: "p1" });
    createReport.mockRejectedValueOnce(Object.assign(new Error("unique"), { code: "P2002" }));
    const res = await postReportRoute(
      jsonRequest({ targetType: "post", targetId: "p1", reason: "spam" }),
    );
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "你已举报过该内容" });
  });

  it("returns 500 when saving fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    postFindFirst.mockResolvedValue({ id: "p1" });
    createReport.mockRejectedValue(new Error("db down"));
    const res = await postReportRoute(
      jsonRequest({ targetType: "post", targetId: "p1", reason: "spam" }),
    );
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "举报失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
