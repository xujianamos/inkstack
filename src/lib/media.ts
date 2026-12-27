// lib/media.ts
import { list } from "@vercel/blob";

export const BLOB_PREFIX = "media/";

export type MediaFile = {
  filename: string;
  url: string;
  size: number;
  updatedAt: string;
};

/**
 * 是否已配置 Vercel Blob（连接 Blob Store 后 Vercel 会自动注入 BLOB_READ_WRITE_TOKEN）
 */
export function isBlobConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

/**
 * 列出 Vercel Blob 中 media/ 目录下的图片
 */
export async function listUploadedMedia(): Promise<MediaFile[]> {
  if (!isBlobConfigured()) return [];

  const files: MediaFile[] = [];
  let cursor: string | undefined;

  try {
    do {
      const result = await list({ prefix: BLOB_PREFIX, cursor });
      for (const blob of result.blobs) {
        files.push({
          filename: blob.pathname.startsWith(BLOB_PREFIX)
            ? blob.pathname.slice(BLOB_PREFIX.length)
            : blob.pathname,
          url: blob.url,
          size: blob.size,
          updatedAt: new Date(blob.uploadedAt).toISOString(),
        });
      }
      cursor = result.hasMore ? result.cursor : undefined;
    } while (cursor);
  } catch (error) {
    console.error("Failed to list Vercel Blob media:", error);
  }

  return files.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
