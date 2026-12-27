// auth.ts
import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import Credentials from "next-auth/providers/credentials";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { compare } from "bcryptjs";
import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { recordAuditLog } from "@/lib/audit";

/**
 * 管理员邮箱白名单（逗号分隔），例如：ADMIN_EMAILS=me@example.com
 * 用户登录成功后，邮箱命中白名单会被自动提升为 ADMIN。
 * 只做提权、不自动降级：从白名单移除后需要手动修改数据库中的角色。
 */
const adminEmails = new Set(
  (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
);

export const { handlers, signIn, signOut, auth } = NextAuth({
  adapter: PrismaAdapter(db),

  // 使用 JWT 会话：Auth.js 的 Credentials（邮箱密码）登录只支持 JWT 策略。
  // 数据库会话表保留但不再写入，旧的数据库会话会失效，用户需要重新登录。
  session: { strategy: "jwt" },

  // 允许从请求 Host 推断回调地址（自托管部署时需要）
  trustHost: true,

  providers: [
    GitHub({
      clientId: process.env.GITHUB_ID!,
      clientSecret: process.env.GITHUB_SECRET!,
    }),

    Credentials({
      name: "邮箱密码",
      credentials: {
        email: { label: "邮箱", type: "email" },
        password: { label: "密码", type: "password" },
      },
      async authorize(credentials) {
        const email =
          typeof credentials?.email === "string"
            ? credentials.email.trim().toLowerCase()
            : "";
        const password =
          typeof credentials?.password === "string"
            ? credentials.password
            : "";

        if (!email || !password) return null;

        const user = await db.user.findUnique({ where: { email } });
        if (!user?.passwordHash) return null;

        const isValid = await compare(password, user.passwordHash);
        if (!isValid) return null;

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image,
          role: user.role,
        };
      },
    }),
  ],

  callbacks: {
    // JWT 回调：写入用户 id / 角色，并在每次读取会话时从数据库刷新角色与资料
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
      }

      const userId = typeof token.id === "string" ? token.id : token.sub;
      if (!userId) return token;

      const dbUser = await db.user.findUnique({
        where: { id: userId },
        select: { role: true, name: true, image: true },
      });

      // 用户已被删除时使会话失效
      if (!dbUser) return null;

      token.id = userId;
      token.role = dbUser.role;
      token.name = dbUser.name;
      token.picture = dbUser.image;

      return token;
    },

    // Session 回调：把 id 与角色挂到 session 上
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id ?? token.sub ?? "";
        session.user.role = (token.role as Role | undefined) ?? "USER";
      }
      return session;
    },

    // 拒绝没有邮箱的 OAuth 账号（PrismaAdapter 创建用户需要 email）
    async signIn({ user }) {
      return Boolean(user.email);
    },
  },

  events: {
    // 登录成功后执行：按 ADMIN_EMAILS 白名单自动提权，并记录操作日志
    async signIn({ user, account }) {
      if (user.email && adminEmails.has(user.email.toLowerCase()) && user.role !== "ADMIN") {
        try {
          await db.user.update({
            where: { id: user.id },
            data: { role: "ADMIN" },
          });
        } catch (error) {
          console.error("Failed to promote admin user:", error);
        }
      }

      await recordAuditLog({
        actorId: user.id ?? null,
        actorName: user.name ?? user.email ?? null,
        action: "auth.login",
        target: user.email ?? user.id ?? null,
        detail: `通过 ${account?.provider ?? "unknown"} 登录`,
      });
    },

    // 退出登录时记录操作日志
    async signOut(message) {
      if (!("token" in message) || !message.token) return;
      const token = message.token;
      const actorId =
        typeof token.id === "string"
          ? token.id
          : typeof token.sub === "string"
            ? token.sub
            : null;
      const actorName =
        typeof token.name === "string"
          ? token.name
          : typeof token.email === "string"
            ? token.email
            : null;

      await recordAuditLog({
        actorId,
        actorName,
        action: "auth.logout",
        target: typeof token.email === "string" ? token.email : actorId,
        detail: "退出登录",
      });
    },
  },

  pages: {
    signIn: "/auth/signin", // 自定义登录页面
    error: "/auth/error", // 自定义登录错误页
  },
});
