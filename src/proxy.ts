// proxy.ts
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * 需要登录才能访问的路由前缀
 * 注意：这里只做乐观检查(只判断会话 Cookie 是否存在,不查数据库)。
 * 真正的身份与角色校验仍在页面 / Server Action 中的 requireAuth / requireAdmin 完成。
 */
const PROTECTED_PREFIXES = ["/dashboard", "/admin", "/settings"];

/**
 * Auth.js 会话 Cookie 名称（数据库会话与 JWT 会话使用同一个默认名称）：
 * - 开发环境(http)：authjs.session-token
 * - 生产环境(https)：__Secure-authjs.session-token
 */
const SESSION_COOKIE_NAMES = [
  "authjs.session-token",
  "__Secure-authjs.session-token",
];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  if (!isProtected) {
    return NextResponse.next();
  }

  const hasSessionCookie = SESSION_COOKIE_NAMES.some((name) =>
    Boolean(request.cookies.get(name)?.value),
  );
  if (hasSessionCookie) {
    return NextResponse.next();
  }

  const signInUrl = new URL("/auth/signin", request.url);
  signInUrl.searchParams.set("callbackUrl", `${pathname}${search}`);
  return NextResponse.redirect(signInUrl);
}

export const config = {
  // 只对受保护路由启用 Proxy，避免影响静态资源与其他页面
  matcher: ["/dashboard/:path*", "/admin/:path*", "/settings/:path*"],
};
