import { getApiUser, unauthorizedResponse } from "@/lib/api/client-auth";
import { findPublishedPostIdBySlug, togglePostBookmark } from "@/lib/api/interactions";
import { parsePostSlug } from "@/lib/api/params";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const user = await getApiUser(request);
  if (!user) return unauthorizedResponse();

  const { slug } = await params;
  const parsed = parsePostSlug(slug);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const postId = await findPublishedPostIdBySlug(parsed.data);
    if (!postId) {
      return Response.json({ error: "文章不存在" }, { status: 404 });
    }
    return Response.json({ data: await togglePostBookmark(user.id, postId) });
  } catch (error) {
    console.error("Failed to toggle bookmark:", error);
    return Response.json({ error: "操作失败，请稍后重试" }, { status: 500 });
  }
}
