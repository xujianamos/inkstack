import { describe, expect, it } from "vitest";
import { isManagedBlobUrl } from "./storage";

describe("isManagedBlobUrl", () => {
  it("accepts only vercel blob urls", () => {
    expect(isManagedBlobUrl("https://abc.public.blob.vercel-storage.com/avatars/a.png")).toBe(true);
    expect(isManagedBlobUrl("/images/a.svg")).toBe(false);
    expect(isManagedBlobUrl("https://avatars.githubusercontent.com/u/1")).toBe(false);
    expect(isManagedBlobUrl("http://abc.public.blob.vercel-storage.com/a.png")).toBe(false);
    expect(isManagedBlobUrl(null)).toBe(false);
  });
});
