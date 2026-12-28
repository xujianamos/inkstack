import { parsePostListQuery } from "@/lib/api/params";
import { getCachedPosts } from "@/lib/api/queries";
import { serializePostSummary } from "@/lib/api/serialize";

export async function GET(request: Request) {
  const parsed = parsePostListQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  const { page, pageSize, tag, search, sort, featured } = parsed.data;
  const { posts, pagination } = await getCachedPosts({
    page,
    pageSize,
    tagSlug: tag,
    search,
    published: true,
    ...(sort ? { sort } : {}),
    ...(featured !== undefined ? { featured } : {}),
  });

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
  return Response.json({
    data: posts.map((post) => serializePostSummary(post, { baseUrl })),
    pagination,
  });
}
