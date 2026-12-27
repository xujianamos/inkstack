// components/Header.tsx
import Link from "next/link";
import Image from "next/image";
import { Suspense } from "react";
import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getSiteSettings } from "@/lib/settings";
import { signOutAction } from "@/app/actions/auth";

/**
 * 全站顶部导航
 *
 * 登录态读取放在 <Suspense> 内的子组件里(读取 cookies 属于请求时数据)，
 * 这样页面静态外壳可以先渲染，用户菜单流式补上。
 */
export async function Header() {
  // 站点设置带缓存,修改后会通过 updateTag("site-settings") 失效
  const settings = await getSiteSettings();

  return (
    <header className="sticky top-0 z-40 border-b border-gray-200 bg-white/80 backdrop-blur dark:border-gray-800 dark:bg-gray-950/80">
      <div className="container mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
        <Link
          href="/"
          className="text-lg font-bold tracking-tight text-gray-900 dark:text-gray-100"
        >
          {settings.siteTitle}
        </Link>

        <nav className="flex items-center gap-6">
          {settings.navLinks.map((link) => (
            <Link
              key={`${link.label}-${link.href}`}
              href={link.href}
              className="text-sm text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
            >
              {link.label}
            </Link>
          ))}

          <Suspense fallback={<UserMenuFallback />}>
            <UserMenu />
          </Suspense>
        </nav>
      </div>
    </header>
  );
}

function UserMenuFallback() {
  return (
    <span
      className="inline-block h-8 w-16 animate-pulse rounded-full bg-gray-100 dark:bg-gray-800"
      aria-hidden
    />
  );
}

async function UserMenu() {
  // 在请求时渲染(读取会话依赖请求上下文),避免预渲染阶段执行认证逻辑
  await connection();

  const user = await getCurrentUser();

  if (!user) {
    return (
      <Link
        href="/auth/signin"
        className="rounded-full bg-gray-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-gray-800 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200"
      >
        登录
      </Link>
    );
  }

  return (
    <div className="flex items-center gap-3">
      {user.role === "ADMIN" && (
        <Link
          href="/admin"
          className="text-sm font-medium text-blue-600 hover:underline"
        >
          管理后台
        </Link>
      )}
      <Link
        href={user.role === "ADMIN" ? "/admin" : "/"}
        className="flex items-center gap-2 rounded-full px-2 py-1 hover:bg-gray-100 dark:hover:bg-gray-800"
      >
        {user.image ? (
          <Image
            src={user.image}
            alt={user.name ?? "用户头像"}
            width={32}
            height={32}
            className="h-8 w-8 rounded-full"
          />
        ) : (
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-100 text-sm font-medium text-blue-700 dark:bg-blue-900 dark:text-blue-200">
            {(user.name ?? user.email ?? "?").charAt(0).toUpperCase()}
          </span>
        )}
        <span className="hidden text-sm font-medium sm:inline">
          {user.name ?? "用户"}
        </span>
        {user.role === "ADMIN" && (
          <span className="hidden rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-700 sm:inline dark:bg-amber-900/40 dark:text-amber-300">
            管理员
          </span>
        )}
      </Link>

      <Link
        href="/settings"
        className="text-sm text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
      >
        设置
      </Link>

      <form action={signOutAction}>
        <button
          type="submit"
          className="text-sm text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
        >
          退出
        </button>
      </form>
    </div>
  );
}
