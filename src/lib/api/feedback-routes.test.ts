import { beforeEach, describe, expect, it, vi } from "vitest";

const { getApiUser } = vi.hoisted(() => ({ getApiUser: vi.fn() }));
vi.mock("@/lib/api/client-auth", () => ({ getApiUser }));

const { createFeedback } = vi.hoisted(() => ({ createFeedback: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { feedback: { create: createFeedback } } }));

import { POST as postFeedback } from "@/app/api/v1/feedback/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER", wechatOpenId: "o-1" };

function jsonRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request(`${BASE}/api/v1/feedback`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  getApiUser.mockResolvedValue(null);
  createFeedback.mockResolvedValue({});
});

describe("POST /api/v1/feedback", () => {
  it("rejects an invalid json body with 400", async () => {
    const res = await postFeedback(
      new Request(`${BASE}/api/v1/feedback`, { method: "POST", body: "not-json" }),
    );
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "无效的请求体" });
    expect(createFeedback).not.toHaveBeenCalled();
  });

  it("validates content and contact length", async () => {
    const blank = await postFeedback(jsonRequest({ content: "   " }));
    expect(blank.status).toBe(400);
    await expect(blank.json()).resolves.toEqual({ error: "反馈内容不能为空" });

    const missing = await postFeedback(jsonRequest({}));
    expect(missing.status).toBe(400);
    await expect(missing.json()).resolves.toEqual({ error: "反馈内容不能为空" });

    const long = await postFeedback(jsonRequest({ content: "a".repeat(1001) }));
    expect(long.status).toBe(400);
    await expect(long.json()).resolves.toEqual({ error: "反馈内容不能超过 1000 字符" });

    const longContact = await postFeedback(
      jsonRequest({ content: "很好用", contact: "a".repeat(101) }),
    );
    expect(longContact.status).toBe(400);
    await expect(longContact.json()).resolves.toEqual({ error: "联系方式不能超过 100 个字符" });
    expect(createFeedback).not.toHaveBeenCalled();
  });

  it("accepts guest feedback even with an invalid token", async () => {
    const res = await postFeedback(
      jsonRequest(
        { content: "  很好用  ", contact: "   " },
        { authorization: "Bearer invalid" },
      ),
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ data: { received: true } });
    expect(createFeedback).toHaveBeenCalledWith({
      data: { content: "很好用", contact: null, userId: null },
    });
  });

  it("associates feedback with the logged-in user and trims contact", async () => {
    getApiUser.mockResolvedValue(USER);
    const res = await postFeedback(jsonRequest({ content: "建议", contact: "  a@b.c  " }));
    expect(res.status).toBe(200);
    expect(createFeedback).toHaveBeenCalledWith({
      data: { content: "建议", contact: "a@b.c", userId: "u1" },
    });
  });

  it("returns 500 when saving fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    createFeedback.mockRejectedValue(new Error("db down"));
    const res = await postFeedback(jsonRequest({ content: "很好用" }));
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ error: "提交失败，请稍后重试" });
    errorSpy.mockRestore();
  });
});
