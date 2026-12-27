// app/auth/forgot-password/page.tsx
import Link from "next/link";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";

export const metadata = {
  title: "忘记密码 - 墨栈 InkStack",
  description: "通过邮箱找回密码",
};

export default function ForgotPasswordPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="max-w-md w-full bg-white rounded-lg shadow-lg p-8">
        <h1 className="text-2xl font-bold text-center mb-3">忘记密码</h1>
        <p className="text-center text-sm text-gray-500 mb-8">
          输入注册邮箱,我们会发送一条重置密码链接
        </p>

        <ForgotPasswordForm />

        <p className="mt-4 text-center text-sm">
          <Link href="/auth/signin" className="text-blue-600 hover:underline">
            返回登录
          </Link>
        </p>
      </div>
    </div>
  );
}
