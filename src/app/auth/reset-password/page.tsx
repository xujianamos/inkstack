// app/auth/reset-password/page.tsx
import Link from "next/link";
import { Suspense } from "react";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import { getSingleSearchParam } from "@/lib/auth-errors";

export const metadata = {
  title: "重置密码 - 墨栈 InkStack",
  description: "设置新的登录密码",
};

type ResetPasswordPageProps = {
  searchParams: Promise<{
    email?: string | string[];
    token?: string | string[];
  }>;
};

export default function ResetPasswordPage({
  searchParams,
}: ResetPasswordPageProps) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <Suspense fallback={<AuthCardFallback />}>
        <ResetPasswordCard searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ResetPasswordCard({ searchParams }: ResetPasswordPageProps) {
  const params = await searchParams;
  const email = getSingleSearchParam(params.email)?.trim().toLowerCase() ?? "";
  const token = getSingleSearchParam(params.token) ?? "";
  const isValidLink = email.length > 0 && token.length > 0;

  return (
    <div className="max-w-md w-full bg-white rounded-lg shadow-lg p-8">
      <h1 className="text-2xl font-bold text-center mb-3">重置密码</h1>
      <p className="text-center text-sm text-gray-500 mb-8">
        {isValidLink ? `为 ${email} 设置新密码` : "重置链接无效或缺少参数"}
      </p>

      {isValidLink ? (
        <ResetPasswordForm email={email} token={token} />
      ) : (
        <p className="text-center text-sm text-gray-600">
          请重新申请
          <Link
            href="/auth/forgot-password"
            className="mx-1 text-blue-600 hover:underline"
          >
            忘记密码
          </Link>
          链接。
        </p>
      )}

      <p className="mt-4 text-center text-sm">
        <Link href="/auth/signin" className="text-blue-600 hover:underline">
          返回登录
        </Link>
      </p>
    </div>
  );
}

function AuthCardFallback() {
  return (
    <div className="max-w-md w-full bg-white rounded-lg shadow-lg p-8">
      <div className="mx-auto mb-4 h-7 w-28 animate-pulse rounded bg-gray-200" />
      <div className="mx-auto mb-8 h-4 w-48 animate-pulse rounded bg-gray-100" />
      <div className="h-12 w-full animate-pulse rounded-lg bg-gray-100" />
    </div>
  );
}
