import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getAdminPosts } from "@/lib/posts";
import { formatDate } from "@/lib/utils";
import { DeletePostButton } from "@/components/admin/DeletePostButton";

export const metadata = {
  title: "文章管理 - 管理后台",
};

export default function AdminPostsPage() {
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">文章管理</h1>
          <p className="mt-1 text-sm text-gray-500">
            管理所有文章，包括草稿与已发布内容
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
        <AdminPostList />
      </Suspense>
    </div>
  );
}

async function AdminPostList() {
  await connection();
  // 真正的权限校验（Proxy 只做乐观检查）
  await requireAdmin("/admin/posts");

  const posts = await getAdminPosts();

  if (posts.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-gray-300 p-8 text-center text-gray-500">
        还没有文章,点击右上角「新建文章」开始创作。
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/40">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-500 dark:border-gray-800 dark:bg-gray-900/60">
          <tr>
            <th className="px-4 py-3 font-medium">文章</th>
            <th className="px-4 py-3 font-medium">状态</th>
            <th className="px-4 py-3 font-medium">标签</th>
            <th className="px-4 py-3 font-medium">数据</th>
            <th className="px-4 py-3 font-medium">更新时间</th>
            <th className="px-4 py-3 text-right font-medium">操作</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
          {posts.map((post) => (
            <tr key={post.id} className="hover:bg-gray-50/60 dark:hover:bg-gray-800/40">
              <td className="max-w-sm px-4 py-3">
                <Link
                  href={`/admin/posts/${post.id}/edit`}
                  className="line-clamp-2 font-medium hover:text-blue-600"
                >
                  {post.title}
                </Link>
              </td>
              <td className="px-4 py-3">
                <div className="flex flex-wrap gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                      post.published
                        ? "bg-green-100 text-green-700"
                        : "bg-gray-100 text-gray-600"
                    }`}
                  >
                    {post.published ? "已发布" : "草稿"}
                  </span>
                  {post.featured && (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-700">
                      精选
                    </span>
                  )}
                </div>
              </td>
              <td className="px-4 py-3">
                <div className="flex flex-wrap gap-1.5">
                  {post.tags.map(({ tag }) => (
                    <span
                      key={tag.id}
                      className="rounded-full px-2 py-0.5 text-xs"
                      style={{
                        backgroundColor: `${tag.color}20`,
                        color: tag.color,
                      }}
                    >
                      #{tag.name}
                    </span>
                  ))}
                  {post.tags.length === 0 && (
                    <span className="text-xs text-gray-400">-</span>
                  )}
                </div>
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">
                💬 {post._count.comments} · ❤️ {post._count.likes}
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">
                {formatDate(post.updatedAt)}
              </td>
              <td className="px-4 py-3">
                <div className="flex items-center justify-end gap-2">
                  {post.published && (
                    <Link
                      href={`/blog/${post.slug}`}
                      className="rounded border border-gray-200 px-3 py-1.5 text-xs hover:bg-gray-50"
                    >
                      查看
                    </Link>
                  )}
                  <Link
                    href={`/admin/posts/${post.id}/edit`}
                    className="rounded border border-gray-200 px-3 py-1.5 text-xs hover:bg-gray-50"
                  >
                    编辑
                  </Link>
                  <DeletePostButton postId={post.id} title={post.title} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
