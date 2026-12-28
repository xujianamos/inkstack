import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatFeedbackUser } from "@/lib/feedback";
import { ReportActions } from "@/components/admin/ReportActions";

export const metadata = {
  title: "内容举报 - 管理后台",
};

const REASON_LABELS: Record<string, string> = {
  spam: "垃圾广告",
  abuse: "人身攻击/骚扰",
  illegal: "违法违规",
  other: "其他",
};

const TARGET_LABELS: Record<string, string> = {
  post: "文章",
  comment: "评论",
};

const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export default function AdminReportsPage() {
  return (
    <Suspense fallback={<p className="text-gray-500">加载中...</p>}>
      <AdminReportsContent />
    </Suspense>
  );
}

async function AdminReportsContent() {
  await connection();
  await requireAdmin("/admin/reports");

  const reports = await db.report.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      targetType: true,
      targetId: true,
      reason: true,
      detail: true,
      handled: true,
      createdAt: true,
      reporter: { select: { name: true, email: true } },
    },
  });

  const postIds = reports.filter((r) => r.targetType === "post").map((r) => r.targetId);
  const commentIds = reports.filter((r) => r.targetType === "comment").map((r) => r.targetId);
  const [posts, comments] = await Promise.all([
    postIds.length
      ? db.post.findMany({
          where: { id: { in: postIds } },
          select: { id: true, title: true, slug: true },
        })
      : Promise.resolve([]),
    commentIds.length
      ? db.comment.findMany({
          where: { id: { in: commentIds } },
          select: { id: true, content: true, post: { select: { slug: true, title: true } } },
        })
      : Promise.resolve([]),
  ]);

  const postMap = new Map(posts.map((post) => [post.id, post]));
  const commentMap = new Map(comments.map((comment) => [comment.id, comment]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">内容举报</h1>
        <p className="mt-1 text-sm text-gray-500">来自小程序的文章 / 评论举报（最近 200 条）</p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/40">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-500 dark:border-gray-800 dark:bg-gray-900/60">
            <tr>
              <th className="px-4 py-3 font-medium">时间</th>
              <th className="px-4 py-3 font-medium">举报人</th>
              <th className="px-4 py-3 font-medium">类型</th>
              <th className="px-4 py-3 font-medium">被举报内容</th>
              <th className="px-4 py-3 font-medium">原因</th>
              <th className="px-4 py-3 font-medium">说明</th>
              <th className="px-4 py-3 font-medium">状态</th>
              <th className="px-4 py-3 font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {reports.map((report) => {
              const post = report.targetType === "post" ? postMap.get(report.targetId) : undefined;
              const comment =
                report.targetType === "comment" ? commentMap.get(report.targetId) : undefined;
              return (
                <tr key={report.id} className="hover:bg-gray-50/60 dark:hover:bg-gray-800/40">
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">
                    {dateTimeFormatter.format(report.createdAt)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-sm">
                    {formatFeedbackUser(report.reporter)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-sm">
                    {TARGET_LABELS[report.targetType] ?? report.targetType}
                  </td>
                  <td className="max-w-xs px-4 py-3 text-sm text-gray-700 dark:text-gray-300">
                    {post ? (
                      <Link href={`/blog/${post.slug}`} className="text-blue-600 hover:underline">
                        {post.title}
                      </Link>
                    ) : comment ? (
                      <div>
                        <p className="line-clamp-2 whitespace-pre-wrap break-words">{comment.content}</p>
                        <Link
                          href={`/blog/${comment.post.slug}`}
                          className="text-xs text-blue-600 hover:underline"
                        >
                          所属文章：{comment.post.title}
                        </Link>
                      </div>
                    ) : (
                      <span className="text-xs text-gray-400">
                        已删除（{report.targetId}）
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-sm">
                    {REASON_LABELS[report.reason] ?? report.reason}
                  </td>
                  <td className="max-w-xs px-4 py-3 text-sm text-gray-600 dark:text-gray-400">
                    <p className="line-clamp-2 whitespace-pre-wrap break-words">
                      {report.detail ?? "-"}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span
                      className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                        report.handled
                          ? "bg-green-50 text-green-700"
                          : "bg-yellow-50 text-yellow-700"
                      }`}
                    >
                      {report.handled ? "已处理" : "待处理"}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <ReportActions reportId={report.id} handled={report.handled} />
                  </td>
                </tr>
              );
            })}
            {reports.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-gray-500">
                  暂无举报
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
