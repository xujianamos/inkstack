import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { listUploadedMedia } from "@/lib/media";
import { MediaManager } from "@/components/admin/MediaManager";

export const metadata = {
  title: "媒体库 - 管理后台",
};

export default function AdminMediaPage() {
  return (
    <Suspense fallback={<p className="text-gray-500">加载中...</p>}>
      <AdminMediaContent />
    </Suspense>
  );
}

async function AdminMediaContent() {
  await connection();
  await requireAdmin("/admin/media");

  const files = await listUploadedMedia();

  return (
    <MediaManager
      files={files.map((file) => ({
        filename: file.filename,
        url: file.url,
        size: file.size,
        updatedAt: file.updatedAt,
      }))}
    />
  );
}
