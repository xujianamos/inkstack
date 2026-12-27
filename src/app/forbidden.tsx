import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "无权访问 · 403 - 墨栈 InkStack",
  description: "你没有权限访问该页面。",
};

export default function Forbidden() {
  return (
    <main className="flex flex-1 items-center justify-center bg-gradient-to-b from-blue-50 via-white to-purple-50 px-4 py-20">
      <div className="w-full max-w-xl text-center">
        <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-blue-200 bg-white/80 px-4 py-1 text-sm font-medium text-blue-600 shadow-sm backdrop-blur">
          <span className="h-2 w-2 rounded-full bg-blue-500" />
          Error 403
        </p>

        <h1 className="mb-4 text-7xl font-black leading-none tracking-tight sm:text-8xl">
          <span className="bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 bg-clip-text text-transparent">
            403
          </span>
        </h1>
        <h2 className="mb-3 text-2xl font-bold text-gray-900 sm:text-3xl">
          无权访问
        </h2>

        <p className="mx-auto mb-8 max-w-md text-base leading-relaxed text-gray-600">
          当前账号没有权限访问该页面。
          <br className="hidden sm:block" />
          如需访问,请联系管理员开通权限。
        </p>

        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-purple-600 px-7 py-3 text-base font-semibold text-white shadow-lg shadow-blue-500/20 transition-all hover:-translate-y-0.5 hover:from-blue-700 hover:to-purple-700"
        >
          返回首页
        </Link>
      </div>
    </main>
  );
}
