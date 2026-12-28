"use server";

import { checkAdmin } from "@/lib/admin";
import { recordAuditLog } from "@/lib/audit";
import { db } from "@/lib/db";

export type ReportActionResult =
  | { success: true; message: string }
  | { success: false; error: string };

export async function setReportHandled(id: string, handled: boolean): Promise<ReportActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };
  if (!id) return { success: false, error: "缺少举报 ID" };

  const report = await db.report.findUnique({
    where: { id },
    select: { id: true, targetType: true, targetId: true },
  });
  if (!report) return { success: false, error: "举报不存在" };

  try {
    await db.report.update({ where: { id }, data: { handled } });
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "report.handle",
      target: id,
      detail: `${handled ? "标记已处理" : "恢复待处理"}：${report.targetType} ${report.targetId}`,
    });
    return { success: true, message: handled ? "已标记处理" : "已恢复待处理" };
  } catch (error) {
    console.error("Failed to update report:", error);
    return { success: false, error: "操作失败，请稍后重试" };
  }
}

export async function deleteReport(id: string): Promise<ReportActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };
  if (!id) return { success: false, error: "缺少举报 ID" };

  const report = await db.report.findUnique({
    where: { id },
    select: { id: true, targetType: true, targetId: true },
  });
  if (!report) return { success: false, error: "举报不存在" };

  try {
    await db.report.delete({ where: { id } });
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "report.delete",
      target: id,
      detail: `删除举报：${report.targetType} ${report.targetId}`,
    });
    return { success: true, message: "举报已删除" };
  } catch (error) {
    console.error("Failed to delete report:", error);
    return { success: false, error: "删除失败，请稍后重试" };
  }
}
