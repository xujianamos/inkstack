import { getApiUser, unauthorizedResponse } from "@/lib/api/client-auth";
import { getMyComments } from "@/lib/api/my-content";
import { parsePaginationQuery } from "@/lib/api/params";
import { serializeMyComment } from "@/lib/api/serialize";

export async function GET(request: Request) {
  const user = await getApiUser(request);
  if (!user) return unauthorizedResponse();

  const parsed = parsePaginationQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const { comments, pagination } = await getMyComments(user.id, parsed.data);
    return Response.json({
      data: comments.map((comment) => serializeMyComment(comment)),
      pagination,
    });
  } catch (error) {
    console.error("Failed to load my comments:", error);
    return Response.json({ error: "加载失败，请稍后重试" }, { status: 500 });
  }
}
