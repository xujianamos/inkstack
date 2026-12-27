import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { TagManager } from "@/components/admin/TagManager";

export const metadata = {
  title: "标签管理 - 管理后台",
};

export default function AdminTagsPage() {
  return (
    <Suspense fallback={<p className="text-gray-500">加载中...</p>}>
      <AdminTagsContent />
    </Suspense>
  );
}

async function AdminTagsContent() {
  await connection();
  await requireAdmin("/admin/tags");

  const tagList = await db.tag.findMany({
    orderBy: { name: "asc" },
    include: {
      _count: { select: { posts: true } },
    },
  });

  return (
    <TagManager
      tags={tagList.map((tag) => ({
        id: tag.id,
        name: tag.name,
        slug: tag.slug,
        description: tag.description,
        color: tag.color,
        postCount: tag._count.posts,
      }))}
    />
  );
}
