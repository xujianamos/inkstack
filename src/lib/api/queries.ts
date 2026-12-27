import { cacheLife, cacheTag } from "next/cache";
import { getPosts, getPublicTags, getPublishedPostBySlug } from "@/lib/posts";
import type { GetPostsOptions } from "@/lib/posts";
import type { PublicTag } from "@/lib/api/serialize";

export async function getCachedPosts(options: GetPostsOptions) {
  "use cache";
  cacheTag("posts");
  cacheLife({ revalidate: 3600, stale: 3600, expire: 86400 });
  return getPosts(options);
}

export async function getCachedPublicTags(): Promise<PublicTag[]> {
  "use cache";
  cacheTag("posts");
  cacheLife({ revalidate: 3600, stale: 3600, expire: 86400 });
  return getPublicTags();
}

export async function getCachedPublishedPostBySlug(slug: string) {
  "use cache";
  cacheTag("posts");
  cacheLife({ revalidate: 3600, stale: 3600, expire: 86400 });
  return getPublishedPostBySlug(slug);
}
