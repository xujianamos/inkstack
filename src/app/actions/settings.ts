"use server";

import { updateTag } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { checkAdmin } from "@/lib/admin";
import { recordAuditLog } from "@/lib/audit";
import type { NavLink } from "@/lib/settings";

export type SettingsFormState = {
  success?: boolean;
  error?: string;
  message?: string;
};

const settingsSchema = z.object({
  siteTitle: z
    .string()
    .trim()
    .min(1, "站点标题不能为空")
    .max(60, "站点标题不能超过 60 个字符"),
  siteDescription: z
    .string()
    .trim()
    .min(1, "站点描述不能为空")
    .max(200, "站点描述不能超过 200 个字符"),
  defaultCoverImage: z
    .string()
    .trim()
    .max(500, "默认封面地址不能超过 500 个字符")
    .refine(
      (value) =>
        value === "" || value.startsWith("/") || /^https?:\/\//i.test(value),
      "默认封面需为站内路径(以 / 开头)或 http(s) URL",
    ),
  navLinksText: z.string().max(2000, "导航配置过长"),
});

function parseNavLinksText(
  text: string,
): { ok: true; links: NavLink[] } | { ok: false; error: string } {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { ok: false, error: "至少配置一个导航链接" };
  }
  if (lines.length > 10) {
    return { ok: false, error: "导航链接最多配置 10 个" };
  }

  const links: NavLink[] = [];

  for (const [index, line] of lines.entries()) {
    const separator = line.search(/[|｜]/);
    if (separator === -1) {
      return {
        ok: false,
        error: `第 ${index + 1} 行格式错误,应为「名称|路径」`,
      };
    }

    const label = line.slice(0, separator).trim();
    const href = line.slice(separator + 1).trim();

    if (!label) {
      return { ok: false, error: `第 ${index + 1} 行缺少名称` };
    }
    if (label.length > 20) {
      return { ok: false, error: `第 ${index + 1} 行名称不能超过 20 个字符` };
    }
    if (
      !href.startsWith("/") ||
      href.startsWith("//") ||
      href.startsWith("/\\")
    ) {
      return {
        ok: false,
        error: `第 ${index + 1} 行路径必须是以 / 开头的站内路径`,
      };
    }

    links.push({ label, href });
  }

  return { ok: true, links };
}

/**
 * 更新站点设置（仅管理员）
 */
export async function updateSiteSettings(
  _prevState: SettingsFormState,
  formData: FormData,
): Promise<SettingsFormState> {
  const admin = await checkAdmin();
  if (!admin.ok) return { success: false, error: admin.error };

  const parsed = settingsSchema.safeParse({
    siteTitle: String(formData.get("siteTitle") ?? ""),
    siteDescription: String(formData.get("siteDescription") ?? ""),
    defaultCoverImage: String(formData.get("defaultCoverImage") ?? ""),
    navLinksText: String(formData.get("navLinksText") ?? ""),
  });

  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "数据验证失败",
    };
  }

  const navLinksResult = parseNavLinksText(parsed.data.navLinksText);
  if (!navLinksResult.ok) {
    return { success: false, error: navLinksResult.error };
  }

  const data = {
    siteTitle: parsed.data.siteTitle,
    siteDescription: parsed.data.siteDescription,
    defaultCoverImage: parsed.data.defaultCoverImage || null,
    navLinks: JSON.stringify(navLinksResult.links),
  };

  try {
    await db.siteSetting.upsert({
      where: { id: "default" },
      update: data,
      create: { id: "default", ...data },
    });

    updateTag("site-settings");
    await recordAuditLog({
      actorId: admin.userId,
      actorName: admin.actorName,
      action: "settings.update",
      target: "default",
      detail: `更新站点设置：${data.siteTitle}`,
    });

    return { success: true, message: "站点设置已保存" };
  } catch (error) {
    console.error("Failed to update site settings:", error);
    return { success: false, error: "保存失败,请稍后重试" };
  }
}
