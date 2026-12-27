import { getCachedPublicTags } from "@/lib/api/queries";
import { serializeTag } from "@/lib/api/serialize";

export async function GET() {
  const tags = await getCachedPublicTags();
  return Response.json({ data: tags.map(serializeTag) });
}
