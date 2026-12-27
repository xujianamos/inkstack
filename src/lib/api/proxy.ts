import { validateProxyImageUrl } from "./image-url";

export const PROXY_TIMEOUT_MS = 8000;
export const PROXY_MAX_BYTES = 5 * 1024 * 1024;
export const PROXY_CACHE_CONTROL =
  "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400";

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

  const buffer = await upstream.arrayBuffer();
  if (buffer.byteLength > PROXY_MAX_BYTES) {
    return Response.json({ error: "图片过大" }, { status: 502 });
  }

  return new Response(buffer, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": PROXY_CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
