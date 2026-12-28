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
  author: { name: string | null; image: string | null; bio: string | null };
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
  author: { name: string | null; image: string | null; bio: string | null };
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
