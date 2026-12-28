import { getApiUser, unauthorizedResponse } from "@/lib/api/client-auth";
import { getBookmarkedPosts } from "@/lib/api/interactions";
import { parsePaginationQuery } from "@/lib/api/params";
import { serializePostSummary } from "@/lib/api/serialize";

export async function GET(request: Request) {
  const user = await getApiUser(request);
  if (!user) return unauthorizedResponse();

  const parsed = parsePaginationQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const { posts, pagination } = await getBookmarkedPosts(user.id, parsed.data);
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    return Response.json({
      data: posts.map((post) => serializePostSummary(post, { baseUrl })),
      pagination,
    });
  } catch (error) {
    console.error("Failed to load bookmarks:", error);
    return Response.json({ error: "加载失败，请稍后重试" }, { status: 500 });
  }
}
