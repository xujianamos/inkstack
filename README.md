# 墨栈 InkStack

一个使用 **Next.js 16** 构建的全栈个人技术博客，包含文章发布与管理后台、GitHub / 邮箱密码登录、评论互动、AI 摘要生成、标签管理、封面上传、站点设置和操作日志。

> 仓库地址：<https://github.com/xujianamos/inkstack>

## 功能一览

### 前台

- **文章浏览**：首页文章列表（带缓存）、文章详情页（MDX 渲染、代码高亮、目录锚点、Callout 提示块）
- **评论互动**：嵌套评论 / 回复、评论审核状态控制
- **点赞与收藏**：乐观更新 UI，未登录自动引导至登录页
- **AI 摘要**：使用 OpenAI 为文章自动生成摘要
- **账号系统**：
  - GitHub OAuth 登录
  - 邮箱 + 密码注册 / 登录
  - 忘记密码 / 重置密码（Resend 邮件，开发环境打印链接到控制台）
  - 个人资料设置（昵称、头像、简介、网站、GitHub 用户名）
- **站点设置生效**：站点标题、描述、默认封面、顶部导航均可由后台配置
- **访问与性能监控**：站内匿名埋点采集页面访问量与 Core Web Vitals，同时接入 Vercel Analytics 与 Speed Insights

### 管理后台（`/admin`，仅 ADMIN 可访问）

| 菜单 | 路由 | 功能 |
| --- | --- | --- |
| 数据概览 | `/admin` | 文章 / 用户 / 标签 / 评论统计，最近更新文章与注册用户 |
| 访问分析 | `/admin/analytics` | 页面浏览量 / 独立访客、每日趋势、热门页面、访问来源、Core Web Vitals（p75）监控 |
| 文章管理 | `/admin/posts` | 文章增删改查、草稿 / 发布、精选、标签（可选）、渐变封面（新建默认随机，可自选起止颜色）或图片封面上传到 Vercel Blob、正文导入本地 `.md` 文件、AI 生成摘要 |
| 评论管理 | `/admin/comments` | 按文章筛选、通过 / 隐藏评论、删除评论及回复 |
| 标签管理 | `/admin/tags` | 标签增删改查（名称、slug、描述、颜色） |
| 用户管理 | `/admin/users` | 查看用户、调整管理员角色、删除无内容账号 |
| 站点设置 | `/admin/settings` | 站点标题 / 描述 / 默认封面 / 导航链接 |
| 操作日志 | `/admin/logs` | 记录登录、内容变更、权限变更等操作，可按类别筛选 |
| 用户反馈 | `/admin/feedback` | 查看并删除小程序用户反馈 |
| 内容举报 | `/admin/reports` | 查看举报、标记已处理 / 恢复、删除举报记录 |

### 权限与安全

- **权限模型**：`USER` / `ADMIN` 两种角色
- **三层防护**：
  - `src/proxy.ts`（Next.js 16 Proxy）：对 `/admin`、`/dashboard`、`/settings` 做乐观 Cookie 检查与登录重定向
  - 页面级 `requireAuth()` / `requireAdmin()`（非管理员渲染 403）
  - Server Action 内独立校验管理员身份，不依赖前端隐藏
- **认证**：Auth.js v5（JWT 会话），每次读取会话时从数据库刷新角色 / 昵称 / 头像，管理员变更及时生效
- **安全响应头**：`X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy`、`Permissions-Policy`
- **输入校验**：zod 校验表单与 Server Action 参数
- **防开放重定向**：登录回跳地址仅允许站内路径
- **忘记密码**：重置 token 仅保存 SHA-256 哈希，有效期 1 小时，防邮箱枚举

## 技术栈

- **框架**：Next.js 16（App Router、Cache Components、Server Actions、Partial Prefetching）
- **UI**：React 19、Tailwind CSS 4
- **认证**：Auth.js v5（next-auth beta）、`@auth/prisma-adapter`、bcryptjs
- **数据库**：PostgreSQL + Prisma 7（`@prisma/adapter-pg`）
- **内容**：next-mdx-remote、rehype-slug、rehype-autolink-headings、Shiki
- **其他**：OpenAI SDK、Resend（HTTP API）、Vercel Blob、zod、slugify、date-fns

## 目录结构

