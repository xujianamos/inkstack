import { existsSync } from "node:fs";
import { PrismaClient, Role } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

// Prisma 7 不再自动加载 .env 文件,这里手动加载 Next.js 使用的 .env.local
if (existsSync(".env.local")) {
  process.loadEnvFile(".env.local");
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("缺少环境变量 DATABASE_URL,请检查 .env.local");
}

const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

const TAGS = [
  { name: "Next.js", slug: "nextjs", description: "Next.js 框架相关实践", color: "#000000" },
  { name: "React", slug: "react", description: "React 与前端组件化", color: "#0ea5e9" },
  { name: "TypeScript", slug: "typescript", description: "TypeScript 类型系统", color: "#3178c6" },
  { name: "数据库", slug: "database", description: "数据库与 ORM", color: "#059669" },
  { name: "性能优化", slug: "performance", description: "Web 性能优化", color: "#f59e0b" },
  { name: "CSS", slug: "css", description: "CSS 与样式工程", color: "#db2777" },
];

async function resetData() {
  // 按外键依赖顺序清空,保证脚本可重复执行
  await db.like.deleteMany();
  await db.bookmark.deleteMany();
  await db.comment.deleteMany();
  await db.postTag.deleteMany();
  await db.post.deleteMany();
  await db.tag.deleteMany();
  await db.session.deleteMany();
  await db.account.deleteMany();
  await db.user.deleteMany();
  await db.verificationToken.deleteMany();
  await db.auditLog.deleteMany();
  await db.siteSetting.deleteMany();
}

