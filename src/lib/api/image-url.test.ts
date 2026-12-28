import { describe, expect, it } from "vitest";
import { isAllowedImageHost, normalizeImageUrl, validateProxyImageUrl } from "./image-url";

const BASE = "https://blog.example.com";

describe("isAllowedImageHost", () => {
  it("allows github avatars and vercel blob subdomains", () => {
    expect(isAllowedImageHost("avatars.githubusercontent.com")).toBe(true);
    expect(isAllowedImageHost("abc123.public.blob.vercel-storage.com")).toBe(true);
    expect(isAllowedImageHost("AVATARS.GITHUBUSERCONTENT.COM")).toBe(true);
  });

  it.each([
    "public.blob.vercel-storage.com",
    "evilpublic.blob.vercel-storage.com",
    "blob.vercel-storage.com.evil.com",
    "github.com",
    "127.0.0.1",
    "localhost",
  ])("rejects %s", (host) => {
    expect(isAllowedImageHost(host)).toBe(false);
  });
});

describe("validateProxyImageUrl", () => {
  it("accepts an allowlisted https url", () => {
    const r = validateProxyImageUrl("https://abc.public.blob.vercel-storage.com/posts/a.png");
    expect(r.ok).toBe(true);
  });

  it.each([
    [null, 400],
    ["", 400],
    ["not a url", 400],
    ["http://abc.public.blob.vercel-storage.com/a.png", 400],
    ["https://abc.public.blob.vercel-storage.com:8443/a.png", 400],
    ["https://user:pass@abc.public.blob.vercel-storage.com/a.png", 400],
    ["https://abc.public.blob.vercel-storage.com/a.png#frag", 400],
    ["https://evilpublic.blob.vercel-storage.com/a.png", 403],
    ["https://avatars.githubusercontent.com.evil.com/a.png", 403],
    ["https://127.0.0.1/a.png", 403],
  ] as const)("rejects %j with status %i", (raw, status) => {
    expect(validateProxyImageUrl(raw)).toMatchObject({ ok: false, status });
  });
});

describe("normalizeImageUrl", () => {
  it("returns null for empty values", () => {
    expect(normalizeImageUrl(null, BASE)).toBeNull();
    expect(normalizeImageUrl("  ", BASE)).toBeNull();
  });

  it("prefixes relative paths without double slashes", () => {
    expect(normalizeImageUrl("/images/cover-1.svg", "https://blog.example.com/")).toBe(
      "https://blog.example.com/images/cover-1.svg",
    );
  });

  it("rewrites allowlisted hosts to the proxy url", () => {
    const cover = "https://abc.public.blob.vercel-storage.com/cover.png";
    expect(normalizeImageUrl(cover, BASE)).toBe(`${BASE}/api/v1/images?url=${encodeURIComponent(cover)}`);
    const avatar = "https://avatars.githubusercontent.com/u/1?v=4";
    expect(normalizeImageUrl(avatar, BASE)).toBe(`${BASE}/api/v1/images?url=${encodeURIComponent(avatar)}`);
  });

  it("leaves other external urls unchanged", () => {
    expect(normalizeImageUrl("https://cdn.example.net/a.png", BASE)).toBe("https://cdn.example.net/a.png");
  });

  it("does not rewrite when base url is empty", () => {
    const cover = "https://abc.public.blob.vercel-storage.com/cover.png";
    expect(normalizeImageUrl(cover, "")).toBe(cover);
    expect(normalizeImageUrl("/images/a.svg", "")).toBe("/images/a.svg");
  });

  it("returns gradient cover strings unchanged", () => {
    expect(normalizeImageUrl("gradient:#ff7e5f,#feb47b", BASE)).toBe(
      "gradient:#ff7e5f,#feb47b",
    );
    expect(normalizeImageUrl("gradient:#ff7e5f,#feb47b", "")).toBe(
      "gradient:#ff7e5f,#feb47b",
    );
  });
});