```
.
├── auth.ts                      # Auth.js 配置（GitHub / Credentials、JWT、事件回调）
├── prisma/
│   ├── schema.prisma            # 数据模型
│   ├── migrations/              # 数据库迁移
│   └── seed.ts                  # 演示数据
├── prisma.config.ts             # Prisma 7 配置（迁移使用 DIRECT_URL）
├── src/
│   ├── proxy.ts                 # 路由级乐观登录检查
│   ├── app/
│   │   ├── page.tsx             # 首页
│   │   ├── blog/[slug]/         # 文章详情
│   │   ├── auth/                # 登录 / 注册 / 忘记密码 / 重置密码 / 错误页
│   │   ├── settings/            # 个人账号设置
│   │   ├── admin/               # 管理后台
│   │   ├── actions/             # Server Actions（文章、认证、用户、标签、评论、媒体、设置、AI）
│   │   └── api/auth/[...nextauth]/
│   ├── components/              # 前台与后台组件
│   ├── lib/                     # db、auth、settings、media、email、audit、ai 等
│   └── types/                   # next-auth 类型扩展
└── .env.example                 # 环境变量模板
```

## 微信小程序（只读）

小程序为独立仓库，与主仓库平级：`inkstack-miniprogram`（Taro + React + TypeScript），只读浏览已发布文章。设计文档见 `docs/superpowers/specs/2026-12-27-wechat-miniprogram-design.md`。

| 接口 | 说明 |
| --- | --- |
| `GET /api/v1/site` | 站点标题、描述、默认封面（图片已归一化） |
| `GET /api/v1/tags` | 有已发布文章的标签及文章数 |
| `GET /api/v1/posts?page=&pageSize=&tag=&search=&sort=latest\|hot&featured=true\|false` | 已发布文章列表（分页、标签、搜索；支持 `sort` 排序与 `featured` 过滤） |
| `GET /api/v1/posts/[slug]` | 已发布文章详情（原始 Markdown 正文，调用后累加浏览量；含点赞数 / 收藏数及当前用户是否已赞 / 已收藏，Bearer 可选） |
| `GET /api/v1/images?url=` | 同域图片代理（白名单：Vercel Blob、GitHub 头像） |
| `POST /api/v1/posts/[slug]/like` | 切换点赞（需 `Authorization: Bearer <token>`），返回 `{ liked, likeCount }` |
| `POST /api/v1/posts/[slug]/bookmark` | 切换收藏（需 Bearer），返回 `{ bookmarked, bookmarkCount }` |
| `GET /api/v1/me/bookmarks?page=&pageSize=` | 我的收藏分页列表（需 Bearer，仅返回已发布文章） |
| `GET /api/v1/posts/[slug]/comments` | 已审核评论列表（顶级评论 + 直接回复；Bearer 可选，用于返回 `canDelete`） |
| `POST /api/v1/posts/[slug]/comments` | 发表评论 / 回复一级评论（需 Bearer；body `{ content, parentId? }`；发布前经微信 `msgSecCheck` 检测） |
| `DELETE /api/v1/comments/[id]` | 删除自己的评论（需 Bearer；顶级评论连同直接回复一并删除） |
| `GET /api/v1/me/likes?page=&pageSize=` | 我的点赞分页列表（需 Bearer，仅返回已发布文章，按点赞时间倒序） |
| `GET /api/v1/me/comments?page=&pageSize=` | 我的评论分页列表（需 Bearer，仅返回已通过审核且文章已发布的评论，按时间倒序） |
| `GET /api/v1/posts/[slug]/related?limit=` | 同标签相关文章（默认 5 篇，最多 10 篇，公开） |
| `GET /api/v1/authors/[id]` | 作者资料与已发布文章数（公开） |
| `GET /api/v1/authors/[id]/posts?page=&pageSize=` | 作者已发布文章分页列表（公开） |
| `POST /api/v1/feedback` | 小程序反馈与建议提交（Bearer 可选；body `{ content, contact? }`） |
| `POST /api/v1/reports` | 举报文章 / 评论（需 Bearer；body `{ targetType, targetId, reason, detail? }`） |

- 接口缓存沿用 `posts` / `site-settings` 缓存标签，后台修改内容后自动失效。
- 生产环境需配置 `NEXT_PUBLIC_APP_URL=https://<已备案域名>`，接口返回的封面/头像才会被改写为同域代理地址；未配置时保持原始地址返回。

### 登录与我的资料（微信登录）

| 接口 | 说明 |
| --- | --- |
| `POST /api/v1/auth/wechat/login` | body `{ code }`（`wx.login` 的 code）→ `{ token, user, isNew }` |
| `GET /api/v1/me` | 当前用户资料（需 `Authorization: Bearer <token>`） |
| `PATCH /api/v1/me` | 修改昵称，body `{ name }` |
| `DELETE /api/v1/me` | 注销账号（二次确认；有文章/评论的用户暂不支持自助注销） |
| `POST /api/v1/me/avatar` | 上传头像（multipart，字段 `file`；存 Vercel Blob） |
| `POST /api/v1/me/phone` | body `{ code }`（`getPhoneNumber` 的 code）绑定或更换手机号，需企业主体小程序；新号码被其他账号占用时返回 400 `该手机号已绑定其他账号` |

