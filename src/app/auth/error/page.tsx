// app/auth/error/page.tsx
import Link from "next/link";
import { Suspense } from "react";
import { buildSignInUrl } from "@/lib/auth";
import { getAuthErrorMessage, getSingleSearchParam } from "@/lib/auth-errors";

export const metadata = {
  title: "登录失败 - 墨栈 InkStack",
};

type AuthErrorPageProps = {
  searchParams: Promise<{ error?: string | string[] }>;
};

export default function AuthErrorPage({ searchParams }: AuthErrorPageProps) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <Suspense fallback={<AuthErrorCardFallback />}>
        <AuthErrorCard searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function AuthErrorCard({ searchParams }: AuthErrorPageProps) {
  const params = await searchParams;
  const errorCode = getSingleSearchParam(params.error);
  const errorMessage =
    getAuthErrorMessage(errorCode) ?? "登录失败，请稍后重试。";

  return (
    <div className="max-w-md w-full bg-white rounded-lg shadow-lg p-8 text-center">
      <h1 className="text-2xl font-bold mb-4">登录失败</h1>
      <p role="alert" className="mb-6 text-gray-600">
        {errorMessage}
      </p>

      <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
        <Link
          href={buildSignInUrl("/")}
          className="rounded-lg bg-gray-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-gray-800"
        >
          重新登录
        </Link>
        <Link
          href="/"
          className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          返回首页
        </Link>
      </div>

      {errorCode && (
        <p className="mt-6 text-xs text-gray-400">错误代码：{errorCode}</p>
      )}
    </div>
  );
}

function AuthErrorCardFallback() {
  return (
    <div className="max-w-md w-full bg-white rounded-lg shadow-lg p-8">
      <div className="mx-auto mb-4 h-7 w-28 animate-pulse rounded bg-gray-200" />
      <div className="mx-auto mb-6 h-4 w-56 animate-pulse rounded bg-gray-100" />
      <div className="mx-auto h-10 w-40 animate-pulse rounded-lg bg-gray-100" />
    </div>
  );
}
