"use server";

import { randomBytes } from "node:crypto";
import { del, put } from "@vercel/blob";
import { checkAdmin } from "@/lib/admin";
import { recordAuditLog } from "@/lib/audit";
import { BLOB_PREFIX, isBlobConfigured } from "@/lib/media";

export type MediaFormState = {
  error?: string;
  message?: string;
  url?: string;
};

// 限制 4MB，低于 Vercel Serverless 函数 4.5MB 的请求体上限
const MAX_FILE_SIZE = 4 * 1024 * 1024;
const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

const NOT_CONFIGURED_ERROR =
  "未配置 Vercel Blob（缺少 BLOB_READ_WRITE_TOKEN），请先在 Vercel 控制台创建 Blob Store 并关联项目";

/**
 * 上传图片到 Vercel Blob（仅管理员）
 */
export async function uploadMedia(
  _prevState: MediaFormState,
  formData: FormData,
): Promise<MediaFormState> {
  const admin = await checkAdmin();
  if (!admin.ok) return { error: admin.error };

  if (!isBlobConfigured()) {
    return { error: NOT_CONFIGURED_ERROR };
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "请选择要上传的图片" };
  }
  if (file.size > MAX_FILE_SIZE) {
    return { error: "图片大小不能超过 4MB" };
  }

  const ext = ALLOWED_TYPES[file.type];
  if (!ext) {
    return { error: "仅支持 JPG、PNG、WebP、GIF 格式的图片" };
  }

  const filename = `${Date.now()}-${randomBytes(4).toString("hex")}.${ext}`;

  try {
    const blob = await put(
      `${BLOB_PREFIX}${filename}`,
      Buffer.from(await file.arrayBuffer()),
      {
        access: "public",
        contentType: file.type,
        addRandomSuffix: false,
      },
    );

    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "media.upload",
      target: filename,
      detail: `上传图片 ${filename}(${Math.round(file.size / 1024)}KB)`,
    });

    return {
      message: "图片上传成功",
      url: blob.url,
    };
  } catch (error) {
    console.error("Failed to upload media to Vercel Blob:", error);
    return { error: "上传失败,请稍后重试" };
  }
}

/**
 * 删除 Vercel Blob 中的图片（仅管理员）
 */
export async function deleteMedia(
  url: string,
): Promise<{ success: true; message: string } | { success: false; error: string }> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };

  if (!isBlobConfigured()) {
    return { success: false, error: NOT_CONFIGURED_ERROR };
  }

  // 只允许删除本项目 Blob Store 中 media/ 目录下的图片
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { success: false, error: "无效的图片地址" };
  }

  if (
    parsed.protocol !== "https:" ||
    !parsed.hostname.endsWith(".public.blob.vercel-storage.com") ||
    !parsed.pathname.startsWith(`/${BLOB_PREFIX}`)
  ) {
    return { success: false, error: "无效的图片地址" };
  }

  const filename = decodeURIComponent(
    parsed.pathname.slice(`/${BLOB_PREFIX}`.length),
  );

  try {
    await del(url);

    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "media.delete",
      target: filename,
      detail: `删除图片 ${filename}`,
    });

    return { success: true, message: "图片已删除" };
  } catch (error) {
    console.error("Failed to delete media from Vercel Blob:", error);
    return { success: false, error: "删除失败,图片可能不存在" };
  }
}
