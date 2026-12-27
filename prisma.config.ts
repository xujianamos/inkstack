import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma 7 不再自动加载 .env 文件,这里手动加载 Next.js 使用的 .env.local
if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "node prisma/seed.ts",
  },
  datasource: {
    // 迁移等 CLI 操作优先使用直连地址（DIRECT_URL），运行时应用仍使用连接池地址 DATABASE_URL
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL,
  },
});
