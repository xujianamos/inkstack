"use client";

import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { createUser, deleteUser, updateUserRole } from "@/app/actions/user";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type AdminUser = {
  id: string;
  name: string | null;
  email: string | null;
  image: string | null;
  role: "USER" | "ADMIN";
  createdAt: string;
  postCount: number;
  commentCount: number;
  providers: string[];
  hasPassword: boolean;
};

const EMPTY_NEW_USER = {
  name: "",
  email: "",
  password: "",
  role: "USER" as "USER" | "ADMIN",
  autoGeneratePassword: false,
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

  const [createOpen, setCreateOpen] = useState(false);
  const [newUser, setNewUser] = useState(EMPTY_NEW_USER);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdPassword, setCreatedPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const openCreateDialog = () => {
    setNewUser(EMPTY_NEW_USER);
    setCreateError(null);
    setError(null);
    setMessage(null);
    setCreatedPassword(null);
    setCopied(false);
    setCreateOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setError(null);
    setMessage(null);
    setCreatedPassword(null);
    setCopied(false);
    setCreating(true);
    try {
      const result = await createUser({
        name: newUser.name,
        email: newUser.email,
        password: newUser.password,
        role: newUser.role,
        autoGeneratePassword: newUser.autoGeneratePassword,
      });
      if (!result.success) {
        setCreateError(result.error);
        return;
      }
      setMessage(result.message);
      setCreatedPassword(result.generatedPassword ?? null);
      setNewUser(EMPTY_NEW_USER);
      setCreateOpen(false);
      router.refresh();
    } catch (err) {
      console.error(err);
      setCreateError("创建用户失败,请稍后重试");
    } finally {
      setCreating(false);
    }
  };

  const handleCopyPassword = async () => {
    if (!createdPassword) return;
    try {
      await navigator.clipboard.writeText(createdPassword);
      setCopied(true);
    } catch (err) {
      console.error(err);
    }
  };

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
        `确定删除用户「${user.name ?? user.email ?? user.id}」吗?此操作不可恢复。`,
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
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-500">共 {users.length} 位用户</span>
          <Button onClick={openCreateDialog}>+ 新增用户</Button>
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

      {createdPassword && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <p className="font-medium">
            随机密码（仅显示这一次，请复制后转交给用户）：
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="rounded bg-white px-2 py-1 font-mono text-base text-gray-900">
              {createdPassword}
            </code>
            <button
              type="button"
              onClick={handleCopyPassword}
              className="rounded border border-amber-300 bg-white px-3 py-1 text-xs hover:bg-amber-100"
            >
              {copied ? "已复制" : "复制"}
            </button>
          </div>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>新增用户</DialogTitle>
            <DialogDescription>
              手动创建一个本地账号，创建后可使用邮箱和密码登录。
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreate} className="space-y-4">
            {createError && (
              <p
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                {createError}
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-user-name">昵称（可选）</Label>
                <Input
                  id="new-user-name"
                  type="text"
                  maxLength={50}
                  value={newUser.name}
                  onChange={(e) =>
                    setNewUser({ ...newUser, name: e.target.value })
                  }
                  placeholder="留空则为未设置昵称"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-user-email">邮箱</Label>
                <Input
                  id="new-user-email"
                  type="email"
                  required
                  value={newUser.email}
                  onChange={(e) =>
                    setNewUser({ ...newUser, email: e.target.value })
                  }
                  placeholder="user@example.com"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-user-role">角色</Label>
                <Select
                  value={newUser.role}
                  onValueChange={(value) =>
                    setNewUser({
                      ...newUser,
                      role: value === "ADMIN" ? "ADMIN" : "USER",
                    })
                  }
                >
                  <SelectTrigger id="new-user-role" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="USER">普通用户</SelectItem>
                    <SelectItem value="ADMIN">管理员</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-user-password">密码</Label>
                <Input
                  id="new-user-password"
                  type="password"
                  required={!newUser.autoGeneratePassword}
                  disabled={newUser.autoGeneratePassword}
                  minLength={8}
                  maxLength={72}
                  autoComplete="new-password"
                  value={newUser.password}
                  onChange={(e) =>
                    setNewUser({ ...newUser, password: e.target.value })
                  }
                  placeholder={
                    newUser.autoGeneratePassword
                      ? "将自动生成随机密码"
                      : "至少 8 位"
                  }
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Checkbox
                id="new-user-auto-password"
                checked={newUser.autoGeneratePassword}
                onCheckedChange={(checked) =>
                  setNewUser({
                    ...newUser,
                    autoGeneratePassword: checked === true,
                    password: checked === true ? "" : newUser.password,
                  })
                }
              />
              <Label
                htmlFor="new-user-auto-password"
                className="font-normal text-muted-foreground"
              >
                自动生成随机密码（创建后显示一次，请妥善转交）
              </Label>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                disabled={creating}
              >
                取消
              </Button>
              <Button type="submit" disabled={creating}>
                {creating ? "创建中..." : "创建用户"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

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
                          {(user.name ?? user.email ?? "?").charAt(0).toUpperCase()}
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
                          {user.email ?? "未绑定邮箱"}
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
