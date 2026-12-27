"use server";

import { db } from "@/lib/db";
import { checkAdmin } from "@/lib/admin";
import { recordAuditLog } from "@/lib/audit";
import { getDefaultCoverImage } from "@/lib/settings";
import { z } from "zod";
import slugify from "slugify";
import { updateTag } from "next/cache";

import { generateExcerpt, calculateReadingTime } from "@/lib/ai";

// ==================== Schema 定义 ====================

/**
 * 文章表单验证 Schema（创建与更新共用）
 */
const postSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "标题不能为空")
    .max(200, "标题不能超过 200 字符"),

  content: z.string().min(100, "文章内容至少 100 字符"),

  excerpt: z
    .string()
    .trim()
    .max(500, "摘要不能超过 500 字符")
    .optional(),

  coverImage: z
    .string()
    .trim()
    .max(500, "封面图地址不能超过 500 字符")
    .refine(
      (value) =>
        value === "" || value.startsWith("/") || /^https?:\/\//i.test(value),
      "封面图需为站内路径(以 / 开头)或 http(s) URL",
    )
    .optional(),

  tagIds: z.array(z.string()).min(1, "至少选择一个标签"),

  published: z.boolean().default(false),

  featured: z.boolean().default(false),
});

export type PostInput = z.input<typeof postSchema>;
type ValidatedPostInput = z.output<typeof postSchema>;

export type PostActionResult =
  | { success: true; postId: string; message: string }
  | {
      success: false;
      error: string;
      details?: Record<string, string[] | undefined>;
    };

function parsePostInput(data: PostInput) {
  const validated = postSchema.safeParse(data);

  if (!validated.success) {
    return {
      success: false as const,
      error: "数据验证失败",
      details: validated.error.flatten().fieldErrors as Record<
        string,
        string[] | undefined
      >,
    };
  }

  const { coverImage, excerpt, ...rest } = validated.data;

  return {
    success: true as const,
    data: {
      ...rest,
      coverImage: coverImage?.trim() || undefined,
      excerpt: excerpt?.trim() || undefined,
    },
  };
}

/**
 * AI 不可用时的摘要兜底：去除常见 Markdown 标记后截取前 150 字
 */
function createFallbackExcerpt(content: string): string {
  return content
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*`_~[\]()!-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 150);
}

/**
 * 计算摘要：优先使用表单填写的摘要；留空时尝试 AI 生成，失败则用正文兜底
 */
async function resolveExcerpt(
  content: string,
  provided?: string,
): Promise<string> {
  if (provided?.trim()) return provided.trim();

  try {
    const generated = await generateExcerpt(content);
    if (generated.trim()) return generated.trim();
  } catch (error) {
    console.error("Failed to generate excerpt:", error);
  }

  return createFallbackExcerpt(content);
}

function buildPostData(input: ValidatedPostInput) {
  return {
    title: input.title,
    content: input.content,
    coverImage: input.coverImage,
    published: input.published,
    featured: input.featured,
    tagIds: input.tagIds,
  };
}

// ==================== Server Actions ====================

/**
 * 创建新文章（仅管理员）
 */
export async function createPost(data: PostInput): Promise<PostActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };

  const parsed = parsePostInput(data);
  if (!parsed.success) {
    return { success: false, error: parsed.error, details: parsed.details };
  }

  const input = parsed.data;
  const { title, content, coverImage, published, featured, tagIds } =
    buildPostData(input);

  const excerpt = await resolveExcerpt(content, input.excerpt);
  const readingTime = calculateReadingTime(content);
  const finalCoverImage = coverImage ?? (await getDefaultCoverImage()) ?? undefined;

  // 生成 URL 友好的 slug；中文标题可能生成空串，此时用随机后缀兜底
  const baseSlug =
    slugify(title, { lower: true, strict: true }) || `post-${Date.now()}`;
  const existingPost = await db.post.findUnique({
    where: { slug: baseSlug },
    select: { id: true },
  });
  const slug = existingPost ? `${baseSlug}-${Date.now()}` : baseSlug;

  try {
    const post = await db.post.create({
      data: {
        title,
        slug,
        content,
        excerpt,
        coverImage: finalCoverImage,
        readingTime,
        published,
        featured,
        publishedAt: published ? new Date() : null,
        authorId: admin.userId,
        tags: {
          create: tagIds.map((tagId) => ({
            tag: { connect: { id: tagId } },
          })),
        },
      },
    });

    // 失效相关缓存
    updateTag("posts");
    updateTag(`user-${admin.userId}`);
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "post.create",
      target: post.id,
      detail: `创建文章《${title}》${published ? "(已发布)" : "(草稿)"}`,
    });

    return { success: true, postId: post.id, message: "文章创建成功" };
  } catch (error) {
    console.error("Failed to create post:", error);
    return { success: false, error: "创建文章失败,请稍后重试" };
  }
}

/**
 * 更新文章（仅管理员）
 */
export async function updatePost(
  id: string,
  data: PostInput,
): Promise<PostActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };
  if (!id) return { success: false, error: "缺少文章 ID" };

  const parsed = parsePostInput(data);
  if (!parsed.success) {
    return { success: false, error: parsed.error, details: parsed.details };
  }

  const existing = await db.post.findUnique({
    where: { id },
    select: { id: true, authorId: true, publishedAt: true, title: true },
  });
  if (!existing) {
    return { success: false, error: "文章不存在" };
  }

  const input = parsed.data;
  const { title, content, coverImage, published, featured, tagIds } =
    buildPostData(input);

  const excerpt = await resolveExcerpt(content, input.excerpt);
  const readingTime = calculateReadingTime(content);
  const finalCoverImage =
    coverImage ?? (await getDefaultCoverImage()) ?? null;
  // 首次发布时记录发布时间；取消发布时清空
  const publishedAt = published ? (existing.publishedAt ?? new Date()) : null;

  try {
    await db.post.update({
      where: { id },
      data: {
        title,
        content,
        excerpt,
        coverImage: finalCoverImage,
        readingTime,
        published,
        featured,
        publishedAt,
        // 重建文章-标签关联
        tags: {
          deleteMany: {},
          create: tagIds.map((tagId) => ({
            tag: { connect: { id: tagId } },
          })),
        },
      },
    });

    updateTag("posts");
    updateTag(`post-${id}`);
    updateTag(`user-${existing.authorId}`);
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "post.update",
      target: id,
      detail: `更新文章《${title}》${published ? "(已发布)" : "(草稿)"}`,
    });

    return { success: true, postId: id, message: "文章更新成功" };
  } catch (error) {
    console.error("Failed to update post:", error);
    return { success: false, error: "更新文章失败,请稍后重试" };
  }
}

/**
 * 删除文章（仅管理员）
 */
export async function deletePost(id: string): Promise<PostActionResult> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };
  if (!id) return { success: false, error: "缺少文章 ID" };

  const existing = await db.post.findUnique({
    where: { id },
    select: { id: true, authorId: true, title: true },
  });
  if (!existing) {
    return { success: false, error: "文章不存在" };
  }

  try {
    // 关联的标签、评论、点赞、收藏由数据库级联删除
    await db.post.delete({ where: { id } });

    updateTag("posts");
    updateTag(`post-${id}`);
    updateTag(`user-${existing.authorId}`);
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "post.delete",
      target: id,
      detail: `删除文章《${existing.title}》`,
    });

    return { success: true, postId: id, message: "文章已删除" };
  } catch (error) {
    console.error("Failed to delete post:", error);
    return { success: false, error: "删除文章失败,请稍后重试" };
  }
}
