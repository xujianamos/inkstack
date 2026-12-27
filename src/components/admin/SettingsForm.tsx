"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  updateSiteSettings,
  type SettingsFormState,
} from "@/app/actions/settings";

export type SettingsFormValues = {
  siteTitle: string;
  siteDescription: string;
  defaultCoverImage: string;
  navLinksText: string;
};

const initialState: SettingsFormState = {};

export function SettingsForm({ initialValues }: { initialValues: SettingsFormValues }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(
    updateSiteSettings,
    initialState,
  );

  useEffect(() => {
    if (state.success) router.refresh();
  }, [state.success, router]);

  return (
    <form action={formAction} className="space-y-6">
      {state.error && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {state.error}
        </p>
      )}
      {state.success && state.message && (
        <p
          role="status"
          className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700"
        >
          {state.message}
        </p>
      )}

      <div className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900/40">
        <h2 className="mb-4 font-semibold">基础信息</h2>
        <div className="space-y-5">
          <div>
            <label htmlFor="site-title" className="mb-1.5 block text-sm font-medium">
              站点标题
            </label>
            <input
              id="site-title"
              name="siteTitle"
              type="text"
              required
              maxLength={60}
              defaultValue={initialValues.siteTitle}
              className="w-full rounded-lg border border-gray-300 px-4 py-2.5 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            <p className="mt-1 text-xs text-gray-400">
              显示在浏览器标题、首页标题和顶部导航中
            </p>
          </div>

          <div>
            <label htmlFor="site-description" className="mb-1.5 block text-sm font-medium">
              站点描述
            </label>
            <textarea
              id="site-description"
              name="siteDescription"
              rows={3}
              required
              maxLength={200}
              defaultValue={initialValues.siteDescription}
              className="w-full rounded-lg border border-gray-300 px-4 py-2.5 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            <p className="mt-1 text-xs text-gray-400">
              用于页面描述与搜索引擎摘要
            </p>
          </div>

          <div>
            <label htmlFor="default-cover" className="mb-1.5 block text-sm font-medium">
              默认封面图
            </label>
            <input
              id="default-cover"
              name="defaultCoverImage"
              type="text"
              maxLength={500}
              defaultValue={initialValues.defaultCoverImage}
              placeholder="/images/cover-1.svg 或 https://...（填写图片地址，如 /images/cover-1.svg 或 https://...）"
              className="w-full rounded-lg border border-gray-300 px-4 py-2.5 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            <p className="mt-1 text-xs text-gray-400">
              新建或编辑文章未填写封面时自动使用该图片;留空则不自动填充
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900/40">
        <h2 className="mb-1 font-semibold">导航配置</h2>
        <p className="mb-4 text-xs text-gray-400">
          每行一个链接,格式为「名称|路径」,路径需以 / 开头,例如:首页|/
        </p>
        <textarea
          id="nav-links"
          name="navLinksText"
          rows={5}
          required
          maxLength={2000}
          defaultValue={initialValues.navLinksText}
          placeholder={"首页|/\n归档|/archive"}
          className="w-full rounded-lg border border-gray-300 px-4 py-3 font-mono text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        />
      </div>

      <div className="border-t pt-4">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-gray-900 px-6 py-2.5 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50 dark:bg-white dark:text-gray-900"
        >
          {pending ? "保存中..." : "保存设置"}
        </button>
      </div>
    </form>
  );
}
