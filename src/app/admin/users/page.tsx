import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/utils";
import { UserManager } from "@/components/admin/UserManager";

export const metadata = {
  title: "用户管理 - 管理后台",
};

export default function AdminUsersPage() {
  return (
    <Suspense fallback={<p className="text-gray-500">加载中...</p>}>
      <AdminUsersContent />
    </Suspense>
  );
}

async function AdminUsersContent() {
  await connection();

  const session = await requireAdmin("/admin/users");

  const userList = await db.user.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      role: true,
      createdAt: true,
      passwordHash: true,
      accounts: { select: { provider: true } },
      _count: { select: { posts: true, comments: true } },
    },
  });

  return (
    <UserManager
      currentUserId={session.user.id}
      users={userList.map((user) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        image: user.image,
        role: user.role,
        createdAt: formatDate(user.createdAt),
        postCount: user._count.posts,
        commentCount: user._count.comments,
        providers: user.accounts.map((account) => account.provider),
        hasPassword: Boolean(user.passwordHash),
      }))}
    />
  );
}
