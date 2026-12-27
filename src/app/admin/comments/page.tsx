import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/utils";
import { getSingleSearchParam } from "@/lib/auth-errors";
import { CommentManager } from "@/components/admin/CommentManager";

export const metadata = {
  title: "评论管理 - 管理后台",
};

type AdminCommentsPageProps = {
  searchParams: Promise<{ postId?: string | string[] }>;
};

export default function AdminCommentsPage({
  searchParams,
}: AdminCommentsPageProps) {
  return (
    <Suspense fallback={<p className="text-gray-500">加载中...</p>}>
      <AdminCommentsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function AdminCommentsContent({ searchParams }: AdminCommentsPageProps) {
  await connection();

  await requireAdmin("/admin/comments");

  const params = await searchParams;
  const postId = getSingleSearchParam(params.postId) ?? "";
  const where = postId ? { postId } : undefined;

  const [posts, commentList, totalCount] = await Promise.all([
    db.post.findMany({
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        title: true,
        _count: { select: { comments: true } },
      },
    }),
    db.comment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        author: { select: { name: true, email: true, image: true } },
        post: { select: { id: true, title: true, slug: true } },
      },
    }),
    db.comment.count({ where }),
  ]);

  return (
    <CommentManager
      currentPostId={postId}
      totalCount={totalCount}
      posts={posts.map((post) => ({
        id: post.id,
        title: post.title,
        commentCount: post._count.comments,
      }))}
      comments={commentList.map((comment) => ({
        id: comment.id,
        content: comment.content,
        approved: comment.approved,
        createdAt: formatDate(comment.createdAt),
        parentId: comment.parentId,
        authorName: comment.author.name,
        authorEmail: comment.author.email,
        authorImage: comment.author.image,
        postId: comment.post.id,
        postTitle: comment.post.title,
        postSlug: comment.post.slug,
      }))}
    />
  );
}