- `PATCH /api/v1/me` 修改昵称前会经微信 `msgSecCheck`（scene 1）检测：未通过返回 400，检测服务不可用返回 502。

- 环境变量：`WECHAT_APP_ID`、`WECHAT_APP_SECRET`（服务端专用）、`WECHAT_TOKEN_SECRET`（可选，未配置时复用 `AUTH_SECRET`）；Bearer Token 有效期 30 天。
- 微信用户没有邮箱，`users.email` 允许为空；更换头像/注销时尽力清理旧 Vercel Blob 头像（失败只打日志）。
- 微信后台配置：除 request 合法域名外，还需把 `www.inkstack.online` 加入 **uploadFile 合法域名**（头像上传用 `wx.uploadFile`）；并在「用户隐私保护指引」中声明头像（chooseAvatar）、昵称输入、手机号信息，授权交互依赖微信官方隐私弹窗。

### 订阅消息（评论回复通知）

- 在微信公众平台「订阅消息」中选择 / 创建一次性模板，当前代码使用的字段键为 `thing2`（文章标题）、`thing3`（回复内容）、`time1`（回复时间）；模板字段键不同时请调整 `src/lib/notify.ts` 的 `buildReplyTemplateData`。
- 将模板 ID 同时配置到主仓库 `WECHAT_SUBSCRIBE_TEMPLATE_REPLY` 与小程序 `TARO_APP_SUBSCRIBE_TEMPLATE_REPLY`；未配置时主仓库跳过发送、小程序不请求订阅。
- 评论 / 回复创建成功后，如果父评论作者不是回复者且有 `openid`，服务端异步发送订阅消息（失败只打日志，不影响评论接口）。
- 开发 / 体验版联调时设置主仓库 `WECHAT_SUBSCRIBE_MINIPROGRAM_STATE=developer` 或 `trial`（默认 `formal`）。

## 快速开始

### 环境要求

- Node.js **22+**
- PostgreSQL（本地或 Neon / Supabase 等托管数据库）

### 本地启动

```bash
# 1. 安装依赖（postinstall 会自动执行 prisma generate）
npm install

# 2. 配置环境变量
cp .env.example .env.local
# 编辑 .env.local，至少填写 DATABASE_URL、AUTH_SECRET、GITHUB_ID、GITHUB_SECRET

# 3. 初始化数据库（新建数据库时）
npx prisma migrate dev

# 可选：写入演示数据（用户、文章、标签）
npm run db:seed

# 4. 启动开发服务器
npm run dev
```

访问 <http://localhost:3000>。

> 修改 `prisma/schema.prisma` 或重新执行 `prisma generate` 后，需要重启 dev server。

### 成为管理员

任选一种方式：

1. 在 `.env.local` 配置 `ADMIN_EMAILS=你的GitHub邮箱`，重启后退出并重新登录（GitHub 或邮箱密码登录均可触发提权）
2. 执行 `npx prisma studio`，把 `users` 表中对应账号的 `role` 改为 `ADMIN`

之后顶部导航会出现「管理后台」，或直接访问 `/admin`。

## 环境变量

完整模板见 [`.env.example`](./.env.example)。

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | ✅ | PostgreSQL 连接串（生产环境建议使用带 `-pooler` 的连接池地址，并带 `sslmode=require`） |
| `DIRECT_URL` | 生产建议 | 直连地址，供 `prisma migrate deploy` 使用；未设置时回退到 `DATABASE_URL` |
| `AUTH_SECRET` | ✅ | Auth.js 加密密钥，至少 32 位（`openssl rand -base64 32`） |
| `AUTH_URL` | 生产建议 | 站点正式地址，例如 `https://blog.example.com` |
| `NEXT_PUBLIC_APP_URL` | 生产建议 | 站点地址，用于 metadataBase 和重置密码邮件链接 |
| `GITHUB_ID` / `GITHUB_SECRET` | ✅（使用 GitHub 登录时） | GitHub OAuth App 凭据，回调地址 `{站点}/api/auth/callback/github` |
| `ADMIN_EMAILS` | 可选 | 管理员邮箱白名单（逗号分隔），登录后自动提升为 `ADMIN` |
| `OPENAI_API_KEY` | 可选 | AI 摘要功能；未配置时自动摘要会退回到截取正文 |
| `RESEND_API_KEY` | 生产建议 | 找回密码邮件；未配置时开发环境将邮件内容（含重置链接）打印到控制台 |
| `EMAIL_FROM` | 可选 | 发件人地址，默认 `墨栈 InkStack <onboarding@resend.dev>`，生产需在 Resend 验证域名 |
| `BLOB_READ_WRITE_TOKEN` | 封面/头像上传需要 | Vercel Blob 读写 token；在 Vercel 创建 Blob Store 并关联项目后自动注入（本地开发需手动写入 `.env.local`）。若只有带后缀的 `BLOB_READ_WRITE_TOKEN*` 变量（如 `BLOB_READ_WRITE_TOKEN_2`），也会自动识别；想固定使用某个 Store 时建议手动添加精确名称的变量 |

