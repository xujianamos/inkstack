import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
    // 启用 forbidden() / unauthorized()，用于权限不足时渲染 403 页面
    authInterrupts: true,
  },
  images: {
    remotePatterns: [
      // GitHub 登录用户的头像地址
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
      // Vercel Blob 文章封面图片地址
      { protocol: "https", hostname: "*.public.blob.vercel-storage.com" },
    ],
  },
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
