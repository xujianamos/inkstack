// lib/storage.ts
// Vercel Blob 对象存储（用于文章封面上传）

export const COVER_PREFIX = "covers/";
export const AVATAR_PREFIX = "avatars/";

// 限制 4MB，低于 Vercel Serverless 函数 4.5MB 的请求体上限
export const MAX_UPLOAD_SIZE = 4 * 1024 * 1024;

export const ALLOWED_IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export const NOT_CONFIGURED_ERROR =
  "未配置 Vercel Blob（缺少 BLOB_READ_WRITE_TOKEN），请先在 Vercel 控制台创建 Blob Store 并关联项目";

const BLOB_TOKEN_VALUE_PREFIX = "vercel_blob_rw_";

/**
 * 当环境变量不是标准的 BLOB_READ_WRITE_TOKEN 时，返回需要显式传给 @vercel/blob 的 token 选项。
 *
 * Vercel 关联多个 Blob Store（或变量名冲突）时，自动注入的变量名可能带后缀
 * （如 BLOB_READ_WRITE_TOKEN_2），@vercel/blob 默认只读取精确的 BLOB_READ_WRITE_TOKEN。
 * 这里按变量名从短到长挑一个有效 token；标准变量存在时返回 undefined，沿用库的默认行为
 * （包括 Vercel OIDC）。
 */
export function getBlobTokenOverride(): { token: string } | undefined {
  if ((process.env.BLOB_READ_WRITE_TOKEN ?? "").trim()) return undefined;
  const match = Object.entries(process.env)
    .filter(
      ([key, value]) =>
        key.startsWith("BLOB_READ_WRITE_TOKEN") &&
        key !== "BLOB_READ_WRITE_TOKEN" &&
        (value ?? "").trim().startsWith(BLOB_TOKEN_VALUE_PREFIX),
    )
    .sort(([a], [b]) => a.length - b.length || a.localeCompare(b))[0];
  return match ? { token: match[1]!.trim() } : undefined;
}

/**
 * 是否已配置 Vercel Blob（连接 Blob Store 后 Vercel 会自动注入 BLOB_READ_WRITE_TOKEN）
 */
export function isBlobConfigured(): boolean {
  return Boolean(
    (process.env.BLOB_READ_WRITE_TOKEN ?? "").trim() ||
      getBlobTokenOverride() ||
      (process.env.BLOB_STORE_ID ?? "").trim(),
  );
}

/**
 * 是否为本站受管的 Vercel Blob 地址（用于清理旧头像/注销时删除）
 */
export function isManagedBlobUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname.endsWith(".public.blob.vercel-storage.com") &&
      url.hostname.length > ".public.blob.vercel-storage.com".length
    );
  } catch {
    return false;
  }
}
