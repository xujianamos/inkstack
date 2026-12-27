"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  deleteCommentAdmin,
  setCommentApproved,
} from "@/app/actions/admin-comment";

export type AdminComment = {
  id: string;
  content: string;
  approved: boolean;
  createdAt: string;
  parentId: string | null;
  authorName: string | null;
  authorEmail: string | null;
  authorImage: string | null;
  postId: string;
  postTitle: string;
  postSlug: string;
};

export type CommentPostOption = {
  id: string;
  title: string;
  commentCount: number;
};

export function CommentManager({
  comments,
  posts,
  currentPostId,
  totalCount,
}: {
  comments: AdminComment[];
  posts: CommentPostOption[];
  currentPostId: string;
  totalCount: number;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const handleToggleApproved = async (comment: AdminComment) => {
    setError(null);
    setMessage(null);
    setBusyId(comment.id);
    try {
      const result = await setCommentApproved(comment.id, !comment.approved);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setMessage(result.message);
      router.refresh();
    } catch (err) {
      console.error(err);
      setError("操作失败,请稍后重试");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (comment: AdminComment) => {
    if (!window.confirm("确定删除这条评论吗?其直接回复也会一并删除。")) {
      return;
    }

    setError(null);
    setMessage(null);
    setBusyId(comment.id);
    try {
      const result = await deleteCommentAdmin(comment.id);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setMessage(result.message);
      router.refresh();
    } catch (err) {
      console.error(err);
      setError("删除失败,请稍后重试");
    } finally {
      setBusyId(null);
    }
  };

  const handleFilterChange = (postId: string) => {
    router.push(
      postId
        ? `/admin/comments?postId=${encodeURIComponent(postId)}`
        : "/admin/comments",
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">评论管理</h1>
          <p className="mt-1 text-sm text-gray-500">
            审核、隐藏或删除文章评论
          </p>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={currentPostId}
            onChange={(e) => handleFilterChange(e.target.value)}
            aria-label="按文章筛选评论"
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          >
            <option value="">全部文章</option>
            {posts.map((post) => (
              <option key={post.id} value={post.id}>
                {post.title}({post.commentCount})
              </option>
            ))}
          </select>
          <span className="whitespace-nowrap text-sm text-gray-500">
            共 {totalCount} 条
          </span>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      {message && (
        <p
          role="status"
          className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700"
        >
          {message}
        </p>
      )}

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/40">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-500 dark:border-gray-800 dark:bg-gray-900/60">
            <tr>
              <th className="px-4 py-3 font-medium">评论内容</th>
              <th className="px-4 py-3 font-medium">作者</th>
              <th className="px-4 py-3 font-medium">所属文章</th>
              <th className="px-4 py-3 font-medium">状态</th>
              <th className="px-4 py-3 font-medium">时间</th>
              <th className="px-4 py-3 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {comments.map((comment) => {
              const busy = busyId === comment.id;
              return (
                <tr
                  key={comment.id}
                  className="hover:bg-gray-50/60 dark:hover:bg-gray-800/40"
                >
                  <td className="max-w-sm px-4 py-3">
                    <div className="flex items-start gap-2">
                      {comment.parentId && (
                        <span className="mt-0.5 shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-500">
                          回复
                        </span>
                      )}
                      <p className="line-clamp-2 whitespace-pre-wrap text-gray-700 dark:text-gray-300">
                        {comment.content}
                      </p>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {comment.authorImage ? (
                        <Image
                          src={comment.authorImage}
                          alt={comment.authorName ?? "用户头像"}
                          width={28}
                          height={28}
                          className="h-7 w-7 rounded-full"
                        />
                      ) : (
                        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gray-100 text-xs font-medium text-gray-600">
                          {(comment.authorName ?? comment.authorEmail ?? "?")
                            .charAt(0)
                            .toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {comment.authorName ?? "未设置昵称"}
                        </p>
                        <p className="truncate text-xs text-gray-400">
                          {comment.authorEmail}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="max-w-[180px] px-4 py-3">
                    <Link
                      href={`/blog/${comment.postSlug}`}
                      className="line-clamp-2 text-sm hover:text-blue-600"
                    >
                      {comment.postTitle}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                        comment.approved
                          ? "bg-green-100 text-green-700"
                          : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {comment.approved ? "已通过" : "待审核"}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">
                    {comment.createdAt}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleApproved(comment)}
                        className="rounded border border-gray-200 px-3 py-1.5 text-xs hover:bg-gray-50 disabled:opacity-50"
                      >
                        {comment.approved ? "隐藏" : "通过"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDelete(comment)}
                        className="rounded border border-red-200 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        {busy ? "处理中..." : "删除"}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {comments.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-gray-500">
                  {currentPostId ? "这篇文章还没有评论" : "暂无评论"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
