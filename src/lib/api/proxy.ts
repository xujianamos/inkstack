import { validateProxyImageUrl } from "./image-url";

export const PROXY_TIMEOUT_MS = 8000;
export const PROXY_MAX_BYTES = 5 * 1024 * 1024;
export const PROXY_CACHE_CONTROL =
  "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400";
export const PROXY_CSP = "default-src 'none'; sandbox";

async function readBodyWithLimit(
  response: Response,
  maxBytes: number,
): Promise<ArrayBuffer | "too-large"> {
  const body = response.body;
  if (!body) {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) return "too-large";
    return buffer;
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return "too-large";
    }
    chunks.push(value);
  }

  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output.buffer;
}

export async function handleProxyImage(
  rawUrl: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const validation = validateProxyImageUrl(rawUrl);
  if (!validation.ok) {
    return Response.json(
      { error: validation.error },
      { status: validation.status },
    );
  }

  let upstream: Response;
  try {
    upstream = await fetchImpl(validation.url, {
      redirect: "manual",
      signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
      headers: { Accept: "image/*" },
    });
  } catch {
    return Response.json({ error: "图片获取失败" }, { status: 502 });
  }

  if (upstream.status === 404) {
    return Response.json({ error: "图片不存在" }, { status: 404 });
  }

  if (upstream.status !== 200) {
    return Response.json({ error: "图片获取失败" }, { status: 502 });
  }

  const contentType = upstream.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("image/")) {
    return Response.json({ error: "上游返回的不是图片" }, { status: 502 });
  }

  const contentLengthHeader = upstream.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > PROXY_MAX_BYTES) {
      await upstream.body?.cancel().catch(() => {});
      return Response.json({ error: "图片过大" }, { status: 502 });
    }
  }

  let bytes: ArrayBuffer;
  try {
    const result = await readBodyWithLimit(upstream, PROXY_MAX_BYTES);
    if (result === "too-large") {
      return Response.json({ error: "图片过大" }, { status: 502 });
    }
    bytes = result;
  } catch {
    return Response.json({ error: "图片获取失败" }, { status: 502 });
  }

  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": PROXY_CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": PROXY_CSP,
    },
  });
}
