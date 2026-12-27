import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { DEFAULT_SETTINGS, parseNavLinks } from "@/lib/settings";
import { SettingsForm } from "@/components/admin/SettingsForm";

export const metadata = {
  title: "站点设置 - 管理后台",
};

export default function AdminSettingsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">站点设置</h1>
        <p className="mt-1 text-sm text-gray-500">
          修改站点标题、描述、默认封面与主导航
        </p>
      </div>

      <Suspense fallback={<p className="text-gray-500">加载中...</p>}>
        <AdminSettingsContent />
      </Suspense>
    </div>
  );
}

async function AdminSettingsContent() {
  await connection();
  await requireAdmin("/admin/settings");

  const row = await db.siteSetting.findUnique({ where: { id: "default" } });
  const navLinks = parseNavLinks(row?.navLinks);

  return (
    <SettingsForm
      initialValues={{
        siteTitle: row?.siteTitle ?? DEFAULT_SETTINGS.siteTitle,
        siteDescription: row?.siteDescription ?? DEFAULT_SETTINGS.siteDescription,
        defaultCoverImage: row?.defaultCoverImage ?? "",
        navLinksText: navLinks
          .map((link) => `${link.label}|${link.href}`)
          .join("\n"),
      }}
    />
  );
}
