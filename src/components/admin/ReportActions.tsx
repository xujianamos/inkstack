"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { deleteReport, setReportHandled } from "@/app/actions/report";

export function ReportActions({
  reportId,
  handled,
}: {
  reportId: string;
  handled: boolean;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState<"toggle" | "delete" | null>(null);

  const handleToggle = async () => {
    if (loading) return;
    setLoading("toggle");
    try {
      const result = await setReportHandled(reportId, !handled);
      if (!result.success) {
        alert(result.error);
        return;
      }
      router.refresh();
    } catch (error) {
      console.error(error);
      alert("操作失败，请稍后重试");
    } finally {
      setLoading(null);
    }
  };

  const handleDelete = async () => {
    if (loading) return;
    if (!window.confirm("确定要删除这条举报记录吗？此操作不可恢复。")) {
      return;
    }
    setLoading("delete");
    try {
      const result = await deleteReport(reportId);
      if (!result.success) {
        alert(result.error);
        return;
      }
      router.refresh();
    } catch (error) {
      console.error(error);
      alert("删除失败，请稍后重试");
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="flex gap-2">
      <button
        type="button"
        onClick={handleToggle}
        disabled={loading !== null}
        className="rounded border border-gray-200 px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-50"
      >
        {loading === "toggle" ? "处理中..." : handled ? "恢复待处理" : "标记已处理"}
      </button>
      <button
        type="button"
        onClick={handleDelete}
        disabled={loading !== null}
        className="rounded border border-red-200 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
      >
        {loading === "delete" ? "删除中..." : "删除"}
      </button>
    </div>
  );
}
