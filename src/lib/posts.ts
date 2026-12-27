import { db } from "@/lib/db";
import { cache } from "react";

interface GetPostsOptions {
  page?: number;
  pageSize?: number;
  tagSlug?: string;
  search?: string;
  published?: boolean;
}

/**
 * 获取文章列表(带 React Cache)
 *
 * cache() 的作用:
 * - 在同一请求中多次调用时,只执行一次数据库查询
 * - 配合 Next.js 数据缓存,实现多层缓存
 */
export const getPosts = cache(
  async ({
    page = 1,
    pageSize = 10,
    tagSlug,
    search,
    published = true,
  }: GetPostsOptions = {}) => {
    const skip = (page - 1) * pageSize;

    // 构建动态查询条件
    const where = {
      published,
      ...(tagSlug && {
        tags: {
          some: {
            tag: { slug: tagSlug },
          },
        },
      }),
      ...(search && {
        OR: [
          { title: { contains: search, mode: "insensitive" as const } },
          { content: { contains: search, mode: "insensitive" as const } },
        ],
      }),
    };

    // 并行查询:文章列表 + 总数
    const [posts, total] = await Promise.all([
      db.post.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { publishedAt: "desc" },
        include: {
          author: {
            select: { id: true, name: true, image: true },
          },
          tags: {
            include: {
              tag: {
                select: { id: true, name: true, slug: true, color: true },
              },
            },
          },
          _count: {
            select: { comments: true, likes: true },
          },
        },
      }),
      db.post.count({ where }),
    ]);

    return {
      posts,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  },
);
/**
 * 根据 slug 获取文章详情
 *
 * @param slug - 文章 URL 标识
 * @returns 文章详情或 null
 */
export const getPostBySlug = cache(async (slug: string) => {
  const post = await db.post.findUnique({
    where: { slug },
    include: {
      author: {
        select: { id: true, name: true, image: true, bio: true },
      },
      tags: {
        include: {
          tag: { select: { id: true, name: true, slug: true, color: true } },
        },
      },
      // 获取顶级评论(不包括回复)
      comments: {
        where: { approved: true, parentId: null },
        include: {
          author: { select: { id: true, name: true, image: true } },
          // 嵌套获取回复评论（同样只展示审核通过的）
          replies: {
            where: { approved: true },
            include: {
              author: { select: { id: true, name: true, image: true } },
            },
          },
        },
        orderBy: { createdAt: "asc" },
      },
      _count: {
        select: { likes: true, bookmarks: true },
      },
    },
  });

  return post;
});

/**
 * 增加文章浏览量
 *
 * 注意: 这是写操作,必须在请求时调用(例如在页面组件中 await connection() 之后),
 * 不要放在 generateMetadata 或预渲染路径中,否则会触发 Next.js 对 new Date() 的预渲染校验。
 */
export async function incrementViewCount(postId: string) {
  await db.post.update({
    where: { id: postId },
    data: { viewCount: { increment: 1 } },
  });
}

/**
 * 管理后台：获取全部文章（包含草稿），按更新时间倒序
 */
export async function getAdminPosts() {
  return db.post.findMany({
    orderBy: { updatedAt: "desc" },
    include: {
      tags: {
        include: {
          tag: { select: { id: true, name: true, color: true } },
        },
      },
      _count: {
        select: { comments: true, likes: true },
      },
    },
  });
}

/**
 * 管理后台：按 ID 获取文章（含所属标签 ID），用于编辑表单回填
 */
export async function getPostById(id: string) {
  return db.post.findUnique({
    where: { id },
    include: {
      tags: { select: { tagId: true } },
    },
  });
}

/**
 * 获取全部标签（供文章表单选择）
 */
export async function getTags() {
  return db.tag.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, color: true },
  });
}