## 常用脚本

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 启动开发服务器 |
| `npm run build` | 生产构建 |
| `npm run start` | 启动生产服务器 |
| `npm run lint` | 运行 ESLint |
| `npm run postinstall` | `prisma generate`（安装依赖时自动执行） |
| `npm run db:deploy` | `prisma migrate deploy`，用于生产环境迁移 |
| `npm run db:seed` | 写入演示数据（仅本地开发使用，请勿在生产执行） |

## 部署到 Vercel

### 1. 数据库（Neon 免费版即可）

1. 在 Vercel 项目的 **Storage / Marketplace** 中创建 Neon 数据库，选择与 Vercel Functions 相同的区域
2. 设置环境变量：
   - `DATABASE_URL`：Neon 的 **Pooled connection**（主机名带 `-pooler`）
   - `DIRECT_URL`：Neon 的 **Direct connection**
3. 数据库迁移：`npm run build` 会先执行 `prisma migrate deploy`，因此 Vercel 构建时会自动把迁移应用到 `DIRECT_URL` 指向的数据库（请务必在 Vercel 环境变量中同时配置 `DATABASE_URL` 和 `DIRECT_URL`）。也可以在本地手动执行迁移：

   ```bash
   DIRECT_URL="postgresql://USER:PASSWORD@ep-xxxx.REGION.aws.neon.tech/neondb?sslmode=require" \
     npm run db:deploy
   ```

### 2. 媒体存储（Vercel Blob）

- 在 Vercel 项目的 **Storage** 中创建 Blob Store 并关联项目，自动注入 `BLOB_READ_WRITE_TOKEN`
- **Access 必须选择 Public**：Vercel 新建 Blob Store 默认是 Private，且创建后无法修改访问模式；Private Store 会报错 `Cannot use public access on a private store`，且图片无法被网站/小程序公开访问，需要新建一个 Public Store 并重新关联
- 图片存储在 Blob 的 `media/` 前缀下，`next.config.ts` 已允许 `*.public.blob.vercel-storage.com` 的图片域名
- 单张图片限制 4MB（避开 Vercel Serverless 4.5MB 请求体上限）；本地开发也需要该 token 才能上传

### 3. 环境变量与 OAuth

- 在 Vercel → Project Settings → Environment Variables 中配置 `.env.example` 里的变量
- 生产 GitHub OAuth App 的回调地址填写 `https://你的域名/api/auth/callback/github`
- `AUTH_SECRET` 使用独立的新随机值，不要复用开发环境
- 配置 `ADMIN_EMAILS` 以便首次登录自动获得管理员权限

### 4. 构建与部署

- Node.js 版本选择 **22.x**
- Build Command 保持默认 `npm run build`（依次执行 `prisma migrate deploy` 和 `next build`；`postinstall` 会自动执行 `prisma generate`）
- 部署后访问 `/admin/settings` 完成站点初始化，并在 `/admin/tags` 创建标签
- Preview 部署建议使用独立的 Neon 分支或数据库，避免写入生产数据

### 5. 注意事项

- 文章封面上传依赖 Vercel Blob，不再使用本地 `public/uploads` 目录
- 找回密码需要配置 `RESEND_API_KEY` 和已验证的发件域名
- 站点使用 `"use cache"` + `updateTag` 做内容缓存，后台修改文章或站点设置后会自动失效
- 操作日志表会持续增长，生产环境建议按需定期清理
- 访问统计（`page_views`、`web_vitals` 表）会持续增长，且每次页面访问会额外写入一条记录；部署到 Vercel 后控制台也能查看官方的 Analytics / Speed Insights 数据

## 说明与限制

- 暂未实现注册邮箱验证
- 修改密码后不会主动撤销已签发的 JWT 会话
- 生产环境不建议运行 `npm run db:seed`（会写入演示账号、文章和标签）
