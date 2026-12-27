"use server";

import { randomInt } from "node:crypto";
import { hash } from "bcryptjs";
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
      detail: `修改用户 ${target.email ?? target.id} 角色：${target.role} -> ${parsedRole.data}`,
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
      detail: `删除用户 ${target.email ?? target.id}`,
    });
    return { success: true, message: "用户已删除" };
  } catch (error) {
    console.error("Failed to delete user:", error);
    return { success: false, error: "删除用户失败,请稍后重试" };
  }
}

export type CreateUserResult =
  | { success: true; message: string; generatedPassword?: string }
  | { success: false; error: string };

export type CreateUserInput = {
  name?: string;
  email: string;
  password?: string;
  role: string;
  autoGeneratePassword: boolean;
};

const RANDOM_PASSWORD_CHARSET =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
const RANDOM_PASSWORD_LENGTH = 12;

/**
 * 生成随机初始密码（12 位，同时包含大写字母、小写字母和数字）
 */
function generateRandomPassword(length = RANDOM_PASSWORD_LENGTH): string {
  const groups = [
    "ABCDEFGHJKLMNPQRSTUVWXYZ",
    "abcdefghijkmnpqrstuvwxyz",
    "23456789",
  ];
  const chars: string[] = groups.map(
    (group) => group[randomInt(group.length)],
  );
  while (chars.length < length) {
    chars.push(RANDOM_PASSWORD_CHARSET[randomInt(RANDOM_PASSWORD_CHARSET.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

const createUserSchema = z
  .object({
    name: z.string().trim().max(50, "昵称不能超过 50 个字符").optional(),
    email: z.string().trim().email("请输入有效的邮箱地址"),
    password: z.string().max(72, "密码不能超过 72 位").optional(),
    role: roleSchema,
    autoGeneratePassword: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (!data.autoGeneratePassword) {
      const password = data.password ?? "";
      if (password.length < 8) {
        ctx.addIssue({
          code: "custom",
          path: ["password"],
          message: "密码至少 8 位",
        });
      }
    }
  });

/**
 * 手动新增用户（仅管理员）
 * - 支持手动设置密码，或由服务端生成随机初始密码（仅在结果中返回一次）
 */
export async function createUser(
  input: CreateUserInput,
): Promise<CreateUserResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };

  const autoGeneratePassword = Boolean(input?.autoGeneratePassword);
  const rawName = typeof input?.name === "string" ? input.name.trim() : "";

  const parsed = createUserSchema.safeParse({
    name: rawName || undefined,
    email: typeof input?.email === "string" ? input.email : "",
    password: autoGeneratePassword
      ? undefined
      : typeof input?.password === "string"
        ? input.password
        : "",
    role: input?.role,
    autoGeneratePassword,
  });
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "数据验证失败",
    };
  }

  const email = parsed.data.email.toLowerCase();

  const existing = await db.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existing) {
    return { success: false, error: "该邮箱已被使用" };
  }

  const generatedPassword = autoGeneratePassword
    ? generateRandomPassword()
    : undefined;
  const plainPassword = generatedPassword ?? parsed.data.password ?? "";

  try {
    const passwordHash = await hash(plainPassword, 10);
    const user = await db.user.create({
      data: {
        name: parsed.data.name || null,
        email,
        passwordHash,
        role: parsed.data.role,
      },
      select: { id: true },
    });
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "user.create",
      target: user.id,
      detail: `创建用户 ${email}（角色：${
        parsed.data.role === "ADMIN" ? "管理员" : "普通用户"
      }）`,
    });
    return {
      success: true,
      message: "用户已创建",
      ...(generatedPassword ? { generatedPassword } : {}),
    };
  } catch (error) {
    console.error("Failed to create user:", error);
    return { success: false, error: "创建用户失败,请稍后重试" };
  }
}
