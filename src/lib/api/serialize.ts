import type { Role } from "@prisma/client";
import { normalizeImageUrl } from "./image-url";

export type ApiTag = {
  id: string;
  name: string;
  slug: string;
  color: string;
};

export type PublicTag = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  color: string;
  postCount: number;
};

export type ApiPostListItem = {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  coverImage: string | null;
  publishedAt: string | null;
  createdAt: string;
  readingTime: number | null;
  viewCount: number;
  tags: ApiTag[];
  author: { name: string | null; image: string | null };
};

export type ApiPostDetail = {
  id: string;
  title: string;
  slug: string;
  content: string;
  excerpt: string | null;
  coverImage: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  readingTime: number | null;
  viewCount: number;
  likeCount: number;
  bookmarkCount: number;
  liked: boolean;
  bookmarked: boolean;
  tags: ApiTag[];
  author: { id: string; name: string | null; image: string | null; bio: string | null };
};

export type ApiSite = {
  siteTitle: string;
  siteDescription: string;
  defaultCoverImage: string | null;
};

export type ApiTagWithCount = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  color: string;
  postCount: number;
};

export type PostListItemSource = {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  coverImage: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  readingTime: number | null;
  viewCount: number;
  tags: { tag: ApiTag }[];
  author: { name: string | null; image: string | null };
};

export type PostDetailSource = {
  id: string;
  title: string;
  slug: string;
  content: string;
  excerpt: string | null;
  coverImage: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  readingTime: number | null;
  tags: { tag: ApiTag }[];
  author: { id: string; name: string | null; image: string | null; bio: string | null };
};

function mapTags(tags: { tag: ApiTag }[]): ApiTag[] {
  return tags.map(({ tag }) => ({
    id: tag.id,
    name: tag.name,
    slug: tag.slug,
    color: tag.color,
  }));
}

export function serializePostSummary(
  post: PostListItemSource,
  options: { baseUrl: string },
): ApiPostListItem {
  return {
    id: post.id,
    title: post.title,
    slug: post.slug,
    excerpt: post.excerpt,
    coverImage: normalizeImageUrl(post.coverImage, options.baseUrl),
    publishedAt: post.publishedAt ? post.publishedAt.toISOString() : null,
    createdAt: post.createdAt.toISOString(),
    readingTime: post.readingTime,
    viewCount: post.viewCount,
    tags: mapTags(post.tags),
    author: {
      name: post.author.name,
      image: normalizeImageUrl(post.author.image, options.baseUrl),
    },
  };
}

export function serializePostDetail(
  post: PostDetailSource,
  options: {
    baseUrl: string;
    viewCount: number;
    likeCount: number;
    bookmarkCount: number;
    liked: boolean;
    bookmarked: boolean;
  },
): ApiPostDetail {
  return {
    id: post.id,
    title: post.title,
    slug: post.slug,
    content: post.content,
    excerpt: post.excerpt,
    coverImage: normalizeImageUrl(post.coverImage, options.baseUrl),
    publishedAt: post.publishedAt ? post.publishedAt.toISOString() : null,
    createdAt: post.createdAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
    readingTime: post.readingTime,
    viewCount: options.viewCount,
    likeCount: options.likeCount,
    bookmarkCount: options.bookmarkCount,
    liked: options.liked,
    bookmarked: options.bookmarked,
    tags: mapTags(post.tags),
    author: {
      id: post.author.id,
      name: post.author.name,
      image: normalizeImageUrl(post.author.image, options.baseUrl),
      bio: post.author.bio,
    },
  };
}

export function serializeSite(
  settings: {
    siteTitle: string;
    siteDescription: string;
    defaultCoverImage: string | null;
  },
  options: { baseUrl: string },
): ApiSite {
  return {
    siteTitle: settings.siteTitle,
    siteDescription: settings.siteDescription,
    defaultCoverImage: normalizeImageUrl(settings.defaultCoverImage, options.baseUrl),
  };
}

export function serializeTag(tag: PublicTag): ApiTagWithCount {
  return {
    id: tag.id,
    name: tag.name,
    slug: tag.slug,
    description: tag.description,
    color: tag.color,
    postCount: tag.postCount,
  };
}

export type ApiUser = {
  id: string;
  name: string | null;
  image: string | null;
  phone: string | null;
  role: Role;
};

export function serializeUser(
  user: {
    id: string;
    name: string | null;
    image: string | null;
    phone: string | null;
    role: Role;
  },
  options: { baseUrl: string },
): ApiUser {
  return {
    id: user.id,
    name: user.name,
    image: normalizeImageUrl(user.image, options.baseUrl),
    phone: user.phone,
    role: user.role,
  };
}

export type ApiComment = {
  id: string;
  content: string;
  createdAt: string;
  author: { name: string | null; image: string | null };
  canDelete: boolean;
  replies: ApiComment[];
};

export type CommentSource = {
  id: string;
  content: string;
  createdAt: Date;
  authorId: string;
  author: { name: string | null; image: string | null };
};

export type CommentThreadSource = CommentSource & {
  replies: CommentSource[];
};

export function serializeComment(
  comment: CommentSource,
  options: { baseUrl: string; canDelete: boolean },
): ApiComment {
  return {
    id: comment.id,
    content: comment.content,
    createdAt: comment.createdAt.toISOString(),
    author: {
      name: comment.author.name,
      image: normalizeImageUrl(comment.author.image, options.baseUrl),
    },
    canDelete: options.canDelete,
    replies: [],
  };
}

export function serializeCommentThread(
  comment: CommentThreadSource,
  options: { baseUrl: string; userId: string | null },
): ApiComment {
  const serialized = serializeComment(comment, {
    baseUrl: options.baseUrl,
    canDelete: options.userId !== null && comment.authorId === options.userId,
  });
  return {
    ...serialized,
    replies: comment.replies.map((reply) =>
      serializeComment(reply, {
        baseUrl: options.baseUrl,
        canDelete: options.userId !== null && reply.authorId === options.userId,
      }),
    ),
  };
}

export type ApiMyComment = {
  id: string;
  content: string;
  createdAt: string;
  parentId: string | null;
  post: { slug: string; title: string };
};

export function serializeMyComment(comment: {
  id: string;
  content: string;
  createdAt: Date;
  parentId: string | null;
  post: { slug: string; title: string };
}): ApiMyComment {
  return {
    id: comment.id,
    content: comment.content,
    createdAt: comment.createdAt.toISOString(),
    parentId: comment.parentId,
    post: { slug: comment.post.slug, title: comment.post.title },
  };
}

export type AuthorProfile = {
  id: string;
  name: string | null;
  image: string | null;
  bio: string | null;
  postCount: number;
};

export function serializeAuthorProfile(
  profile: AuthorProfile,
  options: { baseUrl: string },
): AuthorProfile {
  return {
    id: profile.id,
    name: profile.name,
    image: normalizeImageUrl(profile.image, options.baseUrl),
    bio: profile.bio,
    postCount: profile.postCount,
  };
}
