"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { deletePost } from "@/app/actions/post";

export function DeletePostButton({
  postId,
  title,
}: {
  postId: string;
  title: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleDelete = async () => {
    if (!window.confirm(`确定要删除文章「${title}」吗?此操作不可恢复。`)) {
      return;
    }

    setLoading(true);
    try {
      const result = await deletePost(postId);
      if (!result.success) {
        alert(result.error);
        return;
      }
      router.refresh();
    } catch (error) {
      console.error(error);
      alert("删除失败,请稍后重试");
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleDelete}
      disabled={loading}
      className="rounded border border-red-200 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
    >
      {loading ? "删除中..." : "删除"}
    </button>
  );
}
