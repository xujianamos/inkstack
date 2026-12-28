import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { commentFindUnique, postFindUnique } = vi.hoisted(() => ({
  commentFindUnique: vi.fn(),
  postFindUnique: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  db: { comment: { findUnique: commentFindUnique }, post: { findUnique: postFindUnique } },
}));

const { sendSubscribeMessage } = vi.hoisted(() => ({ sendSubscribeMessage: vi.fn() }));
vi.mock("@/lib/wechat", () => ({ sendSubscribeMessage }));

import { buildReplyTemplateData, notifyCommentReply } from "./notify";

const input = {
  parentId: "c1",
  replierId: "u1",
  postId: "p1",
  slug: "hello world",
  content: "这是一条回复内容",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("WECHAT_SUBSCRIBE_TEMPLATE_REPLY", "tpl-1");
  sendSubscribeMessage.mockResolvedValue({ ok: true });
  commentFindUnique.mockResolvedValue({ authorId: "u2", author: { wechatOpenId: "o-2" } });
  postFindUnique.mockResolvedValue({ title: "文章标题" });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("buildReplyTemplateData", () => {
  it("truncates long title and content to 20 chars with an ellipsis and formats time", () => {
    const data = buildReplyTemplateData(
      "一二三四五六七八九十一二三四五六七八九十多余",
      "abcdefghijklmnopqrstuvwxyz",
      new Date(2026, 11, 28, 9, 5),
    );
    expect(data.thing2.value).toBe("一二三四五六七八九十一二三四五六七八九…");
    expect(data.thing2.value.length).toBe(20);
    expect(data.thing3.value).toBe("abcdefghijklmnopqrs…");
    expect(data.time1.value).toBe("2026-12-28 09:05");
  });

  it("keeps short values unchanged", () => {
    const data = buildReplyTemplateData("短标题", "短回复", new Date(2026, 0, 2, 3, 4));
    expect(data.thing2.value).toBe("短标题");
    expect(data.thing3.value).toBe("短回复");
    expect(data.time1.value).toBe("2026-01-02 03:04");
  });
});

describe("notifyCommentReply", () => {
  it("skips when the template id is not configured", async () => {
    vi.stubEnv("WECHAT_SUBSCRIBE_TEMPLATE_REPLY", "");
    await notifyCommentReply(input);
    expect(commentFindUnique).not.toHaveBeenCalled();
    expect(sendSubscribeMessage).not.toHaveBeenCalled();
  });

  it("skips when parent is missing, self-reply, or author has no openid", async () => {
    commentFindUnique.mockResolvedValueOnce(null);
    await notifyCommentReply(input);

    commentFindUnique.mockResolvedValueOnce({ authorId: "u1", author: { wechatOpenId: "o-2" } });
    await notifyCommentReply(input);

    commentFindUnique.mockResolvedValueOnce({ authorId: "u2", author: { wechatOpenId: null } });
    await notifyCommentReply(input);
    expect(sendSubscribeMessage).not.toHaveBeenCalled();
  });

  it("skips when the post is missing", async () => {
    postFindUnique.mockResolvedValue(null);
    await notifyCommentReply(input);
    expect(sendSubscribeMessage).not.toHaveBeenCalled();
  });

  it("sends the subscribe message with template data and encoded page", async () => {
    await notifyCommentReply(input);
    expect(commentFindUnique).toHaveBeenCalledWith({
      where: { id: "c1" },
      select: { authorId: true, author: { select: { wechatOpenId: true } } },
    });
    expect(postFindUnique).toHaveBeenCalledWith({
      where: { id: "p1" },
      select: { title: true },
    });
    expect(sendSubscribeMessage).toHaveBeenCalledWith({
      openid: "o-2",
      templateId: "tpl-1",
      page: "pages/post/index?slug=hello%20world",
      data: expect.objectContaining({
        thing2: { value: "文章标题" },
        thing3: { value: "这是一条回复内容" },
        time1: { value: expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/) },
      }),
    });
  });

  it("logs failures without throwing", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    sendSubscribeMessage.mockResolvedValueOnce({ ok: false, error: "发送订阅消息失败" });
    await expect(notifyCommentReply(input)).resolves.toBeUndefined();
    expect(errorSpy).toHaveBeenCalled();

    commentFindUnique.mockRejectedValueOnce(new Error("db down"));
    await expect(notifyCommentReply(input)).resolves.toBeUndefined();
    errorSpy.mockRestore();
  });
});
