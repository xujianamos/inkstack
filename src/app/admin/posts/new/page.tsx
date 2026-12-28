import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getTags } from "@/lib/posts";
import { PostForm } from "@/components/admin/PostForm";
import { randomGradientColors } from "@/lib/cover";

export const metadata = {
  title: "新建文章 - 管理后台",
};

export default function NewPostPage() {
  return (
    <Suspense fallback={<p className="text-gray-500">加载中...</p>}>
      <NewPostContent />
    </Suspense>
  );
}

async function NewPostContent() {
  await connection();
  await requireAdmin("/admin/posts/new");

  const tags = await getTags();

  return (
    <div>
      <h1 className="mb-6 text-2xl font-bold">新建文章</h1>
      <PostForm
        post={null}
        tags={tags}
        defaultGradient={randomGradientColors()}
      />
    </div>
  );
}
