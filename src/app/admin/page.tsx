import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/utils";

export const metadata = {
  title: "数据概览 - 管理后台",
};

export default function AdminOverviewPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">数据概览</h1>
          <p className="mt-1 text-sm text-gray-500">
            管理后台的整体运行情况
          </p>
        </div>
        <Link
          href="/admin/posts/new"
          className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200"
        >
          + 新建文章
        </Link>
      </div>

      <Suspense fallback={<p className="text-gray-500">加载中...</p>}>
        <OverviewContent />
      </Suspense>
    </div>
  );
}

async function OverviewContent() {
  await connection();
  await requireAdmin("/admin");

  const [
    postCount,
    publishedCount,
    userCount,
    tagCount,
    commentCount,
    recentPosts,
    recentUsers,
  ] = await Promise.all([
    db.post.count(),
    db.post.count({ where: { published: true } }),
    db.user.count(),
    db.tag.count(),
    db.comment.count(),
    db.post.findMany({
      take: 5,
      orderBy: { updatedAt: "desc" },
      select: { id: true, title: true, published: true, updatedAt: true },
    }),
    db.user.findMany({
      take: 5,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
      },
    }),
  ]);

  const stats = [
    {
      label: "文章总数",
      value: postCount,
      hint: `已发布 ${publishedCount} · 草稿 ${postCount - publishedCount}`,
      href: "/admin/posts",
    },
    {
      label: "用户总数",
      value: userCount,
      hint: "管理员与普通用户",
      href: "/admin/users",
    },
    {
      label: "标签总数",
      value: tagCount,
      hint: "文章分类标签",
      href: "/admin/tags",
    },
    {
      label: "评论总数",
      value: commentCount,
      hint: "全部评论",
      href: "/admin/posts",
    },
  ];

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <Link
            key={stat.label}
            href={stat.href}
            className="rounded-xl border border-gray-200 bg-white p-5 transition-shadow hover:shadow-md dark:border-gray-800 dark:bg-gray-900/40"
          >
            <p className="text-sm text-gray-500">{stat.label}</p>
            <p className="mt-2 text-3xl font-bold tabular-nums">
              {stat.value}
            </p>
            <p className="mt-1 text-xs text-gray-400">{stat.hint}</p>
          </Link>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900/40">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold">最近更新的文章</h2>
            <Link
              href="/admin/posts"
              className="text-sm text-blue-600 hover:underline"
            >
              查看全部
            </Link>
          </div>
          {recentPosts.length === 0 ? (
            <p className="text-sm text-gray-500">暂无文章</p>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {recentPosts.map((post) => (
                <li
                  key={post.id}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <Link
                    href={`/admin/posts/${post.id}/edit`}
                    className="truncate text-sm font-medium hover:text-blue-600"
                  >
                    {post.title}
                  </Link>
                  <span className="shrink-0 text-xs text-gray-400">
                    {post.published ? "已发布" : "草稿"} ·{" "}
                    {formatDate(post.updatedAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900/40">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold">最近注册的用户</h2>
            <Link
              href="/admin/users"
              className="text-sm text-blue-600 hover:underline"
            >
              查看全部
            </Link>
          </div>
          {recentUsers.length === 0 ? (
            <p className="text-sm text-gray-500">暂无用户</p>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {recentUsers.map((user) => (
                <li
                  key={user.id}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {user.name ?? "未设置昵称"}
                    </p>
                    <p className="truncate text-xs text-gray-400">
                      {user.email}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-gray-400">
                    {user.role === "ADMIN" ? "管理员" : "普通用户"} ·{" "}
                    {formatDate(user.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
