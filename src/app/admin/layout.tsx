import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AdminNav } from "@/components/admin/AdminNav";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex w-full flex-1 bg-gray-50/50 dark:bg-gray-950">
      {/* 左侧固定侧边栏（桌面端） */}
      <aside className="hidden w-56 shrink-0 flex-col border-r border-gray-200 bg-white md:flex dark:border-gray-800 dark:bg-gray-900/40">
        <div className="flex h-14 items-center gap-2 border-b border-gray-100 px-5 dark:border-gray-800">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gray-900 text-xs font-bold text-white dark:bg-white dark:text-gray-900">
            管
          </span>
          <span className="font-semibold text-gray-900 dark:text-gray-100">
            管理后台
          </span>
        </div>

        <div className="flex-1 overflow-y-auto py-4">
          <Suspense fallback={<AdminNavFallback />}>
            <AdminNav variant="sidebar" />
          </Suspense>
        </div>

        <div className="border-t border-gray-100 p-3 dark:border-gray-800">
          <Link
            href="/"
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden>
              <path d="M3 10.5 12 3l9 7.5M5 9.5V20h5v-5h4v5h5V9.5" />
            </svg>
            返回前台
          </Link>
        </div>
      </aside>

      {/* 右侧内容区：占满剩余宽度 */}
      <div className="min-w-0 flex-1">
        {/* 移动端顶部菜单 */}
        <div className="border-b border-gray-200 bg-white md:hidden dark:border-gray-800 dark:bg-gray-900/40">
          <Suspense fallback={<AdminNavFallback mobile />}>
            <AdminNav variant="mobile" />
          </Suspense>
        </div>

        <main className="w-full p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}

function AdminNavFallback({ mobile = false }: { mobile?: boolean }) {
  if (mobile) {
    return <div className="h-[52px]" aria-hidden />;
  }
  return (
    <div className="space-y-2 px-6" aria-hidden>
      {Array.from({ length: 4 }).map((_, index) => (
        <div
          key={index}
          className="h-8 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800"
        />
      ))}
    </div>
  );
}
