import { z } from "zod";
import { db } from "@/lib/db";
import { getApiUser, unauthorizedResponse } from "@/lib/api/client-auth";

const bodySchema = z.object({
  targetType: z.enum(["post", "comment"], { error: "无效的举报对象" }),
  targetId: z.string({ error: "无效的举报对象" }).trim().min(1, "无效的举报对象"),
  reason: z.enum(["spam", "abuse", "illegal", "other"], { error: "无效的举报原因" }),
  detail: z
    .string({ error: "补充说明格式无效" })
    .trim()
    .max(200, "补充说明不能超过 200 字符")
    .optional(),
});

function isP2002(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "P2002";
}

export async function POST(request: Request) {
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

  const { targetType, targetId, reason } = parsed.data;
  const detail = parsed.data.detail ? parsed.data.detail.trim() || null : null;

  try {
    if (targetType === "post") {
      const post = await db.post.findFirst({
        where: { id: targetId, published: true },
        select: { id: true },
      });
      if (!post) {
        return Response.json({ error: "举报的内容不存在" }, { status: 404 });
      }
    } else {
      const comment = await db.comment.findUnique({
        where: { id: targetId },
        select: { id: true, approved: true, post: { select: { published: true } } },
      });
      if (!comment || !comment.approved || !comment.post.published) {
        return Response.json({ error: "举报的内容不存在" }, { status: 404 });
      }
    }

    await db.report.create({
      data: { reporterId: user.id, targetType, targetId, reason, detail },
    });
    return Response.json({ data: { reported: true } });
  } catch (error) {
    if (isP2002(error)) {
      return Response.json({ error: "你已举报过该内容" }, { status: 400 });
    }
    console.error("Failed to create report:", error);
    return Response.json({ error: "举报失败，请稍后重试" }, { status: 500 });
  }
}
