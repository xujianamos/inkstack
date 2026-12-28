import { after } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getApiUser, unauthorizedResponse } from "@/lib/api/client-auth";
import { findCommentParent, getApprovedComments } from "@/lib/api/comments";
import { findPublishedPostIdBySlug } from "@/lib/api/interactions";
import { parsePostSlug } from "@/lib/api/params";
import { serializeComment, serializeCommentThread } from "@/lib/api/serialize";
import { notifyCommentReply } from "@/lib/notify";
import { msgSecCheck } from "@/lib/wechat";

const commentBodySchema = z.object({
  content: z
    .string({ error: "评论内容不能为空" })
    .trim()
    .min(1, "评论内容不能为空")
    .max(5000, "评论不能超过 5000 字符"),
  parentId: z.string().trim().min(1, "无效的父评论").optional(),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const parsed = parsePostSlug(slug);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const postId = await findPublishedPostIdBySlug(parsed.data);
    if (!postId) {
      return Response.json({ error: "文章不存在" }, { status: 404 });
    }

    const user = await getApiUser(request);
    const comments = await getApprovedComments(postId);
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    return Response.json({
      data: comments.map((comment) =>
        serializeCommentThread(comment, { baseUrl, userId: user?.id ?? null }),
      ),
    });
  } catch (error) {
    console.error("Failed to load comments:", error);
    return Response.json({ error: "加载失败，请稍后重试" }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const user = await getApiUser(request);
  if (!user) return unauthorizedResponse();

  const { slug } = await params;
  const parsed = parsePostSlug(slug);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return Response.json({ error: "无效的请求体" }, { status: 400 });
  }

  const body = commentBodySchema.safeParse(json);
  if (!body.success) {
    return Response.json(
      { error: body.error.issues[0]?.message ?? "数据验证失败" },
      { status: 400 },
    );
  }

  try {
    const postId = await findPublishedPostIdBySlug(parsed.data);
    if (!postId) {
      return Response.json({ error: "文章不存在" }, { status: 404 });
    }

    const { content, parentId } = body.data;
    if (parentId) {
      const parent = await findCommentParent(parentId);
      if (!parent || parent.postId !== postId || !parent.approved) {
        return Response.json({ error: "父评论不存在" }, { status: 400 });
      }
      if (parent.parentId !== null) {
        return Response.json({ error: "只能回复一级评论" }, { status: 400 });
      }
    }

    if (!user.wechatOpenId) {
      return Response.json({ error: "内容安全检测失败，请稍后重试" }, { status: 502 });
    }
    const check = await msgSecCheck(content, user.wechatOpenId, 2);
    if (!check.ok) {
      return Response.json(
        {
          error: check.rejected
            ? "评论内容未通过安全检测，请修改后重试"
            : "内容安全检测失败，请稍后重试",
        },
        { status: check.rejected ? 400 : 502 },
      );
    }

    const created = await db.comment.create({
      data: { content, authorId: user.id, postId, parentId },
      include: { author: { select: { name: true, image: true } } },
    });
    if (parentId) {
      after(async () => {
        await notifyCommentReply({
          parentId,
          replierId: user.id,
          postId,
          slug: parsed.data,
          content,
        }).catch((error) => console.error("Failed to notify comment reply:", error));
      });
    }

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    return Response.json({
      data: serializeComment(created, { baseUrl, canDelete: true }),
    });
  } catch (error) {
    console.error("Failed to create comment:", error);
    return Response.json({ error: "评论失败，请稍后重试" }, { status: 500 });
  }
}
