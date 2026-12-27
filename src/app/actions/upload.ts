"use server";

import { randomBytes } from "node:crypto";
import { put } from "@vercel/blob";
import { checkAdmin } from "@/lib/admin";
import { recordAuditLog } from "@/lib/audit";
import {
  ALLOWED_IMAGE_TYPES,
  COVER_PREFIX,
  getBlobTokenOverride,
  isBlobConfigured,
  MAX_UPLOAD_SIZE,
  NOT_CONFIGURED_ERROR,
} from "@/lib/storage";

export type UploadCoverResult =
  | { success: true; url: string }
  | { success: false; error: string };

/**
 * 上传文章封面到 Vercel Blob（仅管理员）
 */
export async function uploadCoverImage(
  formData: FormData,
): Promise<UploadCoverResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };

  if (!isBlobConfigured()) {
    return { success: false, error: NOT_CONFIGURED_ERROR };
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { success: false, error: "请选择要上传的图片" };
  }
  if (file.size > MAX_UPLOAD_SIZE) {
    return { success: false, error: "图片大小不能超过 4MB" };
  }

  const ext = ALLOWED_IMAGE_TYPES[file.type];
  if (!ext) {
    return { success: false, error: "仅支持 JPG、PNG、WebP、GIF 格式的图片" };
  }

  const filename = `${Date.now()}-${randomBytes(4).toString("hex")}.${ext}`;
  const tokenOption = getBlobTokenOverride();

  try {
    const blob = await put(
      `${COVER_PREFIX}${filename}`,
      Buffer.from(await file.arrayBuffer()),
      {
        access: "public",
        contentType: file.type,
        addRandomSuffix: false,
        ...tokenOption,
      },
    );

    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "post.cover.upload",
      target: filename,
      detail: `上传文章封面 ${filename}(${Math.round(file.size / 1024)}KB)`,
    });

    return { success: true, url: blob.url };
  } catch (error) {
    console.error("Failed to upload cover image to Vercel Blob:", error);
    return { success: false, error: "上传失败,请稍后重试" };
  }
}
