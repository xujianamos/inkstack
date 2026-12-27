import { z } from "zod";
import { db } from "@/lib/db";
import { getApiUser, unauthorizedResponse } from "@/lib/api/client-auth";
import { serializeUser } from "@/lib/api/serialize";
import { getPhoneNumber } from "@/lib/wechat";

const bodySchema = z.object({
  code: z
    .string({ error: "无效的手机号 code" })
    .trim()
    .min(1, "无效的手机号 code")
    .max(128, "无效的手机号 code"),
});

function isP2002(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "P2002";
}

export async function POST(request: Request) {
  const user = await getApiUser(request);
  if (!user) return unauthorizedResponse();

  if (user.phone) {
    return Response.json({ error: "已绑定手机号" }, { status: 400 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ error: "无效的请求体" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "无效的手机号 code" },
      { status: 400 },
    );
  }

  const result = await getPhoneNumber(parsed.data.code);
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: 502 });
  }

  const { phone } = result;
  try {
    const existing = await db.user.findFirst({
      where: { phone, NOT: { id: user.id } },
      select: { id: true },
    });
    if (existing) {
      return Response.json({ error: "该手机号已绑定其他账号" }, { status: 400 });
    }

    const updated = await db.user.update({
      where: { id: user.id },
      data: { phone },
    });
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    return Response.json({ data: serializeUser(updated, { baseUrl }) });
  } catch (error) {
    if (isP2002(error)) {
      return Response.json({ error: "该手机号已绑定其他账号" }, { status: 400 });
    }
    console.error("Failed to bind phone:", error);
    return Response.json({ error: "绑定失败，请稍后重试" }, { status: 500 });
  }
}
