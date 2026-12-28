import { describe, expect, it } from "vitest";
import {
  parseAuthorId,
  parsePaginationQuery,
  parsePostListQuery,
  parsePostSlug,
  parseRelatedLimit,
} from "./params";

describe("parsePostListQuery", () => {
  it("applies defaults for empty params", () => {
    expect(parsePostListQuery(new URLSearchParams())).toEqual({
      ok: true,
      data: { page: 1, pageSize: 10 },
    });
  });

  it("treats blank tag/search as omitted", () => {
    expect(parsePostListQuery(new URLSearchParams("tag=%20&search="))).toEqual({
      ok: true,
      data: { page: 1, pageSize: 10 },
    });
  });

  it("parses page, pageSize, tag and search", () => {
    expect(
      parsePostListQuery(new URLSearchParams("page=2&pageSize=20&tag=nextjs&search=cache")),
    ).toEqual({ ok: true, data: { page: 2, pageSize: 20, tag: "nextjs", search: "cache" } });
  });

  it.each(["0", "-1", "1.5", "abc"])("rejects invalid page %s", (page) => {
    expect(parsePostListQuery(new URLSearchParams({ page })).ok).toBe(false);
  });

  it.each(["0", "21", "abc"])("rejects invalid pageSize %s", (pageSize) => {
    expect(parsePostListQuery(new URLSearchParams({ pageSize })).ok).toBe(false);
  });

  it("rejects invalid tag characters", () => {
    expect(parsePostListQuery(new URLSearchParams({ tag: "Next.js" })).ok).toBe(false);
    expect(parsePostListQuery(new URLSearchParams({ tag: "a".repeat(51) })).ok).toBe(false);
  });

  it("enforces the 100-char search limit after trimming", () => {
    expect(parsePostListQuery(new URLSearchParams({ search: "a".repeat(101) })).ok).toBe(false);
    expect(parsePostListQuery(new URLSearchParams({ search: ` ${"a".repeat(100)} ` })).ok).toBe(true);
  });
});

describe("parsePaginationQuery", () => {
  it("applies defaults", () => {
    expect(parsePaginationQuery(new URLSearchParams())).toEqual({
      ok: true,
      data: { page: 1, pageSize: 10 },
    });
  });

  it("parses valid values", () => {
    expect(parsePaginationQuery(new URLSearchParams("page=2&pageSize=20"))).toEqual({
      ok: true,
      data: { page: 2, pageSize: 20 },
    });
  });

  it.each(["0", "-1", "1.5", "abc"])("rejects invalid page %s", (page) => {
    expect(parsePaginationQuery(new URLSearchParams({ page })).ok).toBe(false);
  });

  it.each(["0", "21", "abc"])("rejects invalid pageSize %s", (pageSize) => {
    expect(parsePaginationQuery(new URLSearchParams({ pageSize })).ok).toBe(false);
  });
});

describe("parsePostSlug", () => {
  it("accepts a normal slug", () => {
    expect(parsePostSlug("nextjs-16-cache-components-guide")).toEqual({
      ok: true,
      data: "nextjs-16-cache-components-guide",
    });
  });

  it.each(["", "   ", "a".repeat(201)])("rejects invalid slug %j", (slug) => {
    expect(parsePostSlug(slug).ok).toBe(false);
  });
});

describe("parsePostListQuery sort and featured", () => {
  it("accepts sort and featured values", () => {
    expect(
      parsePostListQuery(new URLSearchParams("sort=hot&featured=true")),
    ).toEqual({ ok: true, data: { page: 1, pageSize: 10, sort: "hot", featured: true } });
    expect(
      parsePostListQuery(new URLSearchParams("sort=latest&featured=false")),
    ).toEqual({ ok: true, data: { page: 1, pageSize: 10, sort: "latest", featured: false } });
  });

  it("omits sort and featured when absent", () => {
    expect(parsePostListQuery(new URLSearchParams())).toEqual({
      ok: true,
      data: { page: 1, pageSize: 10 },
    });
    expect(parsePostListQuery(new URLSearchParams("sort=%20&featured="))).toEqual({
      ok: true,
      data: { page: 1, pageSize: 10 },
    });
  });

  it.each(["bad", "HOT", "1"])("rejects invalid sort %s", (sort) => {
    expect(parsePostListQuery(new URLSearchParams({ sort })).ok).toBe(false);
  });

  it.each(["yes", "1", "TRUE"])("rejects invalid featured %s", (featured) => {
    expect(parsePostListQuery(new URLSearchParams({ featured })).ok).toBe(false);
  });
});

describe("parseRelatedLimit", () => {
  it("defaults to 5", () => {
    expect(parseRelatedLimit(new URLSearchParams())).toEqual({ ok: true, data: 5 });
  });

  it("parses valid limits", () => {
    expect(parseRelatedLimit(new URLSearchParams("limit=1"))).toEqual({ ok: true, data: 1 });
    expect(parseRelatedLimit(new URLSearchParams("limit=10"))).toEqual({ ok: true, data: 10 });
  });

  it.each(["0", "11", "1.5", "abc"])("rejects invalid limit %s", (limit) => {
    expect(parseRelatedLimit(new URLSearchParams({ limit })).ok).toBe(false);
  });
});

describe("parseAuthorId", () => {
  it("accepts a normal id", () => {
    expect(parseAuthorId("clxxxxxxxxxxxxxxxxx")).toEqual({
      ok: true,
      data: "clxxxxxxxxxxxxxxxxx",
    });
  });

  it.each(["", "   ", "a".repeat(101)])("rejects invalid author id %j", (id) => {
    expect(parseAuthorId(id).ok).toBe(false);
  });
});
