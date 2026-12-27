export const ALLOWED_IMAGE_HOSTS: readonly string[] = [
  "avatars.githubusercontent.com",
];
export const BLOB_HOST_SUFFIX = ".public.blob.vercel-storage.com";

export function isAllowedImageHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (ALLOWED_IMAGE_HOSTS.includes(host)) return true;
  return host.endsWith(BLOB_HOST_SUFFIX) && host.length > BLOB_HOST_SUFFIX.length;
}

export type ProxyUrlValidation =
  | { ok: true; url: URL }
  | { ok: false; status: 400 | 403; error: string };

export function validateProxyImageUrl(
  raw: string | null | undefined,
): ProxyUrlValidation {
  const trimmed = (raw ?? "").trim();
  if (trimmed === "") {
    return { ok: false, status: 400, error: "缺少 url 参数" };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, status: 400, error: "图片地址无效" };
  }

  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.hash !== "" ||
    url.port !== ""
  ) {
    return { ok: false, status: 400, error: "图片地址无效" };
  }

  if (!isAllowedImageHost(url.hostname)) {
    return { ok: false, status: 403, error: "不允许的图片域名" };
  }

  return { ok: true, url };
}

export function normalizeImageUrl(
  value: string | null | undefined,
  baseUrl: string,
): string | null {
  const raw = (value ?? "").trim();
  if (raw === "") return null;

  const base = baseUrl.trim().replace(/\/+$/, "");

  if (raw.startsWith("/")) {
    return base ? `${base}${raw}` : raw;
  }

  try {
    const url = new URL(raw);
    if (url.protocol === "https:" && isAllowedImageHost(url.hostname) && base) {
      return `${base}/api/v1/images?url=${encodeURIComponent(raw)}`;
    }
  } catch {
    // 非合法 URL，原样返回
  }

  return raw;
}
