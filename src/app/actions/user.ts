"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { checkAdmin } from "@/lib/admin";
import { recordAuditLog } from "@/lib/audit";

export type UserActionResult =
  | { success: true; message: string }
  | { success: false; error: string };

const roleSchema = z.enum(["USER", "ADMIN"]);

/**
 * 修改用户角色（仅管理员）
 * - 不能修改自己的角色，避免把自己锁在后台之外
 * - 不能降级最后一个管理员
 */
export async function updateUserRole(
  userId: string,
  role: string,
): Promise<UserActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };
  if (!userId) return { success: false, error: "缺少用户 ID" };

  const parsedRole = roleSchema.safeParse(role);
  if (!parsedRole.success) {
    return { success: false, error: "无效的角色" };
  }

  if (userId === admin.userId) {
    return { success: false, error: "不能修改自己的角色,请让其他管理员操作" };
  }

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, email: true },
  });
  if (!target) return { success: false, error: "用户不存在" };

  if (parsedRole.data === target.role) {
    return { success: true, message: "角色未发生变化" };
  }

  if (target.role === "ADMIN" && parsedRole.data === "USER") {
    const adminCount = await db.user.count({ where: { role: "ADMIN" } });
    if (adminCount <= 1) {
      return { success: false, error: "不能降级最后一个管理员" };
    }
  }

  try {
    await db.user.update({
      where: { id: userId },
      data: { role: parsedRole.data },
    });
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "user.role",
      target: userId,
      detail: `修改用户 ${target.email} 角色：${target.role} -> ${parsedRole.data}`,
    });
    return {
      success: true,
      message: parsedRole.data === "ADMIN" ? "已设为管理员" : "已设为普通用户",
    };
  } catch (error) {
    console.error("Failed to update user role:", error);
    return { success: false, error: "修改角色失败,请稍后重试" };
  }
}

/**
 * 删除用户（仅管理员）
 * - 不能删除自己
 * - 有文章或评论的用户不允许删除，避免破坏内容数据
 */
export async function deleteUser(userId: string): Promise<UserActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };
  if (!userId) return { success: false, error: "缺少用户 ID" };

  if (userId === admin.userId) {
    return { success: false, error: "不能删除当前登录的账号" };
  }

  const target = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      email: true,
      _count: { select: { posts: true, comments: true } },
    },
  });
  if (!target) return { success: false, error: "用户不存在" };

  if (target._count.posts > 0 || target._count.comments > 0) {
    return {
      success: false,
      error: "该用户已有文章或评论,不能直接删除",
    };
  }

  if (target.role === "ADMIN") {
    const adminCount = await db.user.count({ where: { role: "ADMIN" } });
    if (adminCount <= 1) {
      return { success: false, error: "不能删除最后一个管理员" };
    }
  }

  try {
    // 关联的账号、会话、点赞、收藏记录会级联删除
    await db.user.delete({ where: { id: userId } });
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "user.delete",
      target: userId,
      detail: `删除用户 ${target.email}`,
    });
    return { success: true, message: "用户已删除" };
  } catch (error) {
    console.error("Failed to delete user:", error);
    return { success: false, error: "删除用户失败,请稍后重试" };
  }
}
