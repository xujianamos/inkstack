import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { ProfileForm } from "@/components/settings/ProfileForm";

export const metadata = {
  title: "账号设置 - 墨栈 InkStack",
};

export default function SettingsPage() {
  return (
    <div className="container mx-auto max-w-2xl px-4 py-8">
      <h1 className="mb-6 text-2xl font-bold">账号设置</h1>
      <Suspense fallback={<p className="text-gray-500">加载中...</p>}>
        <SettingsContent />
      </Suspense>
    </div>
  );
}

async function SettingsContent() {
  await connection();

  // 未登录会重定向到登录页,登录后回到 /settings
  const session = await requireAuth("/settings");

  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: {
      email: true,
      name: true,
      image: true,
      bio: true,
      website: true,
      github: true,
    },
  });

  if (!user) {
    redirect("/auth/signin");
  }

  return (
    <ProfileForm
      email={user.email}
      initialValues={{
        name: user.name ?? "",
        image: user.image ?? "",
        bio: user.bio ?? "",
        website: user.website ?? "",
        github: user.github ?? "",
      }}
    />
  );
}
