"use server";

import { auth } from "@/auth";
import { db } from "@/lib/db";
import { z } from "zod";

export type ProfileFormState = {
  success?: boolean;
  error?: string;
  message?: string;
};

const profileSchema = z.object({
  name: z
    .string()
    .trim()
    .max(50, "昵称不能超过 50 个字符"),
  image: z
    .string()
    .trim()
    .max(500, "头像地址不能超过 500 个字符")
    .refine(
      (value) =>
        value === "" ||
        value.startsWith("/") ||
        /^https:\/\/avatars\.githubusercontent\.com\//.test(value),
      "头像仅支持站内路径或以 https://avatars.githubusercontent.com/ 开头的地址",
    ),
  bio: z
    .string()
    .trim()
    .max(500, "个人简介不能超过 500 个字符"),
  website: z
    .string()
    .trim()
    .max(200, "个人网站地址不能超过 200 个字符")
    .refine(
      (value) => value === "" || /^https?:\/\//i.test(value),
      "个人网站需以 http:// 或 https:// 开头",
    ),
  github: z
    .string()
    .trim()
    .max(39, "GitHub 用户名不能超过 39 个字符")
    .regex(/^[a-zA-Z0-9-]*$/, "GitHub 用户名只能包含字母、数字和连字符"),
});

/**
 * 更新当前登录用户的个人资料
 */
export async function updateProfile(
  _prevState: ProfileFormState,
  formData: FormData,
): Promise<ProfileFormState> {
  const session = await auth();

  if (!session?.user) {
    return { success: false, error: "请先登录" };
  }

  const parsed = profileSchema.safeParse({
    name: String(formData.get("name") ?? ""),
    image: String(formData.get("image") ?? ""),
    bio: String(formData.get("bio") ?? ""),
    website: String(formData.get("website") ?? ""),
    github: String(formData.get("github") ?? ""),
  });

  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "数据验证失败",
    };
  }

  const { name, image, bio, website, github } = parsed.data;

  try {
    await db.user.update({
      where: { id: session.user.id },
      data: {
        name: name || null,
        image: image || null,
        bio: bio || null,
        website: website || null,
        github: github || null,
      },
    });
  } catch (error) {
    console.error("Failed to update profile:", error);
    return { success: false, error: "保存失败,请稍后重试" };
  }

  return { success: true, message: "个人资料已更新" };
}
