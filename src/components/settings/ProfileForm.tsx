"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { updateProfile, type ProfileFormState } from "@/app/actions/profile";

export type ProfileFormValues = {
  name: string;
  image: string;
  bio: string;
  website: string;
  github: string;
};

const initialState: ProfileFormState = {};

export function ProfileForm({
  email,
  initialValues,
}: {
  email: string | null;
  initialValues: ProfileFormValues;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(
    updateProfile,
    initialState,
  );

  useEffect(() => {
    // 保存成功后刷新服务端组件，让顶部导航显示最新的昵称/头像
    if (state.success) router.refresh();
  }, [state.success, router]);

  return (
    <form action={formAction} className="space-y-5">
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

      <div>
        <label htmlFor="profile-email" className="mb-1.5 block text-sm font-medium">
          邮箱
        </label>
        <input
          id="profile-email"
          type="email"
          value={email ?? ""}
          placeholder="未绑定邮箱"
          disabled
          className="w-full cursor-not-allowed rounded-lg border border-gray-200 bg-gray-50 px-4 py-2.5 text-gray-500"
        />
        <p className="mt-1 text-xs text-gray-400">邮箱作为登录账号，暂不支持修改</p>
      </div>

      <div>
        <label htmlFor="profile-name" className="mb-1.5 block text-sm font-medium">
          昵称
        </label>
        <input
          id="profile-name"
          name="name"
          type="text"
          defaultValue={initialValues.name}
          maxLength={50}
          className="w-full rounded-lg border border-gray-300 px-4 py-2.5 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        />
      </div>

      <div>
        <label htmlFor="profile-image" className="mb-1.5 block text-sm font-medium">
          头像地址
        </label>
        <input
          id="profile-image"
          name="image"
          type="text"
          defaultValue={initialValues.image}
          maxLength={500}
          placeholder="/images/avatar-1.svg 或 https://avatars.githubusercontent.com/u/123"
          className="w-full rounded-lg border border-gray-300 px-4 py-2.5 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        />
        <p className="mt-1 text-xs text-gray-400">
          支持站内路径，或以 https://avatars.githubusercontent.com/ 开头的地址
        </p>
      </div>

      <div>
        <label htmlFor="profile-bio" className="mb-1.5 block text-sm font-medium">
          个人简介
        </label>
        <textarea
          id="profile-bio"
          name="bio"
          defaultValue={initialValues.bio}
          rows={4}
          maxLength={500}
          placeholder="介绍一下你自己"
          className="w-full rounded-lg border border-gray-300 px-4 py-2.5 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="profile-website" className="mb-1.5 block text-sm font-medium">
            个人网站
          </label>
          <input
            id="profile-website"
            name="website"
            type="url"
            defaultValue={initialValues.website}
            maxLength={200}
            placeholder="https://example.com"
            className="w-full rounded-lg border border-gray-300 px-4 py-2.5 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          />
        </div>

        <div>
          <label htmlFor="profile-github" className="mb-1.5 block text-sm font-medium">
            GitHub 用户名
          </label>
          <input
            id="profile-github"
            name="github"
            type="text"
            defaultValue={initialValues.github}
            maxLength={39}
            placeholder="octocat"
            className="w-full rounded-lg border border-gray-300 px-4 py-2.5 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          />
        </div>
      </div>

      <div className="border-t pt-6">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-gray-900 px-6 py-2.5 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50"
        >
          {pending ? "保存中..." : "保存修改"}
        </button>
      </div>
    </form>
  );
}
