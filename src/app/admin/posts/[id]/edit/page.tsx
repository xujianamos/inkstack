import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getPostById, getTags } from "@/lib/posts";
import { PostForm } from "@/components/admin/PostForm";
import { randomGradientColors } from "@/lib/cover";

export const metadata = {
  title: "编辑文章 - 管理后台",
};

type EditPostPageProps = {
  params: Promise<{ id: string }>;
};

export default function EditPostPage({ params }: EditPostPageProps) {
  return (
    <Suspense fallback={<p className="text-gray-500">加载中...</p>}>
      <EditPostContent params={params} />
    </Suspense>
  );
}

async function EditPostContent({ params }: EditPostPageProps) {
  await connection();

  const { id } = await params;
  await requireAdmin(`/admin/posts/${id}/edit`);

  const [post, tags] = await Promise.all([getPostById(id), getTags()]);

  if (!post) {
    notFound();
  }

  return (
    <div>
      <h1 className="mb-6 text-2xl font-bold">编辑文章</h1>
      <PostForm
        tags={tags}
        defaultGradient={randomGradientColors()}
        post={{
          id: post.id,
          title: post.title,
          content: post.content,
          excerpt: post.excerpt ?? "",
          coverImage: post.coverImage ?? "",
          published: post.published,
          featured: post.featured,
          tagIds: post.tags.map((item) => item.tagId),
        }}
      />
    </div>
  );
}
