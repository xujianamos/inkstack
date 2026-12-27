"use client";

import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { deleteUser, updateUserRole } from "@/app/actions/user";

export type AdminUser = {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
  role: "USER" | "ADMIN";
  createdAt: string;
  postCount: number;
  commentCount: number;
  providers: string[];
  hasPassword: boolean;
};

export function UserManager({
  users,
  currentUserId,
}: {
  users: AdminUser[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const handleRoleChange = async (user: AdminUser, nextRole: "USER" | "ADMIN") => {
    setError(null);
    setMessage(null);
    setBusyId(user.id);
    try {
      const result = await updateUserRole(user.id, nextRole);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setMessage(result.message);
      router.refresh();
    } catch (err) {
      console.error(err);
      setError("修改角色失败,请稍后重试");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (user: AdminUser) => {
    if (
      !window.confirm(
        `确定删除用户「${user.name ?? user.email}」吗?此操作不可恢复。`,
      )
    ) {
      return;
    }

    setError(null);
    setMessage(null);
    setBusyId(user.id);
    try {
      const result = await deleteUser(user.id);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setMessage(result.message);
      router.refresh();
    } catch (err) {
      console.error(err);
      setError("删除用户失败,请稍后重试");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">用户管理</h1>
          <p className="mt-1 text-sm text-gray-500">
            查看用户、调整管理员角色、删除无内容的账号
          </p>
        </div>
        <span className="text-sm text-gray-500">共 {users.length} 位用户</span>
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
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-500 dark:border-gray-800 dark:bg-gray-900/60">
            <tr>
              <th className="px-4 py-3 font-medium">用户</th>
              <th className="px-4 py-3 font-medium">角色</th>
              <th className="px-4 py-3 font-medium">登录方式</th>
              <th className="px-4 py-3 font-medium">内容</th>
              <th className="px-4 py-3 font-medium">注册时间</th>
              <th className="px-4 py-3 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {users.map((user) => {
              const isSelf = user.id === currentUserId;
              const busy = busyId === user.id;
              return (
                <tr
                  key={user.id}
                  className="hover:bg-gray-50/60 dark:hover:bg-gray-800/40"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {user.image ? (
                        <Image
                          src={user.image}
                          alt={user.name ?? "用户头像"}
                          width={36}
                          height={36}
                          className="h-9 w-9 rounded-full"
                        />
                      ) : (
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-100 text-sm font-medium text-blue-700">
                          {(user.name ?? user.email).charAt(0).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 font-medium">
                          <span className="truncate">
                            {user.name ?? "未设置昵称"}
                          </span>
                          {isSelf && (
                            <span className="shrink-0 rounded bg-blue-100 px-1.5 py-0.5 text-xs font-medium text-blue-700">
                              当前账号
                            </span>
                          )}
                        </p>
                        <p className="truncate text-xs text-gray-400">
                          {user.email}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                        user.role === "ADMIN"
                          ? "bg-amber-100 text-amber-700"
                          : "bg-gray-100 text-gray-600"
                      }`}
                    >
                      {user.role === "ADMIN" ? "管理员" : "普通用户"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">
                    <div className="flex flex-wrap gap-1">
                      {user.providers.map((provider) => (
                        <span
                          key={provider}
                          className="rounded bg-gray-100 px-1.5 py-0.5"
                        >
                          {provider === "github" ? "GitHub" : provider}
                        </span>
                      ))}
                      {user.hasPassword && (
                        <span className="rounded bg-gray-100 px-1.5 py-0.5">
                          邮箱密码
                        </span>
                      )}
                      {!user.hasPassword && user.providers.length === 0 && (
                        <span className="text-gray-400">-</span>
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">
                    📝 {user.postCount} · 💬 {user.commentCount}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">
                    {user.createdAt}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      {user.role === "ADMIN" ? (
                        <button
                          type="button"
                          disabled={isSelf || busy}
                          onClick={() => handleRoleChange(user, "USER")}
                          className="rounded border border-gray-200 px-3 py-1.5 text-xs hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          设为普通用户
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRoleChange(user, "ADMIN")}
                          className="rounded border border-gray-200 px-3 py-1.5 text-xs hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          设为管理员
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isSelf || busy}
                        onClick={() => handleDelete(user)}
                        className="rounded border border-red-200 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {busy ? "处理中..." : "删除"}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {users.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-gray-500">
                  暂无用户
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
