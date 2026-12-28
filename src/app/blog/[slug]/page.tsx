// app/blog/[slug]/page.tsx
import { getPostBySlug, getPosts, incrementViewCount } from "@/lib/posts";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MDXRenderer } from "@/components/MDXRenderer";
import { CommentSection } from "@/components/CommentSection";
import { LikeButton } from "@/components/LikeButton";
import { BookmarkButton } from "@/components/BookmarkButton";
import { auth } from "@/auth";
import Image from "next/image";
import { connection } from "next/server";
import { Suspense } from "react";
import { gradientCss, isGradientCover } from "@/lib/cover";

interface BlogPostPageProps {
  params: Promise<{ slug: string }>;
}

// Cache Components 要求 generateStaticParams 至少返回一个参数。
// 数据库为空时使用占位 slug 通过构建期校验，运行时该路径由页面返回 404。
const PLACEHOLDER_SLUG = "__placeholder__";

// ==================== 元数据生成 ====================

export async function generateMetadata({ params }: BlogPostPageProps) {
  const { slug } = await params;
  if (slug === PLACEHOLDER_SLUG) {
    return {};
  }
  const post = await getPostBySlug(slug);

  if (!post) {
    return {};
  }

  const coverImage =
    post.coverImage && !isGradientCover(post.coverImage) ? post.coverImage : null;

  return {
    title: post.title,
    description: post.excerpt || post.content.substring(0, 160),
    openGraph: {
      title: post.title,
      description: post.excerpt,
      images: coverImage ? [{ url: coverImage }] : [],
      type: "article",
      publishedTime: post.publishedAt?.toISOString(),
      authors: [post.author.name].filter(Boolean),
    },
    twitter: {
      card: "summary_large_image",
      title: post.title,
      description: post.excerpt,
      images: coverImage ? [coverImage] : [],
    },
  };
}

// ==================== 静态参数生成(可选优化) ====================

/**
 * 预生成热门文章的静态页面
 *
 * 适用场景:
 * - 访问量高的文章
 * - 不经常更新的内容
 *
 * 注意:如果文章很多,不要全部预生成,会导致构建缓慢
 */
export async function generateStaticParams() {
  // 只预生成最近 10 篇文章
  const { posts } = await getPosts({
    page: 1,
    pageSize: 10,
    published: true,
  });

  // Cache Components 下返回空数组会导致构建失败，空库时返回占位参数
  if (posts.length === 0) {
    return [{ slug: PLACEHOLDER_SLUG }];
  }

  return posts.map((post) => ({
    slug: post.slug,
  }));
}

// ==================== 页面组件 ====================

export default function BlogPostPage({ params }: BlogPostPageProps) {
  return (
    <Suspense fallback={<div className="container mx-auto px-4 py-8">加载中...</div>}>
      <BlogPostContent params={params} />
    </Suspense>
  );
}

async function BlogPostContent({ params }: BlogPostPageProps) {
  // 文章详情依赖登录态(点赞/收藏状态),在请求时渲染
  await connection();

  const { slug } = await params;

  if (slug === PLACEHOLDER_SLUG) {
    notFound();
  }

  // 并行获取文章和当前用户
  const [post, session] = await Promise.all([getPostBySlug(slug), auth()]);

  if (!post) {
    notFound();
  }

  // 请求时异步增加浏览量(不阻塞响应)
  incrementViewCount(post.id).catch((error) => {
    console.error("Failed to increment view count:", error);
  });

  return (
    <article className="container mx-auto px-4 py-8 max-w-4xl">
      {/* 文章头部 */}
      <PostHeader post={post} />

      {/* 互动按钮 */}
      <InteractionBar
        postId={post.id}
        initialLiked={false}
        initialBookmarked={false}
        user={session?.user || null}
      />

      {/* 文章内容 */}
      <MDXRenderer content={post.content} />

      {/* 标签 */}
      <PostTags tags={post.tags} />

      {/* 作者信息 */}
      <AuthorCard author={post.author} />

      {/* 评论区 */}
      <CommentSection
        postId={post.id}
        comments={post.comments}
        currentUser={session?.user || null}
      />
    </article>
  );
}

/**
 * 文章头部组件
 */
function PostHeader({ post }: { post: any }) {
  return (
    <header className="mb-8 pb-8 border-b">
      {/* 标题 */}
      <h1 className="text-4xl md:text-5xl font-bold mb-6">{post.title}</h1>

      {/* 作者和日期 */}
      <div className="flex flex-wrap items-center gap-4 text-gray-600">
        {post.author.image && (
          <Image
            src={post.author.image}
            alt={post.author.name || ""}
            width={40}
            height={40}
            className="rounded-full"
          />
        )}
        <span className="font-medium">{post.author.name}</span>
        <span>•</span>
        <time dateTime={post.publishedAt?.toISOString()}>
          {new Date(post.publishedAt || post.createdAt).toLocaleDateString(
            "zh-CN",
            {
              year: "numeric",
              month: "long",
              day: "numeric",
            },
          )}
        </time>
        <span>•</span>
        <span>{post.readingTime} 分钟阅读</span>
        <span>•</span>
        <span>👁 {post.viewCount} 次阅读</span>
      </div>

      {/* 封面图 */}
      {post.coverImage && (
        <div className="mt-6 rounded-lg overflow-hidden">
          {gradientCss(post.coverImage) ? (
            <div
              aria-label={post.title}
              role="img"
              className="w-full h-64 md:h-80"
              style={{ background: gradientCss(post.coverImage) ?? undefined }}
            />
          ) : (
            <Image
              src={post.coverImage}
              alt={post.title}
              width={1200}
              height={600}
              priority // 首屏图片,优先加载
              className="w-full h-auto"
            />
          )}
        </div>
      )}
    </header>
  );
}

/**
 * 互动按钮栏
 */
function InteractionBar({
  postId,
  initialLiked,
  initialBookmarked,
  user,
}: {
  postId: string;
  initialLiked: boolean;
  initialBookmarked: boolean;
  user: any;
}) {
  return (
    <div className="flex gap-4 mb-8 pb-8 border-b">
      <LikeButton
        postId={postId}
        initialLiked={initialLiked}
        isAuthenticated={!!user}
      />
      <BookmarkButton
        postId={postId}
        initialBookmarked={initialBookmarked}
        isAuthenticated={!!user}
      />
    </div>
  );
}

/**
 * 标签组件
 */
function PostTags({ tags }: { tags: any[] }) {
  if (tags.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2 my-8">
      {tags.map(({ tag }) => (
        <Link
          key={tag.id}
          href={`/tags/${tag.slug}`}
          className="px-3 py-1 text-sm rounded-full transition-opacity hover:opacity-80"
          style={{
            backgroundColor: `${tag.color}20`,
            color: tag.color,
          }}
        >
          #{tag.name}
        </Link>
      ))}
    </div>
  );
}

/**
 * 作者卡片
 */
function AuthorCard({ author }: { author: any }) {
  return (
    <div className="my-12 p-6 bg-gray-50 rounded-lg">
      <div className="flex items-center gap-4">
        {author.image && (
          <Image
            src={author.image}
            alt={author.name || ""}
            width={60}
            height={60}
            className="rounded-full"
          />
        )}
        <div>
          <h3 className="font-semibold text-lg">{author.name}</h3>
          {author.bio && (
            <p className="text-gray-600 text-sm mt-1">{author.bio}</p>
          )}
        </div>
      </div>
    </div>
  );
}
