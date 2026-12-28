import { db } from "@/lib/db";
import type { PostListItemSource } from "./serialize";

export type PostInteractionState = {
  likeCount: number;
  bookmarkCount: number;
  liked: boolean;
  bookmarked: boolean;
};

export type LikeToggleResult = {
  liked: boolean;
  likeCount: number;
};

export type BookmarkToggleResult = {
  bookmarked: boolean;
  bookmarkCount: number;
};

export type BookmarkedPostsPage = {
  posts: PostListItemSource[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};

function isPrismaErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === code
  );
}

export async function getPostInteractionState(
  postId: string,
  userId: string | null,
): Promise<PostInteractionState> {
  const [likeCount, bookmarkCount, like, bookmark] = await Promise.all([
    db.like.count({ where: { postId } }),
    db.bookmark.count({ where: { postId } }),
    userId
      ? db.like.findUnique({ where: { userId_postId: { userId, postId } } })
      : Promise.resolve(null),
    userId
      ? db.bookmark.findUnique({ where: { userId_postId: { userId, postId } } })
      : Promise.resolve(null),
  ]);

  return {
    likeCount,
    bookmarkCount,
    liked: userId !== null && like !== null,
    bookmarked: userId !== null && bookmark !== null,
  };
}

export async function togglePostLike(
  userId: string,
  postId: string,
): Promise<LikeToggleResult> {
  const key = { userId_postId: { userId, postId } };
  const existing = await db.like.findUnique({ where: key });

  let liked: boolean;
  if (existing) {
    try {
      await db.like.delete({ where: key });
    } catch (error) {
      if (!isPrismaErrorCode(error, "P2025")) throw error;
    }
    liked = false;
  } else {
    try {
      await db.like.create({ data: { userId, postId } });
    } catch (error) {
      if (!isPrismaErrorCode(error, "P2002")) throw error;
    }
    liked = true;
  }

  const likeCount = await db.like.count({ where: { postId } });
  return { liked, likeCount };
}

export async function togglePostBookmark(
  userId: string,
  postId: string,
): Promise<BookmarkToggleResult> {
  const key = { userId_postId: { userId, postId } };
  const existing = await db.bookmark.findUnique({ where: key });

  let bookmarked: boolean;
  if (existing) {
    try {
      await db.bookmark.delete({ where: key });
    } catch (error) {
      if (!isPrismaErrorCode(error, "P2025")) throw error;
    }
    bookmarked = false;
  } else {
    try {
      await db.bookmark.create({ data: { userId, postId } });
    } catch (error) {
      if (!isPrismaErrorCode(error, "P2002")) throw error;
    }
    bookmarked = true;
  }

  const bookmarkCount = await db.bookmark.count({ where: { postId } });
  return { bookmarked, bookmarkCount };
}

export async function getBookmarkedPosts(
  userId: string,
  { page, pageSize }: { page: number; pageSize: number },
): Promise<BookmarkedPostsPage> {
  const where = { userId, post: { published: true } };

  const [bookmarks, total] = await Promise.all([
    db.bookmark.findMany({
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
    db.bookmark.count({ where }),
  ]);

  return {
    posts: bookmarks.map(({ post }) => ({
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
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}

export async function findPublishedPostIdBySlug(slug: string): Promise<string | null> {
  const post = await db.post.findFirst({
    where: { slug, published: true },
    select: { id: true },
  });
  return post?.id ?? null;
}
