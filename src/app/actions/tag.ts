"use server";

import slugify from "slugify";
import { z } from "zod";
import { updateTag as expireTag } from "next/cache";
import { db } from "@/lib/db";
import { checkAdmin } from "@/lib/admin";
import { recordAuditLog } from "@/lib/audit";

export type TagInput = {
  name: string;
  slug?: string;
  description?: string;
  color: string;
};

export type TagActionResult =
  | { success: true; message: string }
  | { success: false; error: string };

const tagSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "标签名称不能为空")
    .max(30, "标签名称不能超过 30 个字符"),
  slug: z
    .string()
    .trim()
    .max(50, "slug 不能超过 50 个字符")
    .regex(/^[a-z0-9-]*$/, "slug 只能包含小写字母、数字和连字符")
    .optional(),
  description: z.string().trim().max(200, "描述不能超过 200 个字符").optional(),
  color: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "颜色格式应为 #RRGGBB,例如 #6366f1"),
});

function parseTagInput(data: TagInput) {
  const parsed = tagSchema.safeParse(data);
  if (!parsed.success) {
    return {
      success: false as const,
      error: parsed.error.issues[0]?.message ?? "数据验证失败",
    };
  }
  return { success: true as const, data: parsed.data };
}

function resolveSlug(name: string, provided?: string): string {
  const manual = provided?.trim();
  if (manual) return manual;
  return slugify(name, { lower: true, strict: true }) || `tag-${Date.now()}`;
}

/**
 * 创建标签（仅管理员）
 */
export async function createTag(data: TagInput): Promise<TagActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };

  const parsed = parseTagInput(data);
  if (!parsed.success) return { success: false, error: parsed.error };

  const { name, description, color } = parsed.data;
  const slug = resolveSlug(name, parsed.data.slug);

  const conflict = await db.tag.findFirst({
    where: { OR: [{ name }, { slug }] },
    select: { name: true, slug: true },
  });
  if (conflict?.name === name) {
    return { success: false, error: "已存在同名标签" };
  }
  if (conflict?.slug === slug) {
    return { success: false, error: "slug 已被占用,请更换一个" };
  }

  try {
    const tag = await db.tag.create({
      data: {
        name,
        slug,
        description: description || null,
        color,
      },
    });
    expireTag("posts");
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "tag.create",
      target: tag.id,
      detail: `创建标签「${name}」`,
    });
    return { success: true, message: "标签创建成功" };
  } catch (error) {
    console.error("Failed to create tag:", error);
    return { success: false, error: "创建标签失败,请稍后重试" };
  }
}

/**
 * 更新标签（仅管理员）
 */
export async function updateTag(
  id: string,
  data: TagInput,
): Promise<TagActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };
  if (!id) return { success: false, error: "缺少标签 ID" };

  const parsed = parseTagInput(data);
  if (!parsed.success) return { success: false, error: parsed.error };

  const existing = await db.tag.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) return { success: false, error: "标签不存在" };

  const { name, description, color } = parsed.data;
  const slug = resolveSlug(name, parsed.data.slug);

  const conflict = await db.tag.findFirst({
    where: {
      id: { not: id },
      OR: [{ name }, { slug }],
    },
    select: { name: true, slug: true },
  });
  if (conflict?.name === name) {
    return { success: false, error: "已存在同名标签" };
  }
  if (conflict?.slug === slug) {
    return { success: false, error: "slug 已被占用,请更换一个" };
  }

  try {
    await db.tag.update({
      where: { id },
      data: {
        name,
        slug,
        description: description || null,
        color,
      },
    });
    expireTag("posts");
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "tag.update",
      target: id,
      detail: `更新标签「${name}」`,
    });
    return { success: true, message: "标签更新成功" };
  } catch (error) {
    console.error("Failed to update tag:", error);
    return { success: false, error: "更新标签失败,请稍后重试" };
  }
}

/**
 * 删除标签（仅管理员）
 * 标签与文章的关联记录会级联删除（文章本身不受影响）
 */
export async function deleteTag(id: string): Promise<TagActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };
  if (!id) return { success: false, error: "缺少标签 ID" };

  const existing = await db.tag.findUnique({
    where: { id },
    select: { id: true, name: true },
  });
  if (!existing) return { success: false, error: "标签不存在" };

  try {
    await db.tag.delete({ where: { id } });
    expireTag("posts");
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "tag.delete",
      target: id,
      detail: `删除标签「${existing.name}」`,
    });
    return { success: true, message: "标签已删除" };
  } catch (error) {
    console.error("Failed to delete tag:", error);
    return { success: false, error: "删除标签失败,请稍后重试" };
  }
}
