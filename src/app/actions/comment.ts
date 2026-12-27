// app/actions/comment.ts
"use server";

import { auth } from "@/auth";
import { db } from "@/lib/db";
import { z } from "zod";
import { updateTag } from "next/cache";

const commentSchema = z.object({
  postId: z.string().min(1, "文章 ID 不能为空"),
  content: z
    .string()
    .min(1, "评论内容不能为空")
    .max(5000, "评论不能超过 5000 字符"),
  parentId: z.string().optional(), // 回复评论时填写
});

type CreateCommentInput = z.infer<typeof commentSchema>;

/**
 * 发表评论
 *
 * @param data - 评论数据
 * @returns 创建结果
 */
export async function createComment(data: CreateCommentInput) {
  // 1. 身份验证
  const session = await auth();

  if (!session?.user) {
    return {
      success: false,
      error: "请先登录后再评论",
    };
  }

  // 2. 数据验证
  const validated = commentSchema.safeParse(data);

  if (!validated.success) {
    return {
      success: false,
      error: "数据验证失败",
      details: validated.error.flatten().fieldErrors,
    };
  }

  // 3. 检查文章是否存在
  const post = await db.post.findUnique({
    where: { id: validated.data.postId },
    select: { id: true, published: true },
  });

  if (!post || !post.published) {
    return {
      success: false,
      error: "文章不存在或未发布",
    };
  }

  // 4. 如果是回复,检查父评论是否存在
  if (validated.data.parentId) {
    const parentComment = await db.comment.findUnique({
      where: { id: validated.data.parentId },
    });

    if (!parentComment) {
      return {
        success: false,
        error: "父评论不存在",
      };
    }
  }

  try {
    // 5. 创建评论
    const comment = await db.comment.create({
      data: {
        content: validated.data.content,
        authorId: session.user.id!,
        postId: validated.data.postId,
        parentId: validated.data.parentId,
        approved: true, // 默认通过审核(可改为 false 启用审核)
      },
      include: {
        author: {
          select: { id: true, name: true, image: true },
        },
      },
    });

    // 6. 失效缓存
    updateTag(`post-${validated.data.postId}`);

    return {
      success: true,
      comment,
      message: "评论成功",
    };
  } catch (error) {
    console.error("Failed to create comment:", error);
    return {
      success: false,
      error: "评论失败,请稍后重试",
    };
  }
}
