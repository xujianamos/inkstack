import { z } from "zod";
import { del } from "@vercel/blob";
import { db } from "@/lib/db";
import { getApiUser, unauthorizedResponse } from "@/lib/api/client-auth";
import { serializeUser } from "@/lib/api/serialize";
import { getBlobTokenOverride, isBlobConfigured, isManagedBlobUrl } from "@/lib/storage";
import { msgSecCheck } from "@/lib/wechat";

const bodySchema = z.object({
  name: z
    .string({ error: "昵称不能为空" })
    .trim()
    .min(1, "昵称不能为空")
    .max(50, "昵称不能超过 50 个字符"),
});

export async function GET(request: Request) {
  const user = await getApiUser(request);
  if (!user) return unauthorizedResponse();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
  return Response.json({ data: serializeUser(user, { baseUrl }) });
}

export async function PATCH(request: Request) {
  const user = await getApiUser(request);
  if (!user) return unauthorizedResponse();

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ error: "无效的请求体" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "数据验证失败" },
      { status: 400 },
    );
  }

  const check = await msgSecCheck(parsed.data.name, user.wechatOpenId ?? "", 1);
  if (!check.ok) {
    return Response.json(
      {
        error: check.rejected
          ? "昵称未通过安全检测，请修改后重试"
          : "内容安全检测失败，请稍后重试",
      },
      { status: check.rejected ? 400 : 502 },
    );
  }

  try {
    const updated = await db.user.update({
      where: { id: user.id },
      data: { name: parsed.data.name },
    });
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    return Response.json({ data: serializeUser(updated, { baseUrl }) });
  } catch (error) {
    console.error("Failed to update profile:", error);
    return Response.json({ error: "更新失败，请稍后重试" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const user = await getApiUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const [postCount, commentCount] = await Promise.all([
      db.post.count({ where: { authorId: user.id } }),
      db.comment.count({ where: { authorId: user.id } }),
    ]);
    if (postCount > 0 || commentCount > 0) {
      return Response.json(
        { error: "存在文章或评论，暂不支持自助注销，请联系管理员" },
        { status: 400 },
      );
    }

    if (isManagedBlobUrl(user.image) && isBlobConfigured()) {
      const tokenOption = getBlobTokenOverride();
      await (tokenOption ? del(user.image as string, tokenOption) : del(user.image as string)).catch((error) => {
        console.error("Failed to delete avatar blob:", error);
      });
    }

    await db.user.delete({ where: { id: user.id } });
    return Response.json({ data: { deleted: true } });
  } catch (error) {
    console.error("Failed to delete account:", error);
    return Response.json({ error: "注销失败，请稍后重试" }, { status: 500 });
  }
}
