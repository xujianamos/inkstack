"use server";

import { updateTag } from "next/cache";
import { db } from "@/lib/db";
import { checkAdmin } from "@/lib/admin";
import { recordAuditLog } from "@/lib/audit";

export type CommentActionResult =
  | { success: true; message: string }
  | { success: false; error: string };

/**
 * 审核评论：通过 / 隐藏（仅管理员）
 */
export async function setCommentApproved(
  id: string,
  approved: boolean,
): Promise<CommentActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };
  if (!id) return { success: false, error: "缺少评论 ID" };

  const comment = await db.comment.findUnique({
    where: { id },
    select: { id: true, postId: true, content: true },
  });
  if (!comment) return { success: false, error: "评论不存在" };

  try {
    await db.comment.update({
      where: { id },
      data: { approved },
    });

    updateTag(`post-${comment.postId}`);
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: approved ? "comment.approve" : "comment.unapprove",
      target: id,
      detail: `${approved ? "通过" : "隐藏"}评论：${comment.content.slice(0, 50)}`,
    });

    return {
      success: true,
      message: approved ? "评论已通过审核" : "评论已隐藏",
    };
  } catch (error) {
    console.error("Failed to update comment approved:", error);
    return { success: false, error: "操作失败,请稍后重试" };
  }
}

/**
 * 删除评论及其直接回复（仅管理员）
 */
export async function deleteCommentAdmin(
  id: string,
): Promise<CommentActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };
  if (!id) return { success: false, error: "缺少评论 ID" };

  const comment = await db.comment.findUnique({
    where: { id },
    select: { id: true, postId: true, content: true },
  });
  if (!comment) return { success: false, error: "评论不存在" };

  try {
    await db.$transaction([
      db.comment.deleteMany({ where: { parentId: id } }),
      db.comment.delete({ where: { id } }),
    ]);

    updateTag(`post-${comment.postId}`);
    updateTag("posts");
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "comment.delete",
      target: id,
      detail: `删除评论：${comment.content.slice(0, 50)}`,
    });

    return { success: true, message: "评论已删除" };
  } catch (error) {
    console.error("Failed to delete comment:", error);
    return { success: false, error: "删除失败,请稍后重试" };
  }
}
