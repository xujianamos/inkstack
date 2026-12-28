import { getAuthorProfile } from "@/lib/api/discovery";
import { parseAuthorId } from "@/lib/api/params";
import { serializeAuthorProfile } from "@/lib/api/serialize";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const parsed = parseAuthorId(id);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const profile = await getAuthorProfile(parsed.data);
    if (!profile) {
      return Response.json({ error: "作者不存在" }, { status: 404 });
    }
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    return Response.json({ data: serializeAuthorProfile(profile, { baseUrl }) });
  } catch (error) {
    console.error("Failed to load author profile:", error);
    return Response.json({ error: "加载失败，请稍后重试" }, { status: 500 });
  }
}
