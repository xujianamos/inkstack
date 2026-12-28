import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { getSingleSearchParam } from "@/lib/auth-errors";

export const metadata = {
  title: "操作日志 - 管理后台",
};

const ACTION_LABELS: Record<string, string> = {
  "auth.login": "登录",
  "auth.logout": "退出登录",
  "post.create": "创建文章",
  "post.update": "更新文章",
  "post.delete": "删除文章",
  "post.cover.upload": "上传封面",
  "tag.create": "创建标签",
  "tag.update": "更新标签",
  "tag.delete": "删除标签",
  "comment.approve": "通过评论",
  "comment.unapprove": "隐藏评论",
  "comment.delete": "删除评论",
  "feedback.delete": "删除反馈",
  "report.handle": "处理举报",
  "report.delete": "删除举报",
  "user.create": "创建用户",
  "user.role": "修改角色",
  "user.delete": "删除用户",
  "settings.update": "更新站点设置",
};

const CATEGORIES = [
  { key: "", label: "全部" },
  { key: "auth", label: "登录" },
  { key: "post", label: "文章" },
  { key: "tag", label: "标签" },
  { key: "comment", label: "评论" },
  { key: "user", label: "用户" },
  { key: "settings", label: "设置" },
  { key: "report", label: "举报" },
];

const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

type AdminLogsPageProps = {
  searchParams: Promise<{ category?: string | string[] }>;
};

export default function AdminLogsPage({ searchParams }: AdminLogsPageProps) {
  return (
    <Suspense fallback={<p className="text-gray-500">加载中...</p>}>
      <AdminLogsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function AdminLogsContent({ searchParams }: AdminLogsPageProps) {
  await connection();
  await requireAdmin("/admin/logs");

  const params = await searchParams;
  const categoryRaw = getSingleSearchParam(params.category) ?? "";
  const category = CATEGORIES.some((item) => item.key === categoryRaw)
    ? categoryRaw
    : "";

  const logs = await db.auditLog.findMany({
    where: category ? { action: { startsWith: `${category}.` } } : undefined,
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">操作日志</h1>
        <p className="mt-1 text-sm text-gray-500">
          记录登录、内容变更、权限变更等操作（最近 200 条）
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map((item) => {
          const active = category === item.key;
          return (
            <Link
              key={item.key || "all"}
              href={item.key ? `/admin/logs?category=${item.key}` : "/admin/logs"}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? "border-gray-900 bg-gray-900 text-white dark:border-white dark:bg-white dark:text-gray-900"
                  : "border-gray-200 text-gray-600 hover:bg-gray-50"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/40">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-500 dark:border-gray-800 dark:bg-gray-900/60">
            <tr>
              <th className="px-4 py-3 font-medium">时间</th>
              <th className="px-4 py-3 font-medium">操作者</th>
              <th className="px-4 py-3 font-medium">动作</th>
              <th className="px-4 py-3 font-medium">对象</th>
              <th className="px-4 py-3 font-medium">详情</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {logs.map((log) => (
              <tr
                key={log.id}
                className="hover:bg-gray-50/60 dark:hover:bg-gray-800/40"
              >
                <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">
                  {dateTimeFormatter.format(log.createdAt)}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-sm">
                  {log.actorName ?? "系统"}
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-700">
                    {ACTION_LABELS[log.action] ?? log.action}
                  </span>
                </td>
                <td className="max-w-[160px] truncate px-4 py-3 font-mono text-xs text-gray-500">
                  {log.target ?? "-"}
                </td>
                <td className="max-w-md px-4 py-3 text-sm text-gray-600 dark:text-gray-400">
                  <p className="line-clamp-2">{log.detail ?? "-"}</p>
                </td>
              </tr>
            ))}
            {logs.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-gray-500">
                  暂无操作日志
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
