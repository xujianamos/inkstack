import { handleProxyImage } from "@/lib/api/proxy";

export async function GET(request: Request) {
  const url = new URL(request.url).searchParams.get("url");
  return handleProxyImage(url);
}
