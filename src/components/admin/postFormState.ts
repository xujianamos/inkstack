import { buildGradientCover, parseGradientCover, GRADIENT_PALETTE } from "@/lib/cover";
import type { GradientColors } from "@/lib/cover";

/** 表单初始化 / 重置所需的文章字段（不含 id）。 */
export type PostFormSourcePost = {
  title: string;
  content: string;
  excerpt: string;
  coverImage: string;
  published: boolean;
  featured: boolean;
  tagIds: string[];
};

export type PostFormValues = {
  title: string;
  content: string;
  excerpt: string;
  gradientColors: GradientColors;
  coverImage: string;
  tagIds: string[];
  published: boolean;
  featured: boolean;
};

/**
 * 根据已有文章计算表单初始值；post 为空时返回全新文章的空白表单。
 * 新增文章保存成功后也用它重置表单，避免下一篇文章保留上一篇文章的内容。
 */
export function initialPostFormValues(
  post: PostFormSourcePost | null | undefined,
  defaultGradient?: GradientColors,
): PostFormValues {
  const gradientColors =
    parseGradientCover(post?.coverImage ?? "") ??
    defaultGradient ??
    GRADIENT_PALETTE[0];

  return {
    title: post?.title ?? "",
    content: post?.content ?? "",
    excerpt: post?.excerpt ?? "",
    gradientColors,
    coverImage: post ? post.coverImage : buildGradientCover(gradientColors),
    tagIds: post?.tagIds ?? [],
    published: post?.published ?? false,
    featured: post?.featured ?? false,
  };
}
