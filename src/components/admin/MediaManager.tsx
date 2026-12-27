"use client";

import { useActionState, useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  deleteMedia,
  uploadMedia,
  type MediaFormState,
} from "@/app/actions/media";

export type AdminMediaFile = {
  filename: string;
  url: string;
  size: number;
  updatedAt: string;
};

const initialState: MediaFormState = {};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function MediaManager({ files }: { files: AdminMediaFile[] }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(uploadMedia, initialState);
  const [busyFile, setBusyFile] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (state.url) router.refresh();
  }, [state.url, router]);

  const handleCopy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      window.prompt("复制图片地址:", url);
    }
  };

  const handleDelete = async (file: AdminMediaFile) => {
    if (!window.confirm(`确定删除图片「${file.filename}」吗?`)) return;

    setError(null);
    setMessage(null);
    setBusyFile(file.filename);
    try {
      const result = await deleteMedia(file.url);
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
      setBusyFile(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">媒体库</h1>
        <p className="mt-1 text-sm text-gray-500">
          上传图片到 Vercel Blob,复制地址后可用于文章封面或正文
        </p>
      </div>

      {/* 上传表单 */}
      <form
        action={formAction}
        className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900/40"
      >
        <h2 className="mb-4 font-semibold">上传图片</h2>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <input
            type="file"
            name="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            required
            className="block w-full max-w-md text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-gray-900 file:px-4 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-gray-800"
          />
          <button
            type="submit"
            disabled={pending}
            className="shrink-0 rounded-lg bg-gray-900 px-5 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50 dark:bg-white dark:text-gray-900"
          >
            {pending ? "上传中..." : "上传"}
          </button>
        </div>
        <p className="mt-2 text-xs text-gray-400">
          支持 JPG、PNG、WebP、GIF,单个文件不超过 4MB
        </p>

        {state.error && (
          <p
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {state.error}
          </p>
        )}
        {state.message && (
          <p
            role="status"
            className="mt-4 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700"
          >
            {state.message}
            {state.url && (
              <span className="ml-2 font-mono text-xs">{state.url}</span>
            )}
          </p>
        )}
      </form>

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

      {/* 图片列表 */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold">已上传图片</h2>
          <span className="text-sm text-gray-500">共 {files.length} 张</span>
        </div>

        {files.length === 0 ? (
          <p className="rounded-xl border border-dashed border-gray-300 p-10 text-center text-gray-500">
            还没有上传图片,使用上方表单上传第一张图片吧。
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {files.map((file) => (
              <div
                key={file.filename}
                className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900/40"
              >
                <div className="relative h-40 w-full bg-gray-100">
                  <Image
                    src={file.url}
                    alt={file.filename}
                    fill
                    sizes="(max-width: 640px) 100vw, 320px"
                    className="object-cover"
                  />
                </div>
                <div className="space-y-2 p-3">
                  <p
                    className="truncate text-xs font-medium"
                    title={file.filename}
                  >
                    {file.filename}
                  </p>
                  <p className="text-xs text-gray-400">
                    {formatSize(file.size)}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(file.url)}
                      className="flex-1 rounded border border-gray-200 px-2 py-1.5 text-xs hover:bg-gray-50"
                    >
                      {copied === file.url ? "已复制" : "复制地址"}
                    </button>
                    <button
                      type="button"
                      disabled={busyFile === file.filename}
                      onClick={() => handleDelete(file)}
                      className="rounded border border-red-200 px-2 py-1.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      {busyFile === file.filename ? "删除中..." : "删除"}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
