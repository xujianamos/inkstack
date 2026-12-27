import { serializeSite } from "@/lib/api/serialize";
import { getSiteSettings } from "@/lib/settings";

export async function GET() {
  const settings = await getSiteSettings();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
  return Response.json({ data: serializeSite(settings, { baseUrl }) });
}
