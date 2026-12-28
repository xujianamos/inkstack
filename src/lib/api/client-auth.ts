import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { verifyUserToken } from "./tokens";

export type AuthenticatedUser = {
  id: string;
  name: string | null;
  image: string | null;
  phone: string | null;
  role: Role;
  wechatOpenId: string | null;
};

export function unauthorizedResponse(): Response {
  return Response.json({ error: "请先登录" }, { status: 401 });
}

export async function getApiUser(
  request: Request,
): Promise<AuthenticatedUser | null> {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return null;

  const token = match[1].trim();
  if (!token) return null;

  const verified = await verifyUserToken(token);
  if (!verified) return null;

  const user = await db.user.findUnique({
    where: { id: verified.userId },
    select: { id: true, name: true, image: true, phone: true, role: true, wechatOpenId: true },
  });
  return user;
}
