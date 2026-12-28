import { db } from "@/lib/db";
import type { PostListItemSource } from "./serialize";

export type MyCommentRecord = {
  id: string;
  content: string;
  createdAt: Date;
  parentId: string | null;
  post: { slug: string; title: string };
};

type Pagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type LikedPostsPage = {
  posts: PostListItemSource[];
  pagination: Pagination;
};

export type MyCommentsPage = {
  comments: MyCommentRecord[];
  pagination: Pagination;
};

function buildPagination(page: number, pageSize: number, total: number): Pagination {
  return { page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
}

export async function getLikedPosts(
  userId: string,
  { page, pageSize }: { page: number; pageSize: number },
): Promise<LikedPostsPage> {
  const where = { userId, post: { published: true } };
  const [likes, total] = await Promise.all([
    db.like.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        post: {
          include: {
            author: { select: { name: true, image: true } },
            tags: {
              include: {
                tag: { select: { id: true, name: true, slug: true, color: true } },
              },
            },
          },
        },
      },
    }),
    db.like.count({ where }),
  ]);

  return {
    posts: likes.map(({ post }) => ({
      id: post.id,
      title: post.title,
      slug: post.slug,
      excerpt: post.excerpt,
      coverImage: post.coverImage,
      publishedAt: post.publishedAt,
      createdAt: post.createdAt,
      readingTime: post.readingTime,
      viewCount: post.viewCount,
      tags: post.tags,
      author: post.author,
    })),
    pagination: buildPagination(page, pageSize, total),
  };
}

export async function getMyComments(
  userId: string,
  { page, pageSize }: { page: number; pageSize: number },
): Promise<MyCommentsPage> {
  const where = { authorId: userId, approved: true, post: { published: true } };
  const [comments, total] = await Promise.all([
    db.comment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        content: true,
        createdAt: true,
        parentId: true,
        post: { select: { slug: true, title: true } },
      },
    }),
    db.comment.count({ where }),
  ]);

  return {
    comments,
    pagination: buildPagination(page, pageSize, total),
  };
}
