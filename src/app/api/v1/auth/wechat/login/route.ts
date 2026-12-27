import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import { db } from "@/lib/db";
import { serializeUser } from "@/lib/api/serialize";
import { signUserToken } from "@/lib/api/tokens";
import { exchangeCodeForSession } from "@/lib/wechat";

const bodySchema = z.object({
  code: z
    .string({ error: "无效的登录 code" })
    .trim()
    .min(1, "无效的登录 code")
    .max(128, "无效的登录 code"),
});

function isP2002(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "P2002";
}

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
      { error: parsed.error.issues[0]?.message ?? "无效的登录 code" },
      { status: 400 },
    );
  }

  try {
    const session = await exchangeCodeForSession(parsed.data.code);
    if (!session.ok) {
      return Response.json({ error: session.error }, { status: 502 });
    }

    const { openid, unionid } = session;
    let user = await db.user.findUnique({ where: { wechatOpenId: openid } });
    let isNew = false;

    if (!user) {
      try {
        user = await db.user.create({
          data: { wechatOpenId: openid, wechatUnionId: unionid, email: null },
        });
        isNew = true;
      } catch (error) {
        if (!isP2002(error)) throw error;
        user = await db.user.findUnique({ where: { wechatOpenId: openid } });
        if (!user && unionid) {
          user = await db.user.findUnique({ where: { wechatUnionId: unionid } });
        }
        if (!user) {
          return Response.json({ error: "登录失败，请稍后重试" }, { status: 500 });
        }
      }
    } else if (unionid && !user.wechatUnionId) {
      user = await db.user.update({
        where: { id: user.id },
        data: { wechatUnionId: unionid },
      });
    }

    const token = await signUserToken(user.id);
    await recordAuditLog({
      actorId: user.id,
      actorName: user.name ?? "微信用户",
      action: "auth.login",
      target: user.id,
      detail: "通过微信小程序登录",
    });

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    return Response.json({
      data: { token, user: serializeUser(user, { baseUrl }), isNew },
    });
  } catch (error) {
    console.error("WeChat login failed:", error);
    return Response.json({ error: "登录失败，请稍后重试" }, { status: 500 });
  }
}
