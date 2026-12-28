import { parsePostSlug, parseRelatedLimit } from "@/lib/api/params";
import { getCachedPublishedPostBySlug } from "@/lib/api/queries";
import { getRelatedPosts } from "@/lib/api/discovery";
import { serializePostSummary } from "@/lib/api/serialize";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const parsedSlug = parsePostSlug(slug);
  if (!parsedSlug.ok) {
    return Response.json({ error: parsedSlug.error }, { status: 400 });
  }

  const parsedLimit = parseRelatedLimit(new URL(request.url).searchParams);
  if (!parsedLimit.ok) {
    return Response.json({ error: parsedLimit.error }, { status: 400 });
  }

  try {
    const post = await getCachedPublishedPostBySlug(parsedSlug.data);
    if (!post) {
      return Response.json({ error: "文章不存在" }, { status: 404 });
    }

    const tagIds = post.tags.map(({ tag }) => tag.id);
    if (tagIds.length === 0) {
      return Response.json({ data: [] });
    }

    const related = await getRelatedPosts(post.id, tagIds, parsedLimit.data);
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    return Response.json({
      data: related.map((item) => serializePostSummary(item, { baseUrl })),
    });
  } catch (error) {
    console.error("Failed to load related posts:", error);
    return Response.json({ error: "加载失败，请稍后重试" }, { status: 500 });
  }
}
