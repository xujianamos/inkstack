import { describe, expect, it, vi } from "vitest";
import { GET as getImageRoute } from "@/app/api/v1/images/route";
import { handleProxyImage, PROXY_CACHE_CONTROL } from "./proxy";

const OK_URL = "https://abc.public.blob.vercel-storage.com/c.png";

function imageResponse(bytes = new Uint8Array([1, 2, 3]), headers: Record<string, string> = {}) {
  return new Response(bytes, { status: 200, headers: { "content-type": "image/png", ...headers } });
}

describe("handleProxyImage", () => {
  it("rejects missing or invalid urls without fetching", async () => {
    const fetchImpl = vi.fn();
    expect((await handleProxyImage(null, fetchImpl as unknown as typeof fetch)).status).toBe(400);
    expect((await handleProxyImage("https://evil.com/a.png", fetchImpl as unknown as typeof fetch)).status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns image bytes with content type, cache and nosniff headers", async () => {
    const fetchImpl = vi.fn(async () => imageResponse());
    const res = await handleProxyImage(OK_URL, fetchImpl as unknown as typeof fetch);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe(PROXY_CACHE_CONTROL);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(fetchImpl).toHaveBeenCalledWith(
      new URL(OK_URL),
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it("rejects redirects, non-image responses and upstream errors with 502", async () => {
    const redirect = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://evil.com/x" } }));
    expect((await handleProxyImage(OK_URL, redirect as unknown as typeof fetch)).status).toBe(502);
    const html = vi.fn(async () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } }));
    expect((await handleProxyImage(OK_URL, html as unknown as typeof fetch)).status).toBe(502);
    const err = vi.fn(async () => new Response("nope", { status: 500 }));
    expect((await handleProxyImage(OK_URL, err as unknown as typeof fetch)).status).toBe(502);
  });

  it("passes through upstream 404", async () => {
    const notFound = vi.fn(async () => new Response(null, { status: 404 }));
    expect((await handleProxyImage(OK_URL, notFound as unknown as typeof fetch)).status).toBe(404);
  });

  it("rejects bodies larger than 5MB", async () => {
    const big = vi.fn(async () => imageResponse(new Uint8Array(5 * 1024 * 1024 + 1)));
    expect((await handleProxyImage(OK_URL, big as unknown as typeof fetch)).status).toBe(502);
  });

  it("returns 502 when fetch throws (network error or timeout)", async () => {
    const boom = vi.fn(async () => {
      throw new Error("timeout");
    });
    expect((await handleProxyImage(OK_URL, boom as unknown as typeof fetch)).status).toBe(502);
  });

  it("returns 502 when the response body fails while reading", async () => {
    const brokenBody = vi.fn(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new Error("stream aborted"));
            },
          }),
          { status: 200, headers: { "content-type": "image/png" } },
        ),
    );
    const res = await handleProxyImage(OK_URL, brokenBody as unknown as typeof fetch);
    expect(res.status).toBe(502);
    await expect(res.json()).resolves.toEqual({ error: "图片获取失败" });
  });

  it("rejects oversized content-length before reading the body", async () => {
    const oversized = vi.fn(
      async () =>
        new Response(new Uint8Array([1]), {
          status: 200,
          headers: {
            "content-type": "image/png",
            "content-length": String(5 * 1024 * 1024 + 1),
          },
        }),
    );
    const res = await handleProxyImage(OK_URL, oversized as unknown as typeof fetch);
    expect(res.status).toBe(502);
    await expect(res.json()).resolves.toEqual({ error: "图片过大" });
  });

  it("stops reading streamed bodies once they exceed 5MB", async () => {
    let pulls = 0;
    const streamed = vi.fn(async () => {
      const chunk = new Uint8Array(1024 * 1024);
      const body = new ReadableStream({
        pull(controller) {
          pulls++;
          if (pulls > 50) {
            controller.close();
            return;
          }
          controller.enqueue(chunk);
        },
      });
      return new Response(body, { status: 200, headers: { "content-type": "image/png" } });
    });
    const res = await handleProxyImage(OK_URL, streamed as unknown as typeof fetch);
    expect(res.status).toBe(502);
    expect(pulls).toBeLessThan(10);
  });

  it("adds a sandbox CSP header to image responses", async () => {
    const fetchImpl = vi.fn(async () => imageResponse());
    const res = await handleProxyImage(OK_URL, fetchImpl as unknown as typeof fetch);
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
  });
});

describe("GET /api/v1/images", () => {
  it("returns 400 when url param is missing", async () => {
    const res = await getImageRoute(new Request("https://blog.example.com/api/v1/images"));
    expect(res.status).toBe(400);
  });

  it("returns 403 for a non-allowlisted host", async () => {
    const res = await getImageRoute(
      new Request("https://blog.example.com/api/v1/images?url=https%3A%2F%2Fevil.com%2Fa.png"),
    );
    expect(res.status).toBe(403);
  });
});
