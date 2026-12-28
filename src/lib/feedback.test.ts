import { describe, expect, it } from "vitest";
import { formatFeedbackUser } from "./feedback";

describe("formatFeedbackUser", () => {
  it("labels guests when there is no linked user", () => {
    expect(formatFeedbackUser(null)).toBe("游客");
  });

  it("prefers name then email for linked users", () => {
    expect(formatFeedbackUser({ name: "微信用户", email: null })).toBe("微信用户");
    expect(formatFeedbackUser({ name: null, email: "a@b.c" })).toBe("a@b.c");
    expect(formatFeedbackUser({ name: "微信用户", email: "a@b.c" })).toBe("微信用户");
  });

  it("still labels linked users without name or email as logged in", () => {
    expect(formatFeedbackUser({ name: null, email: null })).toBe("已登录用户");
  });
});
