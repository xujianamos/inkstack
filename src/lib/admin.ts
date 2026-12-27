// lib/admin.ts
import { auth } from "@/auth";

export type AdminCheck =
  | { ok: true; userId: string; actorName: string }
  | { ok: false; error: string };

/**
 * 管理后台 Server Action 鉴权：必须是已登录的 ADMIN
 */
export async function checkAdmin(): Promise<AdminCheck> {
  const session = await auth();

  if (!session?.user) {
    return { ok: false, error: "未授权,请先登录" };
  }

  if (session.user.role !== "ADMIN") {
    return { ok: false, error: "权限不足,仅管理员可操作" };
  }

  return {
    ok: true,
    userId: session.user.id,
    actorName: session.user.name ?? session.user.email ?? session.user.id,
  };
}
