import { afterEach, describe, expect, it, vi } from "vitest";
import { getBlobTokenOverride, isBlobConfigured, isManagedBlobUrl } from "./storage";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("isManagedBlobUrl", () => {
  it("accepts only vercel blob urls", () => {
    expect(isManagedBlobUrl("https://abc.public.blob.vercel-storage.com/avatars/a.png")).toBe(true);
    expect(isManagedBlobUrl("/images/a.svg")).toBe(false);
    expect(isManagedBlobUrl("https://avatars.githubusercontent.com/u/1")).toBe(false);
    expect(isManagedBlobUrl("http://abc.public.blob.vercel-storage.com/a.png")).toBe(false);
    expect(isManagedBlobUrl(null)).toBe(false);
  });
});

describe("blob token resolution", () => {
  it("uses the exact BLOB_READ_WRITE_TOKEN without an explicit override", () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_exact");
    expect(getBlobTokenOverride()).toBeUndefined();
    expect(isBlobConfigured()).toBe(true);
  });

  it("falls back to suffixed BLOB_READ_WRITE_TOKEN variables", () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    vi.stubEnv("BLOB_READ_WRITE_TOKEN_2", "vercel_blob_rw_second");
    expect(getBlobTokenOverride()).toEqual({ token: "vercel_blob_rw_second" });
    expect(isBlobConfigured()).toBe(true);
  });

  it("ignores suffixed variables whose value is not a blob token", () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    vi.stubEnv("BLOB_STORE_ID", "");
    vi.stubEnv("BLOB_READ_WRITE_TOKEN_STORE_ID", "store_abc");
    expect(getBlobTokenOverride()).toBeUndefined();
    expect(isBlobConfigured()).toBe(false);
  });
});
