import { randomBytes } from "node:crypto";
import { del, put } from "@vercel/blob";
import { db } from "@/lib/db";
import { getApiUser, unauthorizedResponse } from "@/lib/api/client-auth";
import { serializeUser } from "@/lib/api/serialize";
import {
  ALLOWED_IMAGE_TYPES,
  AVATAR_PREFIX,
  getBlobTokenOverride,
  isBlobConfigured,
  isManagedBlobUrl,
  MAX_UPLOAD_SIZE,
  NOT_CONFIGURED_ERROR,
} from "@/lib/storage";

export async function POST(request: Request) {
  const user = await getApiUser(request);
  if (!user) return unauthorizedResponse();

  if (!isBlobConfigured()) {
    return Response.json({ error: NOT_CONFIGURED_ERROR }, { status: 500 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "无效的请求体" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ error: "请选择要上传的图片" }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_SIZE) {
    return Response.json({ error: "图片大小不能超过 4MB" }, { status: 400 });
  }
  const ext = ALLOWED_IMAGE_TYPES[file.type];
  if (!ext) {
    return Response.json(
      { error: "仅支持 JPG、PNG、WebP、GIF 格式的图片" },
      { status: 400 },
    );
  }

  const filename = `${Date.now()}-${randomBytes(4).toString("hex")}.${ext}`;
  const previousImage = user.image;
  const tokenOption = getBlobTokenOverride();

  try {
    const blob = await put(
      `${AVATAR_PREFIX}${filename}`,
      Buffer.from(await file.arrayBuffer()),
      {
        access: "public",
        contentType: file.type,
        addRandomSuffix: false,
        ...tokenOption,
      },
    );

    const updated = await db.user.update({
      where: { id: user.id },
      data: { image: blob.url },
    });

    if (isManagedBlobUrl(previousImage) && previousImage !== blob.url) {
      await (tokenOption ? del(previousImage as string, tokenOption) : del(previousImage as string)).catch((error) => {
        console.error("Failed to delete old avatar blob:", error);
      });
    }

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    return Response.json({ data: serializeUser(updated, { baseUrl }) });
  } catch (error) {
    console.error("Failed to upload avatar to Vercel Blob:", error);
    return Response.json({ error: "上传失败,请稍后重试" }, { status: 502 });
  }
}
