// lib/auth.ts
import { auth } from "@/auth";
import { forbidden, redirect } from "next/navigation";

/**
 * 获取当前会话(服务端组件中使用)
 */
export async function getCurrentUser() {
  const session = await auth();
  return session?.user || null;
}

/**
 * 校验登录回跳地址：只允许站内相对路径,防止 open redirect。
 */
export function sanitizeCallbackUrl(value: unknown, fallback = "/"): string {
  if (typeof value !== "string") return fallback;
  if (!value.startsWith("/")) return fallback;
  // 拒绝协议相对地址(//evil.com)和反斜杠变体(/\evil.com)
  if (value.startsWith("//") || value.startsWith("/\\")) return fallback;
  // 避免登录后再次跳回登录/错误页造成循环
  if (value.startsWith("/auth/")) return fallback;
  return value;
}

/**
 * 构造登录页地址,附带安全的回跳路径。
 */
export function buildSignInUrl(callbackUrl = "/"): string {
  const safe = sanitizeCallbackUrl(callbackUrl);
  return `/auth/signin?callbackUrl=${encodeURIComponent(safe)}`;
}

/**
 * 要求用户登录(未登录则重定向)
 * @param callbackUrl 登录成功后要回到的站内路径
 */
export async function requireAuth(callbackUrl = "/") {
  const session = await auth();

  if (!session?.user) {
    redirect(buildSignInUrl(callbackUrl));
  }

  return session;
}

/**
 * 检查是否为管理员(非管理员渲染 403)
 */
export async function requireAdmin(callbackUrl = "/") {
  const session = await requireAuth(callbackUrl);

  if (session.user.role !== "ADMIN") {
    forbidden();
  }

  return session;
}
