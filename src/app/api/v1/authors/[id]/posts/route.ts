import { getAuthorPosts, getAuthorProfile } from "@/lib/api/discovery";
import { parseAuthorId, parsePaginationQuery } from "@/lib/api/params";
import { serializePostSummary } from "@/lib/api/serialize";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const parsedId = parseAuthorId(id);
  if (!parsedId.ok) {
    return Response.json({ error: parsedId.error }, { status: 400 });
  }

  const parsed = parsePaginationQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const profile = await getAuthorProfile(parsedId.data);
    if (!profile) {
      return Response.json({ error: "作者不存在" }, { status: 404 });
    }

    const { posts, pagination } = await getAuthorPosts(parsedId.data, parsed.data);
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    return Response.json({
      data: posts.map((post) => serializePostSummary(post, { baseUrl })),
      pagination,
    });
  } catch (error) {
    console.error("Failed to load author posts:", error);
    return Response.json({ error: "加载失败，请稍后重试" }, { status: 500 });
  }
}
