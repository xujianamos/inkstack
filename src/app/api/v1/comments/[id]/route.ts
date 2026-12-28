import { db } from "@/lib/db";
import { getApiUser, unauthorizedResponse } from "@/lib/api/client-auth";

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getApiUser(request);
  if (!user) return unauthorizedResponse();

  const { id } = await params;
  const commentId = id.trim();
  if (!commentId) {
    return Response.json({ error: "无效的评论标识" }, { status: 400 });
  }

  try {
    const comment = await db.comment.findUnique({
      where: { id: commentId },
      select: { id: true, authorId: true },
    });
    if (!comment) {
      return Response.json({ error: "评论不存在" }, { status: 404 });
    }
    if (comment.authorId !== user.id) {
      return Response.json({ error: "无权删除该评论" }, { status: 403 });
    }

    await db.$transaction([
      db.comment.deleteMany({ where: { parentId: commentId } }),
      db.comment.delete({ where: { id: commentId } }),
    ]);
    return Response.json({ data: { deleted: true } });
  } catch (error) {
    console.error("Failed to delete comment:", error);
    return Response.json({ error: "删除失败，请稍后重试" }, { status: 500 });
  }
}
