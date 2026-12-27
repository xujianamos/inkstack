"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function ErrorPage({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex flex-1 items-center justify-center bg-gradient-to-b from-blue-50 via-white to-purple-50 px-4 py-20">
      <div className="w-full max-w-xl text-center">
        <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-red-200 bg-white/80 px-4 py-1 text-sm font-medium text-red-600 shadow-sm">
          <span className="h-2 w-2 rounded-full bg-red-500" />
          出错了
        </p>
        <h1 className="mb-3 text-3xl font-bold text-gray-900 sm:text-4xl">
          页面加载失败
        </h1>
        <p className="mx-auto mb-8 max-w-md text-base leading-relaxed text-gray-600">
          服务器遇到了一点问题,请稍后重试。如果问题持续存在,请返回首页或联系管理员。
        </p>
        <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => retry()}
            className="rounded-full bg-gray-900 px-7 py-3 text-sm font-semibold text-white transition-colors hover:bg-gray-800"
          >
            重试
          </button>
          <Link
            href="/"
            className="rounded-full border border-gray-300 bg-white px-7 py-3 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50"
          >
            返回首页
          </Link>
        </div>
      </div>
    </main>
  );
}
