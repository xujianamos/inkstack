// app/page.tsx
import { getPosts } from "@/lib/posts";
import Link from "next/link";
import Image from "next/image";
import { formatDate } from "@/lib/utils";
import { cacheLife, cacheTag } from "next/cache";
import type { Metadata } from "next";
import { getSiteSettings } from "@/lib/settings";
import { gradientCss } from "@/lib/cover";

// ==================== 元数据 ====================

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings();
  return {
    title: settings.siteTitle,
    description: settings.siteDescription,
  };
}

// ==================== 缓存策略 ====================

/**
 * 每小时重新验证一次
 *
 * 为什么不是静态生成?
 * - 文章可能频繁更新
 * - 需要显示最新评论数、点赞数
 * - revalidate 平衡了性能和时效性
 */

// ==================== 页面组件 ====================

export default async function HomePage() {
  "use cache";
  // 标记缓存标签,Server Action 中可通过 updateTag("posts") / updateTag("site-settings") 立即失效
  cacheTag("posts");
  cacheTag("site-settings");
  // 等价原来 revalidate:3600
  cacheLife({
    revalidate: 3600,
    stale: 3600,
    expire: 86400,
  });
  const settings = await getSiteSettings();
  // 获取第一页的 10 篇文章
  const { posts, pagination } = await getPosts({
    page: 1,
    pageSize: 10,
  });

  return (
    <div className="container mx-auto px-4 py-8">
      {/* Hero 区域 */}
      <section className="mb-12 text-center">
        <h1 className="text-5xl font-bold mb-4 bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
          {settings.siteTitle}
        </h1>
        <p className="text-xl text-gray-600">{settings.siteDescription}</p>
      </section>

      {/* 文章列表 */}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {posts.map((post, index) => (
          <PostCard key={post.id} post={post} priority={index === 0} />
        ))}
      </div>

      {/* 分页 */}
      {pagination.totalPages > 1 && (
        <Pagination
          currentPage={pagination.page}
          totalPages={pagination.totalPages}
        />
      )}

      {/* 空状态 */}
      {posts.length === 0 && <EmptyState />}
    </div>
  );
}

/**
 * 文章卡片组件
 */
type PostListItem = Awaited<ReturnType<typeof getPosts>>["posts"][number];

function PostCard({
  post,
  priority = false,
}: {
  post: PostListItem;
  priority?: boolean;
}) {
  const gradient = gradientCss(post.coverImage);

  return (
    <article className="group border rounded-lg overflow-hidden hover:shadow-lg transition-all duration-300">
      {/* 封面图 */}
      {post.coverImage && (
        <Link href={`/blog/${post.slug}`}>
          {gradient ? (
            <div
              aria-label={post.title}
              role="img"
              className="w-full h-48 group-hover:scale-105 transition-transform"
              style={{ background: gradient }}
            />
          ) : (
            <Image
              src={post.coverImage}
              alt={post.title}
              width={400}
              height={200}
              loading={priority ? "eager" : "lazy"}
              className="w-full h-48 object-cover group-hover:scale-105 transition-transform"
            />
          )}
        </Link>
      )}

      <div className="p-4">
        {/* 标题 */}
        <h2 className="text-xl font-semibold mb-2 line-clamp-2">
          <Link
            href={`/blog/${post.slug}`}
            className="hover:text-blue-600 transition-colors"
          >
            {post.title}
          </Link>
        </h2>

        {/* 摘要 */}
        <p className="text-gray-600 text-sm mb-4 line-clamp-2">
          {post.excerpt}
        </p>

        {/* 元信息 */}
        <div className="flex items-center justify-between text-sm text-gray-500">
          <div className="flex items-center gap-2">
            {post.author.image && (
              <Image
                src={post.author.image}
                alt={post.author.name || ""}
                width={24}
                height={24}
                className="rounded-full"
              />
            )}
            <span>{post.author.name}</span>
          </div>

          <div className="flex gap-3">
            <span title="浏览量">👁 {post.viewCount}</span>
            <span title="评论数">💬 {post._count.comments}</span>
            <span title="点赞数">❤️ {post._count.likes}</span>
          </div>
        </div>

        {/* 日期和阅读时间 */}
        <div className="mt-3 flex items-center gap-3 text-xs text-gray-400">
          <time dateTime={post.publishedAt?.toISOString()}>
            {formatDate(post.publishedAt || post.createdAt)}
          </time>
          {post.readingTime && (
            <>
              <span>•</span>
              <span>{post.readingTime} 分钟阅读</span>
            </>
          )}
        </div>

        {/* 标签 */}
        {post.tags.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-3">
            {post.tags.slice(0, 3).map(({ tag }) => (
              <Link
                key={tag.id}
                href={`/tags/${tag.slug}`}
                className="px-2 py-1 text-xs rounded-full hover:opacity-80 transition-opacity"
                style={{
                  backgroundColor: `${tag.color}20`,
                  color: tag.color,
                }}
              >
                {tag.name}
              </Link>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

/**
 * 分页组件
 */
function Pagination({
  currentPage,
  totalPages,
}: {
  currentPage: number;
  totalPages: number;
}) {
  return (
    <nav className="flex justify-center gap-2 mt-8">
      {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
        <Link
          key={page}
          href={`/?page=${page}`}
          className={`px-4 py-2 rounded ${
            page === currentPage
              ? "bg-blue-600 text-white"
              : "bg-gray-100 hover:bg-gray-200"
          }`}
        >
          {page}
        </Link>
      ))}
    </nav>
  );
}

/**
 * 空状态组件
 */
function EmptyState() {
  return (
    <div className="text-center py-12">
      <div className="text-6xl mb-4">📝</div>
      <h3 className="text-xl font-semibold mb-2">暂无文章</h3>
      <p className="text-gray-600">博主正在努力创作中,敬请期待...</p>
    </div>
  );
}
