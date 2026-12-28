import { db } from "@/lib/db";
import type { AuthorProfile, PostListItemSource } from "./serialize";

const postInclude = {
  author: { select: { name: true, image: true } },
  tags: {
    include: {
      tag: { select: { id: true, name: true, slug: true, color: true } },
    },
  },
} as const;

function toPostListItemSource(post: {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  coverImage: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  readingTime: number | null;
  viewCount: number;
  tags: { tag: { id: string; name: string; slug: string; color: string } }[];
  author: { name: string | null; image: string | null };
}): PostListItemSource {
  return {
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
  };
}

export async function getRelatedPosts(
  postId: string,
  tagIds: string[],
  limit: number,
): Promise<PostListItemSource[]> {
  const posts = await db.post.findMany({
    where: {
      published: true,
      id: { not: postId },
      tags: { some: { tagId: { in: tagIds } } },
    },
    orderBy: { publishedAt: "desc" },
    take: limit,
    include: postInclude,
  });
  return posts.map(toPostListItemSource);
}

export async function getAuthorProfile(authorId: string): Promise<AuthorProfile | null> {
  const user = await db.user.findUnique({
    where: { id: authorId },
    select: { id: true, name: true, image: true, bio: true },
  });
  if (!user) return null;
  const postCount = await db.post.count({ where: { authorId, published: true } });
  return {
    id: user.id,
    name: user.name,
    image: user.image,
    bio: user.bio,
    postCount,
  };
}

export async function getAuthorPosts(
  authorId: string,
  { page, pageSize }: { page: number; pageSize: number },
): Promise<{
  posts: PostListItemSource[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}> {
  const where = { authorId, published: true };
  const [posts, total] = await Promise.all([
    db.post.findMany({
      where,
      orderBy: { publishedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: postInclude,
    }),
    db.post.count({ where }),
  ]);

  return {
    posts: posts.map(toPostListItemSource),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}