async function main() {
  await resetData();

  // ==================== 用户 ====================
  const [admin, ming, hong, lin] = await Promise.all([
    db.user.create({
      data: {
        name: "陈博",
        email: "admin@inkstack.dev",
        emailVerified: new Date("2026-01-01"),
        image: "/images/avatar-admin.svg",
        bio: "全栈工程师,热爱 Next.js、TypeScript 与开源。在这里记录技术思考与实践。",
        website: "https://inkstack.dev",
        github: "inkstack",
        role: Role.ADMIN,
      },
    }),
    db.user.create({
      data: {
        name: "小明",
        email: "ming@example.com",
        emailVerified: new Date("2026-03-10"),
        image: "/images/avatar-1.svg",
        bio: "前端学习者",
        role: Role.USER,
      },
    }),
    db.user.create({
      data: {
        name: "小红",
        email: "hong@example.com",
        emailVerified: new Date("2026-05-20"),
        image: "/images/avatar-2.svg",
        bio: "全栈开发爱好者",
        role: Role.USER,
      },
    }),
    db.user.create({
      data: {
        name: "阿林",
        email: "lin@example.com",
        emailVerified: new Date("2026-07-01"),
        image: "/images/avatar-3.svg",
        bio: "后端工程师",
        role: Role.USER,
      },
    }),
  ]);

  // ==================== 标签 ====================
  const tagList = await Promise.all(
    TAGS.map((tag) => db.tag.create({ data: tag })),
  );
  const tagBySlug = Object.fromEntries(tagList.map((t) => [t.slug, t.id]));

  // ==================== 文章 ====================
  const postsData = [
    {
      title: "Next.js 16 Cache Components 实战指南",
      slug: "nextjs-16-cache-components-guide",
      excerpt:
        "Cache Components 是 Next.js 16 最重要的变化之一。本文结合博客项目实践,介绍 use cache、cacheLife 与 cacheTag 的使用方式。",
      coverImage: "/images/cover-1.svg",
      featured: true,
      viewCount: 1280,
      readingTime: 8,
      published: true,
      publishedAt: new Date("2026-12-20T09:00:00+08:00"),
      tagSlugs: ["nextjs", "performance"],
      content: [
        "# Next.js 16 Cache Components 实战指南",
        "",
        "Next.js 16 引入了 **Cache Components**,用声明式的方式描述组件级缓存。它把过去分散的 `revalidate`、`dynamic` 等路由段配置统一到了 `use cache` 指令中。",
        "",
        "## 为什么需要 Cache Components",
        "",
        "- 缓存粒度从「页面级」细化到「组件/函数级」",
        "- 显式声明缓存,避免隐式静态化的困惑",
        "- 与 Partial Prerendering 天然契合,首屏更快",
        "",
        "## 核心 API 速览",
        "",
        "在函数或组件中加入 `\"use cache\"` 指令即可开启缓存,再配合 `cacheLife` 控制过期时间、`cacheTag` 标记缓存以便按需失效。",
        "",
        "<Callout type=\"info\">",
        "使用 updateTag 可以在 Server Action 中立即失效某个标签的缓存,非常适合写后立即读取的场景。",
        "</Callout>",
        "",
        "## 常见坑点",
        "",
        "1. 路由段配置 `revalidate` 与 Cache Components 不兼容,需要改用 `cacheLife`",
        "2. `use cache` 作用域内不能读取 `cookies()` 或 `headers()`",
        "3. 需要实时数据的部分应放在 `<Suspense>` 边界内",
        "",
        "> 缓存不是银弹,先想清楚数据的新鲜度要求,再决定缓存策略。",
        "",
        "## 小结",
        "",
        "在博客这类内容型应用中,Cache Components 能显著降低数据库压力,同时保持内容更新后的及时刷新。建议从文章列表页开始逐步迁移。",
      ].join("\n"),
    },
    {
      title: "React 19 服务端组件深入理解",
      slug: "react-19-server-components-deep-dive",
      excerpt:
        "从渲染模型出发,理解 React 服务端组件与客户端组件的边界,以及数据获取、序列化与组合模式。",
      coverImage: "/images/cover-2.svg",
      featured: true,
      viewCount: 986,
      readingTime: 10,
      published: true,
      publishedAt: new Date("2026-12-12T10:30:00+08:00"),
      tagSlugs: ["react", "nextjs"],
      content: [
        "# React 19 服务端组件深入理解",
        "",
        "服务端组件(Server Components)让组件可以直接在服务器上异步获取数据,并且**不会把组件代码打包到客户端**。",
        "",
        "## 服务端组件 vs 客户端组件",
        "",
        "- 服务端组件:默认选择,可直接访问数据库和文件系统",
        "- 客户端组件:需要 `\"use client\"`,可使用状态、事件和浏览器 API",
        "",
        "<Callout type=\"warning\">",
        "不要为了使用 useEffect 而滥用客户端组件。能在服务端完成的数据获取,应尽量留在服务端。",
        "</Callout>",
        "",
        "## 组合模式",
        "",
        "服务端组件可以把渲染好的内容通过 `children` 传给客户端组件,这是保持客户端边界最小化的关键技巧。",
        "",
        "## 异步组件与 Suspense",
        "",
        "React 19 中异步组件已成为一等公民,配合 `<Suspense>` 可以实现流式渲染,让用户更早看到页面骨架。",
        "",
        "## 小结",
        "",
        "合理划分服务端与客户端边界,是 Next.js 应用性能与可维护性的基础。",
      ].join("\n"),
    },
    {
      title: "TypeScript 高级类型技巧:从泛型到条件类型",
      slug: "typescript-advanced-types",
      excerpt:
        "整理日常开发中高频使用的 TypeScript 高级类型:泛型约束、条件类型、映射类型与模板字面量类型。",
      coverImage: "/images/cover-3.svg",
      featured: false,
      viewCount: 1520,
      readingTime: 9,
      published: true,
      publishedAt: new Date("2026-12-01T08:00:00+08:00"),
      tagSlugs: ["typescript"],
      content: [
        "# TypeScript 高级类型技巧",
        "",
        "类型系统是 TypeScript 最大的价值所在。掌握几个高级特性,可以显著提升代码的表达力和安全性。",
        "",
        "## 泛型与约束",
        "",
        "通过 `extends` 为泛型参数添加约束,既保留灵活性,又能获得更好的类型推断。",
        "",
        "## 条件类型与 infer",
        "",
        "条件类型配合 `infer` 可以从复杂类型中提取信息,常用于封装工具类型,例如提取异步返回值类型。",
        "",
        "## 映射类型",
        "",
        "映射类型可以基于已有类型批量生成新类型,常见的内置工具类型 `Pick`、`Omit`、`Partial` 都是基于它实现的。",
        "",
        "## 模板字面量类型",
        "",
        "模板字面量类型让我们可以在类型层面拼接字符串,非常适合描述事件名、路由或 CSS 变量名这类固定格式的字符串。",
        "",
        "<Callout type=\"success\">",
        "类型体操要适度:优先让类型服务于业务可读性,而不是追求炫技。",
        "</Callout>",
        "",
        "## 小结",
        "",
        "在需要的地方使用高级类型,在简单的地方保持简单,才是团队协作中的最佳实践。",
      ].join("\n"),
    },
    {
      title: "Prisma 7 + PostgreSQL 从入门到实践",
      slug: "prisma-7-postgresql-guide",
      excerpt:
        "介绍 Prisma 7 的新配置方式、schema 设计与关联查询,并结合博客系统讲解文章、标签、评论等模型的建模思路。",
      coverImage: "/images/cover-4.svg",
      featured: false,
      viewCount: 742,
      readingTime: 11,
      published: true,
      publishedAt: new Date("2026-11-22T14:00:00+08:00"),
      tagSlugs: ["database", "typescript"],
      content: [
        "# Prisma 7 + PostgreSQL 从入门到实践",
        "",
        "Prisma 7 带来了新的 `prisma.config.ts` 配置方式,数据库连接串不再写在 schema 文件中,而是通过配置文件和 driver adapter 传入。",
        "",
        "## 项目初始化",
        "",
        "安装依赖后,在 `prisma.config.ts` 中指定 schema 路径与数据源,再通过 `prisma db push` 或迁移命令同步表结构。",
        "",
        "## 模型设计要点",
        "",
        "- 多对多关系使用显式中间表,方便扩展额外字段",
        "- 评论通过 `parentId` 自关联实现嵌套回复",
        "- 为高频查询字段添加索引,例如文章的 `slug`、`published` 与 `createdAt`",
        "",
        "<Callout type=\"info\">",
        "本地开发可以直接使用 prisma db push 快速同步结构;生产环境建议使用迁移文件保证可追溯。",
        "</Callout>",
        "",
        "## 查询技巧",
        "",
        "利用 `include` 与 `select` 精确控制返回字段,配合 `_count` 可以一次查询拿到评论数和点赞数,减少 N+1 问题。",
        "",
        "## 小结",
        "",
        "好的模型设计是应用的地基,值得在动手写业务前多花时间推敲。",
      ].join("\n"),
    },
    {
      title: "用 Tailwind CSS 4 搭建可维护的设计系统",
      slug: "tailwind-css-4-design-system",
      excerpt:
        "Tailwind CSS 4 采用全新的引擎与配置方式。本文分享如何用设计令牌、组件抽象与一致的间距体系构建可维护的界面。",
      coverImage: "/images/cover-5.svg",
      featured: false,
      viewCount: 635,
      readingTime: 7,
      published: true,
      publishedAt: new Date("2026-11-10T16:20:00+08:00"),
      tagSlugs: ["css", "react"],
      content: [
        "# 用 Tailwind CSS 4 搭建可维护的设计系统",
        "",
        "Tailwind CSS 4 的性能大幅提升,配置也回归到 CSS 原生方式。对于中大型项目,提前规划好设计令牌非常重要。",
        "",
        "## 设计令牌",
        "",
        "把颜色、字号、圆角、阴影等统一收敛为 CSS 变量,再映射到 Tailwind 主题,避免散落各处的魔法数字。",
        "",
        "## 组件抽象原则",
        "",
        "- 频繁出现的组合模式,抽成组件而不是复制类名",
        "- 变体较多时,使用统一的变体命名约定",
        "- 保持样式与语义分离,不要用样式类表达业务状态",
        "",
        "## 响应式与暗色模式",
        "",
        "善用移动优先的断点与 `dark:` 变体,并在早期就验证暗色模式下的对比度。",
        "",
        "<Callout type=\"success\">",
        "设计系统不是一次性工作,随着业务演进持续整理,才能真正降低维护成本。",
        "</Callout>",
      ].join("\n"),
    },
    {
      title: "Web 性能优化清单:让首屏更快",
      slug: "web-performance-checklist",
      excerpt:
        "从网络、渲染、资源加载三个层面整理一份可执行的 Web 性能优化清单,帮助你在项目中快速定位与改进瓶颈。",
      coverImage: "/images/cover-6.svg",
      featured: false,
      viewCount: 2103,
      readingTime: 8,
      published: true,
      publishedAt: new Date("2026-10-28T11:00:00+08:00"),
      tagSlugs: ["performance", "nextjs"],
      content: [
        "# Web 性能优化清单:让首屏更快",
        "",
        "性能优化没有终点,但有一套系统的方法可以避免遗漏。以下清单按影响面排序,适合逐项排查。",
        "",
        "## 网络层",
        "",
        "- 启用压缩与合理的缓存头",
        "- 图片使用现代格式并按需裁剪尺寸",
        "- 首屏关键资源使用 preload,非关键资源延迟加载",
        "",
        "## 渲染层",
        "",
        "- 减少首屏 JavaScript 体积,优先使用服务端渲染",
        "- 为动态内容设计合理的加载占位,减少布局抖动",
        "- 列表渲染注意避免不必要的重渲染",
        "",
        "## 资源加载",
        "",
        "- 路由级代码分割",
        "- 字体子集化并设置 `font-display: swap`",
        "- 第三方脚本异步加载,并评估其必要性",
        "",
        "<Callout type=\"warning\">",
        "优化前一定要先测量。没有数据支撑的优化,很容易把精力花在无关紧要的地方。",
        "</Callout>",
        "",
        "## 小结",
        "",
        "把这份清单变成团队 Code Review 的一部分,性能意识才能真正落地。",
      ].join("\n"),
    },
    {
      title: "2027 前端趋势展望(草稿)",
      slug: "frontend-trends-2027-draft",
      excerpt: "一篇尚未发布的草稿,用于演示后台管理中的未发布状态。",
      coverImage: "/images/cover-7.svg",
      featured: false,
      viewCount: 0,
      readingTime: 5,
      published: false,
      publishedAt: null,
      tagSlugs: ["nextjs"],
      content: [
        "# 2027 前端趋势展望",
        "",
        "这是一篇未发布的草稿,不会出现在首页文章列表中。",
        "",
        "## 待补充内容",
        "",
        "- 编译时与运行时的进一步融合",
        "- 组件级缓存的普及",
        "- 端侧 AI 与前端的结合",
      ].join("\n"),
    },
  ];

  const createdPosts: Record<string, { id: string; authorId: string }> = {};

  for (const data of postsData) {
    const { tagSlugs, ...postFields } = data;
    const post = await db.post.create({
      data: {
        ...postFields,
        authorId: admin.id,
        tags: {
          create: tagSlugs.map((slug) => ({
            tag: { connect: { id: tagBySlug[slug] } },
          })),
        },
      },
    });
    createdPosts[post.slug] = { id: post.id, authorId: post.authorId };
  }

  // ==================== 评论(含嵌套回复) ====================
  const cachePost = createdPosts["nextjs-16-cache-components-guide"];
  const rscPost = createdPosts["react-19-server-components-deep-dive"];
  const prismaPost = createdPosts["prisma-7-postgresql-guide"];
  const perfPost = createdPosts["web-performance-checklist"];

  const c1 = await db.comment.create({
    data: {
      content: "写得很清楚!Cache Components 和之前的 revalidate 配置有什么区别,能再展开讲讲吗?",
      authorId: ming.id,
      postId: cachePost.id,
      createdAt: new Date("2026-12-20T10:15:00+08:00"),
    },
  });
  await db.comment.create({
    data: {
      content: "感谢支持!简单说,revalidate 是路由段级配置,而 Cache Components 是组件/函数级缓存,粒度更细也更显式。",
      authorId: admin.id,
      postId: cachePost.id,
      parentId: c1.id,
      createdAt: new Date("2026-12-20T10:40:00+08:00"),
    },
  });
  await db.comment.create({
    data: {
      content: "已经按照文章里的步骤迁移了,首屏确实快了不少。",
      authorId: hong.id,
      postId: cachePost.id,
      createdAt: new Date("2026-12-21T09:05:00+08:00"),
    },
  });

  await db.comment.create({
    data: {
      content: "对服务端组件和客户端组件的边界有了新的理解,期待更多实战文章。",
      authorId: lin.id,
      postId: rscPost.id,
      createdAt: new Date("2026-12-13T14:20:00+08:00"),
    },
  });

  await db.comment.create({
    data: {
      content: "Prisma 7 的配置方式变化挺大的,这篇帮我少踩了很多坑。",
      authorId: ming.id,
      postId: prismaPost.id,
      createdAt: new Date("2026-11-23T11:30:00+08:00"),
    },
  });

  await db.comment.create({
    data: {
      content: "先测量再优化,这一点太重要了。",
      authorId: hong.id,
      postId: perfPost.id,
      createdAt: new Date("2026-10-29T08:45:00+08:00"),
    },
  });

  // ==================== 点赞 ====================
  const likePairs: Array<[string, string]> = [
    [ming.id, createdPosts["nextjs-16-cache-components-guide"].id],
    [hong.id, createdPosts["nextjs-16-cache-components-guide"].id],
    [lin.id, createdPosts["nextjs-16-cache-components-guide"].id],
    [ming.id, createdPosts["react-19-server-components-deep-dive"].id],
    [hong.id, createdPosts["react-19-server-components-deep-dive"].id],
    [ming.id, createdPosts["typescript-advanced-types"].id],
    [lin.id, createdPosts["typescript-advanced-types"].id],
    [hong.id, createdPosts["prisma-7-postgresql-guide"].id],
    [lin.id, createdPosts["prisma-7-postgresql-guide"].id],
    [ming.id, createdPosts["tailwind-css-4-design-system"].id],
    [ming.id, createdPosts["web-performance-checklist"].id],
    [hong.id, createdPosts["web-performance-checklist"].id],
    [lin.id, createdPosts["web-performance-checklist"].id],
  ];
  await db.like.createMany({
    data: likePairs.map(([userId, postId]) => ({ userId, postId })),
  });

  // ==================== 收藏 ====================
  await db.bookmark.createMany({
    data: [
      { userId: ming.id, postId: createdPosts["nextjs-16-cache-components-guide"].id },
      { userId: hong.id, postId: createdPosts["typescript-advanced-types"].id },
      { userId: lin.id, postId: createdPosts["prisma-7-postgresql-guide"].id },
    ],
  });

  console.log("种子数据已初始化:");
  console.log(`- 用户: ${await db.user.count()}`);
  console.log(`- 标签: ${await db.tag.count()}`);
  console.log(`- 文章: ${await db.post.count()}(已发布 ${await db.post.count({ where: { published: true } })} 篇)`);
  console.log(`- 评论: ${await db.comment.count()}`);
  console.log(`- 点赞: ${await db.like.count()}`);
  console.log(`- 收藏: ${await db.bookmark.count()}`);
}

main()
  .catch((error) => {
    console.error("种子数据初始化失败:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
