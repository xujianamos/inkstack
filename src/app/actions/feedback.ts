"use server";

import { checkAdmin } from "@/lib/admin";
import { recordAuditLog } from "@/lib/audit";
import { db } from "@/lib/db";

export type FeedbackActionResult =
  | { success: true; message: string }
  | { success: false; error: string };

export async function deleteFeedback(id: string): Promise<FeedbackActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };
  if (!id) return { success: false, error: "缺少反馈 ID" };

  const feedback = await db.feedback.findUnique({
    where: { id },
    select: { id: true, content: true },
  });
  if (!feedback) return { success: false, error: "反馈不存在" };

  try {
    await db.feedback.delete({ where: { id } });
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "feedback.delete",
      target: id,
      detail: `删除反馈：${feedback.content.slice(0, 50)}`,
    });
    return { success: true, message: "反馈已删除" };
  } catch (error) {
    console.error("Failed to delete feedback:", error);
    return { success: false, error: "删除失败，请稍后重试" };
  }
}
