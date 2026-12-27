// app/auth/register/page.tsx
import Link from "next/link";
import { Suspense } from "react";
import { RegisterForm } from "@/components/auth/RegisterForm";
import { sanitizeCallbackUrl } from "@/lib/auth";
import { getSingleSearchParam } from "@/lib/auth-errors";

export const metadata = {
  title: "注册 - 墨栈 InkStack",
  description: "创建墨栈 InkStack账号",
};

type RegisterPageProps = {
  searchParams: Promise<{ callbackUrl?: string | string[] }>;
};

export default function RegisterPage({ searchParams }: RegisterPageProps) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <Suspense fallback={<AuthCardFallback />}>
        <RegisterCard searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function RegisterCard({ searchParams }: RegisterPageProps) {
  const params = await searchParams;
  const callbackUrl = sanitizeCallbackUrl(
    getSingleSearchParam(params.callbackUrl),
  );
  const signInHref = `/auth/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`;

  return (
    <div className="max-w-md w-full bg-white rounded-lg shadow-lg p-8">
      <h1 className="text-3xl font-bold text-center mb-3">创建账号</h1>
      <p className="text-center text-sm text-gray-500 mb-8">
        使用邮箱注册,注册后自动登录
      </p>

      <RegisterForm callbackUrl={callbackUrl} />

      <p className="mt-4 text-center text-sm text-gray-600">
        已有账号?{" "}
        <Link href={signInHref} className="text-blue-600 hover:underline">
          去登录
        </Link>
      </p>
    </div>
  );
}

function AuthCardFallback() {
  return (
    <div className="max-w-md w-full bg-white rounded-lg shadow-lg p-8">
      <div className="mx-auto mb-4 h-8 w-32 animate-pulse rounded bg-gray-200" />
      <div className="mx-auto mb-8 h-4 w-48 animate-pulse rounded bg-gray-100" />
      <div className="h-12 w-full animate-pulse rounded-lg bg-gray-100" />
    </div>
  );
}
