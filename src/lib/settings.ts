// lib/settings.ts
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/lib/db";

export type NavLink = { label: string; href: string };

export type SiteSettings = {
  siteTitle: string;
  siteDescription: string;
  defaultCoverImage: string | null;
  navLinks: NavLink[];
};

export const DEFAULT_NAV_LINKS: NavLink[] = [{ label: "首页", href: "/" }];

export const DEFAULT_SETTINGS: SiteSettings = {
  siteTitle: "墨栈 InkStack",
  siteDescription: "分享 Next.js、React、TypeScript 等现代 Web 开发技术",
  defaultCoverImage: null,
  navLinks: DEFAULT_NAV_LINKS,
};

/**
 * 解析数据库中保存的导航配置（JSON 字符串），格式非法时回退默认值
 */
export function parseNavLinks(raw: string | null | undefined): NavLink[] {
  if (!raw) return DEFAULT_NAV_LINKS;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_NAV_LINKS;

    const links = parsed
      .filter(
        (item): item is NavLink =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as NavLink).label === "string" &&
          typeof (item as NavLink).href === "string" &&
          (item as NavLink).href.startsWith("/") &&
          !(item as NavLink).href.startsWith("//"),
      )
      .map((item) => ({
        label: item.label.slice(0, 20),
        href: item.href,
      }));

    return links.length > 0 ? links : DEFAULT_NAV_LINKS;
  } catch {
    return DEFAULT_NAV_LINKS;
  }
}

/**
 * 获取站点设置（带缓存，后台修改后通过 updateTag("site-settings") 失效）
 */
export async function getSiteSettings(): Promise<SiteSettings> {
  "use cache";
  cacheTag("site-settings");
  cacheLife({ revalidate: 3600, stale: 3600, expire: 86400 });

  const row = await db.siteSetting.findUnique({ where: { id: "default" } });
  if (!row) return DEFAULT_SETTINGS;

  return {
    siteTitle: row.siteTitle || DEFAULT_SETTINGS.siteTitle,
    siteDescription: row.siteDescription || DEFAULT_SETTINGS.siteDescription,
    defaultCoverImage: row.defaultCoverImage ?? null,
    navLinks: parseNavLinks(row.navLinks),
  };
}

/**
 * 读取默认封面图（供 Server Action 在新建/编辑文章时兜底，不走缓存）
 */
export async function getDefaultCoverImage(): Promise<string | null> {
  const row = await db.siteSetting.findUnique({
    where: { id: "default" },
    select: { defaultCoverImage: true },
  });
  return row?.defaultCoverImage ?? null;
}
