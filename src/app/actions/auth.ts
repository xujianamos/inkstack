"use server";

import { createHash, randomBytes } from "node:crypto";
import { AuthError } from "next-auth";
import { hash } from "bcryptjs";
import { z } from "zod";
import { signIn, signOut } from "@/auth";
import { db } from "@/lib/db";
import { sanitizeCallbackUrl } from "@/lib/auth";
import { sendPasswordResetEmail } from "@/lib/email";

export type AuthFormState = {
  error?: string;
  message?: string;
};

// ==================== 校验 Schema ====================

const credentialsSchema = z.object({
  email: z.string().trim().email("请输入有效的邮箱地址"),
  password: z.string().min(1, "请输入密码"),
});

const registerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .max(50, "昵称不能超过 50 个字符")
      .optional(),
    email: z.string().trim().email("请输入有效的邮箱地址"),
    password: z
      .string()
      .min(8, "密码至少 8 位")
      .max(72, "密码不能超过 72 位"),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "两次输入的密码不一致",
    path: ["confirmPassword"],
  });

const forgotPasswordSchema = z.object({
  email: z.string().trim().email("请输入有效的邮箱地址"),
});

const resetPasswordSchema = z
  .object({
    email: z.string().trim().email("重置链接无效"),
    token: z.string().min(1, "重置链接无效"),
    password: z
      .string()
      .min(8, "密码至少 8 位")
      .max(72, "密码不能超过 72 位"),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "两次输入的密码不一致",
    path: ["confirmPassword"],
  });

// ==================== 工具函数 ====================

const PASSWORD_RESET_PREFIX = "password-reset:";
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 小时

function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "数据验证失败";
}

// ==================== Server Actions ====================

/**
 * 退出登录并回到首页
 */
export async function signOutAction() {
  await signOut({ redirectTo: "/" });
}

/**
 * 邮箱 + 密码登录（成功后由 Auth.js 重定向回 callbackUrl）
 */
export async function signInWithCredentials(
  _prevState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const parsed = credentialsSchema.safeParse({
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
  });

  if (!parsed.success) {
    return { error: firstIssue(parsed.error) };
  }

  const email = parsed.data.email.toLowerCase();
  const callbackUrl = sanitizeCallbackUrl(
    String(formData.get("callbackUrl") ?? "/"),
  );

  try {
    await signIn("credentials", {
      email,
      password: parsed.data.password,
      redirectTo: callbackUrl,
    });
    return {};
  } catch (error) {
    // signIn 成功时会抛出 NEXT_REDIRECT，只有 AuthError 才是登录失败
    if (error instanceof AuthError) {
      return {
        error:
          error.type === "CredentialsSignin"
            ? "邮箱或密码不正确"
            : "登录失败,请稍后重试",
      };
    }
    throw error;
  }
}

/**
 * 邮箱 + 密码注册（成功后自动登录并回跳）
 */
export async function registerAction(
  _prevState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const nameValue = String(formData.get("name") ?? "").trim();
  const parsed = registerSchema.safeParse({
    name: nameValue || undefined,
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
    confirmPassword: String(formData.get("confirmPassword") ?? ""),
  });

  if (!parsed.success) {
    return { error: firstIssue(parsed.error) };
  }

  const email = parsed.data.email.toLowerCase();

  const existing = await db.user.findUnique({
    where: { email },
    select: { id: true },
  });

  if (existing) {
    return { error: "该邮箱已注册,请直接登录或找回密码" };
  }

  try {
    const passwordHash = await hash(parsed.data.password, 10);
    await db.user.create({
      data: {
        name: parsed.data.name || null,
        email,
        passwordHash,
      },
    });
  } catch (error) {
    console.error("Failed to register user:", error);
    return { error: "注册失败,请稍后重试" };
  }

  const callbackUrl = sanitizeCallbackUrl(
    String(formData.get("callbackUrl") ?? "/"),
  );

  try {
    await signIn("credentials", {
      email,
      password: parsed.data.password,
      redirectTo: callbackUrl,
    });
    return {};
  } catch (error) {
    if (error instanceof AuthError) {
      return { message: "注册成功,请前往登录页登录" };
    }
    throw error;
  }
}

/**
 * 申请重置密码：生成一次性 token 并发送邮件
 * 无论邮箱是否存在都返回同样的提示，避免泄露注册信息
 */
export async function requestPasswordResetAction(
  _prevState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const parsed = forgotPasswordSchema.safeParse({
    email: String(formData.get("email") ?? ""),
  });

  if (!parsed.success) {
    return { error: firstIssue(parsed.error) };
  }

  const email = parsed.data.email.toLowerCase();
  const genericMessage =
    "如果该邮箱已注册,我们已发送重置密码链接,请查收邮箱(有效期 1 小时)。";

  const user = await db.user.findUnique({
    where: { email },
    select: { id: true },
  });

  if (!user) {
    return { message: genericMessage };
  }

  try {
    const token = randomBytes(32).toString("hex");
    const identifier = `${PASSWORD_RESET_PREFIX}${email}`;

    // 同一邮箱只保留最新的一条重置 token
    await db.verificationToken.deleteMany({ where: { identifier } });
    await db.verificationToken.create({
      data: {
        identifier,
        token: hashResetToken(token),
        expires: new Date(Date.now() + RESET_TOKEN_TTL_MS),
      },
    });

    const baseUrl = (
      process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"
    ).replace(/\/$/, "");
    const resetUrl = `${baseUrl}/auth/reset-password?email=${encodeURIComponent(email)}&token=${token}`;

    await sendPasswordResetEmail(email, resetUrl);
  } catch (error) {
    console.error("Failed to send password reset email:", error);
  }

  return { message: genericMessage };
}

/**
 * 使用邮件中的 token 重置密码
 */
export async function resetPasswordAction(
  _prevState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const parsed = resetPasswordSchema.safeParse({
    email: String(formData.get("email") ?? ""),
    token: String(formData.get("token") ?? ""),
    password: String(formData.get("password") ?? ""),
    confirmPassword: String(formData.get("confirmPassword") ?? ""),
  });

  if (!parsed.success) {
    return { error: firstIssue(parsed.error) };
  }

  const email = parsed.data.email.toLowerCase();
  const identifier = `${PASSWORD_RESET_PREFIX}${email}`;
  const tokenHash = hashResetToken(parsed.data.token);

  const record = await db.verificationToken.findUnique({
    where: { identifier_token: { identifier, token: tokenHash } },
  });

  if (!record || record.expires.getTime() < Date.now()) {
    if (record) {
      await db.verificationToken.deleteMany({ where: { identifier } });
    }
    return { error: "重置链接无效或已过期,请重新申请" };
  }

  const user = await db.user.findUnique({
    where: { email },
    select: { id: true },
  });

  if (!user) {
    return { error: "重置链接无效或已过期,请重新申请" };
  }

  try {
    const passwordHash = await hash(parsed.data.password, 10);
    await db.user.update({
      where: { id: user.id },
      data: { passwordHash },
    });
    await db.verificationToken.deleteMany({ where: { identifier } });
  } catch (error) {
    console.error("Failed to reset password:", error);
    return { error: "重置密码失败,请稍后重试" };
  }

  return { message: "密码重置成功,请使用新密码登录" };
}
