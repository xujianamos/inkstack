import { z } from "zod";
import { db } from "@/lib/db";
import { getApiUser } from "@/lib/api/client-auth";

const bodySchema = z.object({
  content: z
    .string({ error: "反馈内容不能为空" })
    .trim()
    .min(1, "反馈内容不能为空")
    .max(1000, "反馈内容不能超过 1000 字符"),
  contact: z
    .string({ error: "联系方式格式无效" })
    .trim()
    .max(100, "联系方式不能超过 100 个字符")
    .optional(),
});

export async function POST(request: Request) {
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

  try {
    const user = await getApiUser(request);
    const contact = parsed.data.contact ? parsed.data.contact.trim() || null : null;
    await db.feedback.create({
      data: {
        content: parsed.data.content,
        contact,
        userId: user?.id ?? null,
      },
    });
    return Response.json({ data: { received: true } });
  } catch (error) {
    console.error("Failed to create feedback:", error);
    return Response.json({ error: "提交失败，请稍后重试" }, { status: 500 });
  }
}
