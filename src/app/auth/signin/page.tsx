// app/auth/signin/page.tsx
import Link from "next/link";
import { Suspense } from "react";
import { signIn } from "@/auth";
import { sanitizeCallbackUrl } from "@/lib/auth";
import { getAuthErrorMessage, getSingleSearchParam } from "@/lib/auth-errors";
import { CredentialsSignInForm } from "@/components/auth/CredentialsSignInForm";

export const metadata = {
  title: "登录 - 墨栈 InkStack",
  description: "使用邮箱密码或 GitHub 账号登录",
};

type SignInPageProps = {
  searchParams: Promise<{
    callbackUrl?: string | string[];
    error?: string | string[];
  }>;
};

export default function SignInPage({ searchParams }: SignInPageProps) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <Suspense fallback={<AuthCardFallback />}>
        <SignInCard searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function SignInCard({ searchParams }: SignInPageProps) {
  // Next 16 中 searchParams 是 Promise，需要 await
  const params = await searchParams;
  const callbackUrl = sanitizeCallbackUrl(
    getSingleSearchParam(params.callbackUrl),
  );
  const errorMessage = getAuthErrorMessage(getSingleSearchParam(params.error));
  const registerHref = `/auth/register?callbackUrl=${encodeURIComponent(callbackUrl)}`;

  return (
    <div className="max-w-md w-full bg-white rounded-lg shadow-lg p-8">
      <h1 className="text-3xl font-bold text-center mb-3">欢迎回来</h1>
      <p className="text-center text-sm text-gray-500 mb-8">
        登录后即可评论、点赞、收藏文章
      </p>

      {errorMessage && (
        <p
          role="alert"
          className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {errorMessage}
        </p>
      )}

      {/* 邮箱密码登录 */}
      <CredentialsSignInForm callbackUrl={callbackUrl} />
      <p className="mt-2 text-right text-sm">
        <Link
          href="/auth/forgot-password"
          className="text-blue-600 hover:underline"
        >
          忘记密码?
        </Link>
      </p>

      <div className="my-6 flex items-center gap-3 text-xs text-gray-400">
        <span className="h-px flex-1 bg-gray-200" />
        或
        <span className="h-px flex-1 bg-gray-200" />
      </div>

      {/* GitHub 登录 */}
      <form
        action={async () => {
          "use server";
          await signIn("github", {
            redirectTo: callbackUrl,
          });
        }}
        className="space-y-4"
      >
        <button
          type="submit"
          className="w-full flex items-center justify-center gap-3 px-6 py-3 bg-gray-900 text-white rounded-lg hover:bg-gray-800 transition-colors"
        >
          <GithubIcon className="w-5 h-5" />
          使用 GitHub 登录
        </button>
      </form>

      <p className="mt-4 text-center text-sm text-gray-600">
        还没有账号?{" "}
        <Link href={registerHref} className="text-blue-600 hover:underline">
          立即注册
        </Link>
      </p>

      <p className="mt-2 text-center text-sm">
        <Link href="/" className="text-gray-500 hover:underline">
          返回首页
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

/**
 * GitHub 图标(内联 SVG,避免额外依赖)
 */
function GithubIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 .5C5.73.5.5 5.73.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.29-1.68-1.29-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.12 3.05.74.81 1.18 1.84 1.18 3.1 0 4.43-2.69 5.4-5.25 5.69.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.73 18.27.5 12 .5Z" />
    </svg>
  );
}
