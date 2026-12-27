// app/actions/interaction.ts
"use server";

import { auth } from "@/auth";
import { db } from "@/lib/db";
import { updateTag } from "next/cache";

/**
 * 切换点赞状态(点赞/取消点赞)
 *
 * @param postId - 文章 ID
 * @returns 操作结果
 */
export async function toggleLike(postId: string) {
  const session = await auth();

  if (!session?.user) {
    return {
      success: false,
      error: "请先登录",
    };
  }

  // 检查是否已点赞
  const existing = await db.like.findUnique({
    where: {
      userId_postId: {
        userId: session.user.id!,
        postId,
      },
    },
  });

  try {
    if (existing) {
      // 取消点赞
      await db.like.delete({
        where: {
          userId_postId: {
            userId: session.user.id!,
            postId,
          },
        },
      });

      return { success: true, liked: false };
    } else {
      // 添加点赞
      await db.like.create({
        data: {
          userId: session.user.id!,
          postId,
        },
      });

      return { success: true, liked: true };
    }
  } catch (error) {
    console.error("Failed to toggle like:", error);
    return {
      success: false,
      error: "操作失败",
    };
  } finally {
    // 无论成功与否,都失效缓存
    updateTag(`post-${postId}`);
  }
}

/**
 * 切换收藏状态
 *
 * @param postId - 文章 ID
 * @returns 操作结果
 */
export async function toggleBookmark(postId: string) {
  const session = await auth();

  if (!session?.user) {
    return {
      success: false,
      error: "请先登录",
    };
  }

  const existing = await db.bookmark.findUnique({
    where: {
      userId_postId: {
        userId: session.user.id!,
        postId,
      },
    },
  });

  try {
    if (existing) {
      await db.bookmark.delete({
        where: {
          userId_postId: {
            userId: session.user.id!,
            postId,
          },
        },
      });

      return { success: true, bookmarked: false };
    } else {
      await db.bookmark.create({
        data: {
          userId: session.user.id!,
          postId,
        },
      });

      return { success: true, bookmarked: true };
    }
  } catch (error) {
    console.error("Failed to toggle bookmark:", error);
    return {
      success: false,
      error: "操作失败",
    };
  } finally {
    updateTag(`user-${session.user.id}`);
  }
}
