import { db } from "@/lib/db";

export type CommentAuthor = {
  name: string | null;
  image: string | null;
};

export type CommentReplyRecord = {
  id: string;
  content: string;
  createdAt: Date;
  authorId: string;
  author: CommentAuthor;
};

export type CommentThreadRecord = CommentReplyRecord & {
  replies: CommentReplyRecord[];
};

export type CommentParentRecord = {
  id: string;
  postId: string;
  parentId: string | null;
  approved: boolean;
};

export async function getApprovedComments(postId: string): Promise<CommentThreadRecord[]> {
  return db.comment.findMany({
    where: { postId, approved: true, parentId: null },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      content: true,
      createdAt: true,
      authorId: true,
      author: { select: { name: true, image: true } },
      replies: {
        where: { approved: true },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          content: true,
          createdAt: true,
          authorId: true,
          author: { select: { name: true, image: true } },
        },
      },
    },
  });
}

export async function findCommentParent(parentId: string): Promise<CommentParentRecord | null> {
  return db.comment.findUnique({
    where: { id: parentId },
    select: { id: true, postId: true, parentId: true, approved: true },
  });
}
