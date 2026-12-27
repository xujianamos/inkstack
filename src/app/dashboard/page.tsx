import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";

export default function DashboardPage() {
  return (
    <Suspense fallback={<div>加载中...</div>}>
      <DashboardContent />
    </Suspense>
  );
}

async function DashboardContent() {
  // 在请求时渲染(依赖登录态),避免预渲染阶段读取会话
  await connection();

  // 未登录会自动重定向到登录页;非管理员会渲染 403
  await requireAdmin("/dashboard");

  // 管理后台统一入口为 /admin
  redirect("/admin");
  return null;
}
