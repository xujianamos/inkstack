"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  createTag,
  deleteTag,
  updateTag,
  type TagInput,
} from "@/app/actions/tag";

export type AdminTag = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  color: string;
  postCount: number;
};

const EMPTY_FORM: TagInput = {
  name: "",
  slug: "",
  description: "",
  color: "#6366f1",
};

export function TagManager({ tags }: { tags: AdminTag[] }) {
  const router = useRouter();
  const [form, setForm] = useState<TagInput>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setEditingId(null);
  };

  const startCreate = () => {
    resetForm();
    setError(null);
    setMessage(null);
  };

  const startEdit = (tag: AdminTag) => {
    setEditingId(tag.id);
    setForm({
      name: tag.name,
      slug: tag.slug,
      description: tag.description ?? "",
      color: tag.color,
    });
    setError(null);
    setMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSaving(true);

    try {
      const result = editingId
        ? await updateTag(editingId, form)
        : await createTag(form);

      if (!result.success) {
        setError(result.error);
        return;
      }

      setMessage(result.message);
      resetForm();
      router.refresh();
    } catch (err) {
      console.error(err);
      setError("保存失败,请稍后重试");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (tag: AdminTag) => {
    const hint =
      tag.postCount > 0
        ? `关联的 ${tag.postCount} 篇文章会同时移除该标签(文章不会被删除)。`
        : "";
    if (!window.confirm(`确定删除标签「${tag.name}」吗?${hint}`)) return;

    setError(null);
    setMessage(null);
    setDeletingId(tag.id);

    try {
      const result = await deleteTag(tag.id);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setMessage(result.message);
      if (editingId === tag.id) resetForm();
      router.refresh();
    } catch (err) {
      console.error(err);
      setError("删除失败,请稍后重试");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">标签管理</h1>
          <p className="mt-1 text-sm text-gray-500">
            管理文章标签的名称、slug、描述与颜色
          </p>
        </div>
        <button
          type="button"
          onClick={startCreate}
          className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200"
        >
          + 新建标签
        </button>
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

      {/* 新建 / 编辑表单 */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900/40"
      >
        <h2 className="mb-4 font-semibold">
          {editingId ? "编辑标签" : "新建标签"}
        </h2>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <div>
            <label htmlFor="tag-name" className="mb-1.5 block text-sm font-medium">
              名称
            </label>
            <input
              id="tag-name"
              type="text"
              required
              maxLength={30}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="例如：Next.js"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          <div>
            <label htmlFor="tag-slug" className="mb-1.5 block text-sm font-medium">
              slug（可选）
            </label>
            <input
              id="tag-slug"
              type="text"
              maxLength={50}
              value={form.slug ?? ""}
              onChange={(e) => setForm({ ...form, slug: e.target.value })}
              placeholder="留空自动生成，如 nextjs"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          <div>
            <label htmlFor="tag-color" className="mb-1.5 block text-sm font-medium">
              颜色
            </label>
            <div className="flex items-center gap-2">
              <input
                id="tag-color"
                type="color"
                value={form.color}
                onChange={(e) => setForm({ ...form, color: e.target.value })}
                className="h-9 w-12 cursor-pointer rounded border border-gray-300 bg-white p-0.5"
              />
              <span className="font-mono text-xs text-gray-500">{form.color}</span>
            </div>
          </div>

          <div className="md:col-span-2 xl:col-span-4">
            <label htmlFor="tag-desc" className="mb-1.5 block text-sm font-medium">
              描述（可选）
            </label>
            <textarea
              id="tag-desc"
              rows={2}
              maxLength={200}
              value={form.description ?? ""}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="简单描述这个标签"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-gray-900 px-5 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50 dark:bg-white dark:text-gray-900"
          >
            {saving ? "保存中..." : editingId ? "保存修改" : "创建标签"}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={startCreate}
              className="rounded-lg border border-gray-300 px-5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              取消编辑
            </button>
          )}
        </div>
      </form>

      {/* 标签列表 */}
      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/40">
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-500 dark:border-gray-800 dark:bg-gray-900/60">
            <tr>
              <th className="px-4 py-3 font-medium">名称</th>
              <th className="px-4 py-3 font-medium">slug</th>
              <th className="px-4 py-3 font-medium">描述</th>
              <th className="px-4 py-3 font-medium">文章数</th>
              <th className="px-4 py-3 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {tags.map((tag) => (
              <tr key={tag.id} className="hover:bg-gray-50/60 dark:hover:bg-gray-800/40">
                <td className="px-4 py-3">
                  <span className="inline-flex items-center gap-2 font-medium">
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{ backgroundColor: tag.color }}
                    />
                    {tag.name}
                  </span>
                </td>
                <td className="px-4 py-3 font-mono text-xs text-gray-500">
                  {tag.slug}
                </td>
                <td className="max-w-md truncate px-4 py-3 text-gray-600 dark:text-gray-400">
                  {tag.description || "-"}
                </td>
                <td className="px-4 py-3 tabular-nums">{tag.postCount}</td>
                <td className="px-4 py-3">
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => startEdit(tag)}
                      className="rounded border border-gray-200 px-3 py-1.5 text-xs hover:bg-gray-50"
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(tag)}
                      disabled={deletingId === tag.id}
                      className="rounded border border-red-200 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      {deletingId === tag.id ? "删除中..." : "删除"}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {tags.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-gray-500">
                  暂无标签,点击右上角「新建标签」创建第一个标签。
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
