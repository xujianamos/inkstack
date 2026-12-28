import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatFeedbackUser } from "@/lib/feedback";
import { DeleteFeedbackButton } from "@/components/admin/DeleteFeedbackButton";

export const metadata = {
  title: "用户反馈 - 管理后台",
};

const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export default function AdminFeedbackPage() {
  return (
    <Suspense fallback={<p className="text-gray-500">加载中...</p>}>
      <AdminFeedbackContent />
    </Suspense>
  );
}

async function AdminFeedbackContent() {
  await connection();
  await requireAdmin("/admin/feedback");

  const feedbacks = await db.feedback.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      content: true,
      contact: true,
      createdAt: true,
      user: { select: { name: true, email: true } },
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">用户反馈</h1>
        <p className="mt-1 text-sm text-gray-500">来自小程序「反馈与建议」的提交（最近 200 条）</p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/40">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-500 dark:border-gray-800 dark:bg-gray-900/60">
            <tr>
              <th className="px-4 py-3 font-medium">时间</th>
              <th className="px-4 py-3 font-medium">用户</th>
              <th className="px-4 py-3 font-medium">联系方式</th>
              <th className="px-4 py-3 font-medium">内容</th>
              <th className="px-4 py-3 font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {feedbacks.map((feedback) => (
              <tr key={feedback.id} className="hover:bg-gray-50/60 dark:hover:bg-gray-800/40">
                <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">
                  {dateTimeFormatter.format(feedback.createdAt)}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-sm">
                  {formatFeedbackUser(feedback.user)}
                </td>
                <td className="max-w-[180px] truncate px-4 py-3 text-sm text-gray-600 dark:text-gray-400">
                  {feedback.contact ?? "-"}
                </td>
                <td className="max-w-md px-4 py-3 text-sm text-gray-700 dark:text-gray-300">
                  <p className="whitespace-pre-wrap break-words">{feedback.content}</p>
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <DeleteFeedbackButton feedbackId={feedback.id} />
                </td>
              </tr>
            ))}
            {feedbacks.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-gray-500">
                  暂无反馈
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
