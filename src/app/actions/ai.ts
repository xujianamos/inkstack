"use server";

import { auth } from "@/auth";
import { generateExcerpt as generateExcerptWithAI } from "@/lib/ai";

/**
 * 使用 AI 生成文章摘要(Server Action)
 *
 * @param content - 文章正文
 * @returns 生成的摘要文本
 */
export async function generateExcerpt(content: string): Promise<string> {
  const session = await auth();

  if (!session?.user) {
    throw new Error("请先登录");
  }

  if (typeof content !== "string" || content.trim().length === 0) {
    throw new Error("文章内容不能为空");
  }

  return generateExcerptWithAI(content);
}
