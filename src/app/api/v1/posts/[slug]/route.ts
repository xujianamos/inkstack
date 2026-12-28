import { connection } from "next/server";
import { getApiUser } from "@/lib/api/client-auth";
import { getPostInteractionState } from "@/lib/api/interactions";
import { parsePostSlug } from "@/lib/api/params";
import { getCachedPublishedPostBySlug } from "@/lib/api/queries";
import { serializePostDetail } from "@/lib/api/serialize";
import { getPostViewCount, incrementViewCount } from "@/lib/posts";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;

  const parsed = parsePostSlug(slug);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  await connection();

  const post = await getCachedPublishedPostBySlug(parsed.data);
  if (!post) {
    return Response.json({ error: "文章不存在" }, { status: 404 });
  }

  const user = await getApiUser(request);
  const [viewCountRow, interaction] = await Promise.all([
    getPostViewCount(post.id),
    getPostInteractionState(post.id, user?.id ?? null),
  ]);
  const viewCount = viewCountRow ?? 0;

  incrementViewCount(post.id).catch((error) => {
    console.error("Failed to increment view count:", error);
  });

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
  return Response.json({
    data: serializePostDetail(post, { baseUrl, viewCount, ...interaction }),
  });
}
