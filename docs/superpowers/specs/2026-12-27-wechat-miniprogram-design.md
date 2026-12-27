# 微信小程序（只读浏览）设计文档

日期：2026-12-27
项目：墨栈 InkStack（fullstack-blog）

## 1. 背景与意图

InkStack 是一个 Next.js 16 全栈技术博客，已有网站、管理后台、Auth.js 登录、评论/点赞/收藏、AI 摘要和访问统计。现在希望新增一个**微信小程序**，让读者在微信内**只读浏览**已发布的文章（列表、标签筛选、搜索、文章详情），后端接口由现有 Next.js 应用提供并部署在 Vercel 上，小程序下载原始 Markdown 在客户端渲染，采用 Taro（React + TypeScript）技术栈，最终在微信公众平台提交审核发布。

小程序作为一个**独立 Git 仓库**维护，与主仓库平级（建议目录/仓库名 `inkstack-miniprogram`）。

小程序名称建议：**墨栈博客**（与站点品牌「墨栈 InkStack」一致，且能说明内容类型；名称在微信公众平台注册时需检测全平台唯一性，备选「墨栈 InkStack」「墨栈技术笔记」）。

## 2. 范围

### 目标

- 主仓库（Next.js）端新增 `/api/v1/*` 只读 JSON 接口，返回已发布文章列表、文章详情（原始 Markdown `content`）、标签列表、站点信息。
- 小程序端（独立仓库 `inkstack-miniprogram`，Taro + React + TS）提供首页文章列表（分页 / 下拉刷新 / 触底加载）、标签页、按标签或搜索结果列表页、文章详情页（Markdown 渲染、分享）。
- 接口数据复用现有数据库与 `src/lib/posts.ts`、`src/lib/settings.ts` 的缓存失效机制（`cacheTag("posts")` / `cacheTag("site-settings")`），后台修改内容后接口缓存能随现有 Server Action 的 `updateTag` 失效。
- 不影响现有网站与管理后台的任何行为；不新增数据库迁移。

### 非目标

- 不做登录（不接微信登录、Auth.js）、评论、点赞、收藏、个人中心、后台管理。
- 不接入现有 `/api/analytics` 埋点。
- 不改造现有页面渲染管线（`MDXRenderer`、`CodeBlock` 等保持不变）。
- 不做离线存储、推送订阅等进阶能力。

### 反目标

- 不为了小程序而修改网站现有页面行为或数据结构。
- 不把小程序代码或依赖放进主仓库，不改成 monorepo，不影响 Vercel 上 Next.js 的构建与部署。

## 3. 约束与前提

1. **域名与备案**：微信小程序 request 合法域名必须是 HTTPS（无端口）且（大陆主体）完成 ICP 备案。Vercel 自带的 `*.vercel.app` 无法备案，因此需要把已备案的自有域名绑定到 Vercel，并在微信公众平台配置为 request 合法域名。
2. **图片**：封面图、头像、正文图片来自 Vercel Blob（`*.public.blob.vercel-storage.com`）、GitHub 头像（`avatars.githubusercontent.com`）以及站点自身域名（seed 数据中存在相对路径 `/images/cover-*.svg`、`/images/avatar-*.svg`）。由于外部图片域名无法 ICP 备案、可能被微信合法域名校验拦截，**已确定采用主站同域图片代理**：白名单主机上的图片统一经 `GET /api/v1/images?url=...` 从已备案域名提供（见第 5.5 节）。以 `/` 开头的相对路径拼上 `NEXT_PUBLIC_APP_URL`（该变量已存在于 `.env.example`）变为绝对 URL；未配置时原样返回，由小程序端用 API base 拼接。
3. **正文是 Markdown/MDX 混合内容**：数据库 `Post.content` 存放原始 Markdown，且使用了 MDX 自定义组件（seed 数据里已有 `<Callout type="info|warning|error|success">...</Callout>`，此外还有标题、列表、引用、代码块、表格、图片、行内代码等）。接口按用户决定**原样返回 `content`**；小程序端 Markdown 渲染需要预处理 Callout，其余未知 MDX 组件降级为普通文本，不得导致白屏或崩溃。
4. **只读接口只暴露已发布文章**：现有 `getPostBySlug`（`src/lib/posts.ts`）按 slug 查询时**没有过滤 `published`**，不能直接用于小程序详情接口；API 必须只返回 `published: true` 的文章，草稿返回 404。
5. **独立仓库**：小程序代码不在主仓库内，位于与主仓库平级的独立目录 `inkstack-miniprogram/`（独立 Git 仓库、独立 `package.json` / tsconfig / node_modules / 构建产物）。主仓库不需要改动 tsconfig、eslint、.gitignore；两个仓库之间只通过本设计文档第 5 节的 HTTP 接口约定协作，接口类型由小程序仓库单独声明。不使用 npm workspaces / monorepo / git submodule。
6. **Next.js 16 Cache Components**：项目开启了 `cacheComponents: true`，GET Route Handler 默认在请求时执行，可用 `"use cache"` 辅助函数 + `cacheTag` / `cacheLife` 缓存数据（`"use cache"` 不能直接写在 Handler 函数体内，需提取到辅助函数）。
7. **小程序名称/类目**：名称与简介、服务类目需在微信后台提交审核时保持一致；主体类型（个人 / 企业）会影响可选服务类目，注册前需确认。

## 4. 方案取舍

### 4.1 正文传输方式

- 方案 A：服务端复用现有 MDX + Shiki 渲染成 HTML 返回，小程序展示。与网页一致，但 Callout/代码块样式要另行转换，且受小程序渲染能力限制。
- **方案 B（已选）**：接口返回原始 Markdown `content`，小程序端自行解析渲染。后端最薄，渲染逻辑与依赖都收在小程序仓库内，便于独立演进。

### 4.2 仓库组织

- **两个独立仓库（已选）**：主仓库保持不变，新建平级仓库 `inkstack-miniprogram`。Vercel 只构建主仓库，小程序仓库独立构建后上传微信。代价是接口字段改动需两个仓库同步，不能一次提交联动修改。
- Monorepo（单仓库多项目，可配 workspaces / Turborepo / Nx）：两个项目放同一仓库（如 `apps/web`、`apps/miniprogram`、`packages/shared`），可共享接口类型、一次提交联动改动；但需要重构主仓库目录、调整 Vercel Root Directory，Taro 对 workspace 依赖提升较敏感（pnpm 常需 `node-linker=hoisted`），且与「小程序单独成库、与主仓库平级」的要求冲突。
- git submodule：在主仓库引用小程序仓库，增加子模块操作负担，不推荐。

### 4.3 小程序技术栈

- 原生微信小程序：包体小、无额外工具链，但组件与类型复用较差。
- **Taro 4 + React + TypeScript（已选）**：与主站技术栈一致，组件化与类型支持好，可编译为微信小程序。
- `web-view` 嵌入现有网站：改动最小，但个人主体不支持、需配置业务域名和校验文件，也不是「调用接口展示」。

### 4.4 缓存

沿用网站现有缓存标签：内容类接口（文章列表、文章详情正文、标签）使用 `cacheTag("posts")`，站点信息复用 `getSiteSettings()` 的 `cacheTag("site-settings")`。后台文章/标签/评论的 Server Action 已调用 `updateTag("posts")`，设置修改已调用 `updateTag("site-settings")`，因此接口缓存会自动失效，无需改动现有 Server Action。

## 5. 后端接口设计（Next.js Route Handlers）

路径前缀 `/api/v1`，实现位于 `src/app/api/v1/**/route.ts`。统一约定：

- 成功：`{ "data": ... }`；列表额外带 `"pagination": { page, pageSize, total, totalPages }`。
- 失败：`{ "error": "中文错误信息" }`，状态码 400（参数校验失败）/ 404（文章不存在或未发布）/ 500（未知错误）。
- 请求参数用 zod 校验（项目已依赖 zod 4）。
- 所有接口无需登录，返回 JSON，UTF-8。
- 图片绝对 URL 归一化在响应序列化时处理（相对路径 → `NEXT_PUBLIC_APP_URL` + 路径）。
- 日期统一为 ISO 8601 字符串（或 `null`）。

### 5.1 `GET /api/v1/site`

- 返回站点信息：`{ "data": { siteTitle, siteDescription, defaultCoverImage } }`，`defaultCoverImage` 归一化为绝对 URL 或 `null`。不含 `navLinks`（其中的站内路径对小程序无意义）。
- 复用 `getSiteSettings()`（已带 `use cache`、`cacheTag("site-settings")`）。

### 5.2 `GET /api/v1/tags`

- 返回 `{ "data": [{ id, name, slug, description, color, postCount }] }`，`postCount` 为该标签下**已发布**文章数；**只返回 `postCount > 0` 的标签**（仅被草稿使用的标签不展示，避免点击后永远是空列表），按 `postCount` 降序、`name` 升序排列。
- 新增只读查询（如 `getPublicTags()`，放在 `src/lib/posts.ts` 或新模块），不改变现有 `getTags()`（后台用）的返回结构。
- 用 `"use cache"` 辅助函数包裹并 `cacheTag("posts")`。

### 5.3 `GET /api/v1/posts`

- Query 参数：
  - `page`：默认 1，正整数；
  - `pageSize`：默认 10，范围 1–20；
  - `tag`：标签 slug（`^[a-z0-9-]{1,50}$`），可选；
  - `search`：关键词，trim 后长度 ≤ 100，可选。
  - 非法参数返回 400。
- 复用 `getPosts({ page, pageSize, tagSlug, search, published: true })`。
- 列表项字段：
  ```json
  {
    "id": "...", "title": "...", "slug": "...",
    "excerpt": "..." ,
    "coverImage": "https://... 或 null",
    "publishedAt": "2026-12-20T01:00:00.000Z 或 null",
    "createdAt": "ISO 字符串",
    "readingTime": 8,
    "viewCount": 1280,
    "tags": [{ "id": "...", "name": "...", "slug": "...", "color": "#..." }],
    "author": { "name": "...", "image": "https://... 或 null" }
  }
  ```
  `getPosts` 返回的 `tags` 是 `PostTag[]` 嵌套结构，序列化时拍平为标签数组；`excerpt` 保持库中原样（可为 `null`，由小程序端决定是否隐藏）。
- 用 `"use cache"` 辅助函数包裹（参数作为缓存键）并 `cacheTag("posts")`，`cacheLife` 与首页一致（revalidate 3600 / stale 3600 / expire 86400）。

### 5.4 `GET /api/v1/posts/[slug]`

- 路由参数 `slug` 校验非空、长度合理；仅查询 `published: true` 的文章，不存在或为草稿返回 404 `{ "error": "文章不存在" }`。
- 详情不返回评论、点赞、收藏数据；不改变现有 `getPostBySlug`（网站详情页仍在使用），新增 API 专用查询或查询函数。
- 返回字段：
  ```json
  {
    "data": {
      "id": "...", "title": "...", "slug": "...",
      "content": "原始 Markdown/MDX 内容",
      "excerpt": "... 或 null",
      "coverImage": "https://... 或 null",
      "publishedAt": "ISO 或 null", "createdAt": "ISO", "updatedAt": "ISO",
      "readingTime": 8, "viewCount": 1280,
      "tags": [{ "id": "...", "name": "...", "slug": "...", "color": "#..." }],
      "author": { "name": "...", "image": "https://... 或 null", "bio": "... 或 null" }
    }
  }
  ```
- **缓存与浏览量**：文章正文与元数据走 `"use cache"` + `cacheTag("posts")` 的辅助函数缓存；`viewCount` 不放进缓存——请求时单独读取当前 `viewCount` 并异步调用现有 `incrementViewCount(post.id)`（失败仅记录日志，不影响响应），返回的是读取到的累加前值。这样正文可缓存，计数保持新鲜且语义明确。写操作确保 Handler 在请求时执行（必要时显式 `await connection()`）。

### 5.5 同域图片代理 `GET /api/v1/images?url=`

由于 Vercel Blob 与 GitHub 头像域名无法备案、存在被微信合法域名校验拦截的风险，图片统一通过主站已备案域名下的代理接口提供。

- Query：`url`，必填，为 `encodeURIComponent` 后的完整 https URL。
- 白名单主机（仅）：
  - `*.public.blob.vercel-storage.com`（Vercel Blob 封面与上传图片）；
  - `avatars.githubusercontent.com`（GitHub 登录用户头像）。
- 防 SSRF 校验：
  - 仅允许 `https:` 协议、默认端口；URL 不得包含用户名/密码或片段；
  - 主机必须精确匹配白名单（后缀匹配 `.public.blob.vercel-storage.com`，或等于 `avatars.githubusercontent.com`），拒绝 IP 字面量、localhost 及其他任何主机；
  - 不自动跟随重定向：遇到 3xx 直接返回上游错误（或仅当重定向目标仍满足白名单时才跟随）。
- 上游请求：设置超时（约 8 秒），校验响应状态为 200 且 `Content-Type` 为 `image/*`，限制响应体积（如 ≤ 5 MB）。
- 响应：透传上游 `Content-Type` 与图片字节，设置长缓存头（例如 `Cache-Control: public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400`）利用 Vercel CDN 缓存，可附带 `X-Content-Type-Options: nosniff`。
- 错误：缺少或非法 `url` → 400；主机不在白名单 → 403；上游失败/非图片/超时 → 502（上游 404 可透传 404）；错误均返回 `{ "error": "..." }`。
- 地址改写规则（主站接口与小程序端共用同一约定）：
  - 结构化字段 `coverImage`、`author.image`、`defaultCoverImage`：若为白名单主机的绝对 URL，序列化时改写为 `${NEXT_PUBLIC_APP_URL}/api/v1/images?url=${encodeURIComponent(原始URL)}`；若为以 `/` 开头的相对路径，拼上 `${NEXT_PUBLIC_APP_URL}` 得到站点同域绝对地址（无需代理）；其他外链原样返回。
  - `content`（正文 Markdown）按用户决定**保持原样不改写**；小程序端渲染 Markdown 时按同一规则归一化正文图片地址：相对路径 → API base；白名单主机 → `${API_BASE}/api/v1/images?url=...`；其他外链原样使用，加载失败时降级显示。
  - `NEXT_PUBLIC_APP_URL` 未配置时后端不做改写（保持原返回），小程序端用自身 API base 按同一规则处理。

## 6. 小程序端设计（Taro，独立仓库 `inkstack-miniprogram`）

技术栈：Taro 最新稳定版 4.x（React + TypeScript），不引入重型 UI 组件库，使用自定义 WXSS 基础样式；不引入状态管理库，用 React hooks。

### 6.1 目录与配置

仓库内目录（示意）：

```
inkstack-miniprogram/
├── package.json            # scripts: dev:weapp / build:weapp
├── project.config.json     # appid 占位，注册后替换
├── config/                 # Taro 构建配置
├── .env.development        # TARO_APP_API_BASE=http://localhost:3000
├── .env.production         # TARO_APP_API_BASE=https://<已备案域名>
├── src/
│   ├── app.config.ts       # 页面与 tabBar 配置
│   ├── pages/              # 首页 / 标签 / 列表 / 详情
│   ├── services/           # request.ts、api.ts
│   ├── components/         # MarkdownView 等
│   ├── utils/              # markdown.ts 等
│   └── types/api.ts        # 按设计文档第 5 节声明接口类型
└── README.md               # 本地联调、构建、域名配置与提审步骤
```

- `.env.development`：`TARO_APP_API_BASE=http://localhost:3000`（微信开发者工具中勾选「不校验合法域名」用于本地联调）。
- `.env.production`：`TARO_APP_API_BASE=https://<已备案域名>`（提交审核用）。
- `project.config.json`：`appid` 使用占位值，由用户注册小程序后在微信开发者工具中替换；`setting.urlCheck` 保持默认开启（正式发布必须校验合法域名）。
- `src/app.config.ts`：配置页面与 `tabBar`（首页、标签两项，tabBar 图标使用本地 PNG，提供 81×81 占位图标）。
- 导航栏标题默认「墨栈博客」，运行时首页可用 `/api/v1/site` 的 `siteTitle` 设置（取不到时回退默认值）。

### 6.2 页面

| 页面 | 路由 | 内容 |
| --- | --- | --- |
| 首页（tab） | `pages/index/index` | 搜索框（提交后进入搜索结果页）、文章卡片列表（封面、标题、摘要、日期、阅读时间、标签、作者/浏览量）、下拉刷新、触底分页加载、空状态、加载失败重试 |
| 标签（tab） | `pages/tags/index` | 全部标签（颜色、名称、文章数），点击进入该标签的文章列表 |
| 筛选/搜索列表 | `pages/posts/index?tag=&search=` | 按标签或关键词分页展示文章列表，标题反映当前筛选条件，支持上下拉加载与空状态 |
| 文章详情 | `pages/post/index?slug=` | 标题、发布日期、阅读时间、浏览量、作者、封面、Markdown 渲染正文、标签、作者简介；`onShareAppMessage` 分享带 slug；文章不存在/加载失败提示并可返回 |

### 6.3 数据层与服务

- `src/services/request.ts`：封装 `Taro.request`，base URL 取 `process.env.TARO_APP_API_BASE`，超时 10 秒，统一解析 `{ data }` / `{ error }`，抛出带中文消息的错误。
- `src/services/api.ts`：`fetchSite()`、`fetchPosts(params)`、`fetchPost(slug)`、`fetchTags()`；`src/types/api.ts` 定义与后端响应字段对齐的 TypeScript 类型（两个仓库独立，类型在小程序侧重复声明并注明以设计文档接口约定为准）。
- 图片 URL 兜底：接口返回的图片若仍是相对路径（`/` 开头），前端拼上 API base。

### 6.4 Markdown 渲染

采用**基于 token 的原生组件渲染**，而不是把整篇 HTML 字符串塞进单个 `<RichText>`：weapp `<rich-text>` 不支持外部 class 样式、内部无法绑定点击事件，长代码行也难以可靠横向滚动；原生组件可控性更好。

- `src/utils/markdown.ts` 用 `markdown-it` 的 token 流（`md.parse(...)`）输出结构化节点；`src/components/MarkdownView` 把节点渲染为 Taro 组件树：
  - 块级：标题（`Text` + 字号样式）、段落（`View`/`Text`）、引用（`View` + 左边框）、有序/无序列表（`View` 行 + 序号/圆点，支持嵌套）、代码块（横向 `ScrollView` + 等宽 `Text`，用 `highlight.js` 按 token 着色，主题样式放在 WXSS 中）、表格（横向 `ScrollView` + `View` 行列）、分隔线（`View`）、图片（`Image` 宽度自适应 + 点击 `Taro.previewImage`）。
  - 行内：加粗、斜体、删除线、行内代码对应 `Text` 样式；链接指向本站文章（相对路径 `/blog/<slug>` 或同域名的文章 URL）时点击跳转小程序文章详情页，外链点击复制链接并提示。
- **Callout 预处理**：把 `<Callout type="info|warning|error|success">...</Callout>` 解析为提示块组件（emoji 图标 + 类型配色 + 内部 Markdown 子渲染，与网站 `Callout` 语义一致）；其他未知 MDX 组件降级为普通文本，不报错、不空白。
- 图片地址归一化：正文 Markdown 里的图片可能是相对路径或外链，渲染前按第 5.5 节规则处理——相对路径拼 API base，白名单主机（Vercel Blob、GitHub 头像）改写为 `${API_BASE}/api/v1/images?url=...` 走同域代理，其他外链原样使用并在加载失败时降级显示。

### 6.5 小程序注册与发布（用户操作部分）

1. 在微信公众平台注册小程序，名称建议「墨栈博客」，选择与博客内容一致的服务类目并填写简介。
2. 用注册得到的 AppID 替换 `inkstack-miniprogram/project.config.json` 中的占位值。
3. 把已备案自有域名绑定到 Vercel，并在部署环境配置 `NEXT_PUBLIC_APP_URL=https://<已备案域名>`；在微信后台「开发管理 → 开发设置 → 服务器域名」仅需配置 request 合法域名（该域名）。图片经同域代理接口提供，无需配置 downloadFile 合法域名。
4. 本地启动主站 `npm run dev` 联调；在小程序仓库 `npm run build:weapp` 后，用微信开发者工具导入 `inkstack-miniprogram/` 目录、预览并上传版本，在微信公众平台提交审核。

## 7. 两个仓库的改动范围

主仓库 `fullstack-blog`：

- 新增 `src/app/api/v1/**` Route Handler 及配套的查询、zod 校验、序列化辅助代码（必要时在 `src/lib` 或 `src/lib/api` 下新增模块）。
- 如确认图片代理方案，新增同域图片代理 Route Handler。
- `README.md` 增加小程序仓库说明（仓库地址、接口约定、本地联调方式）。
- 不修改现有页面、Server Action、数据库结构、依赖与构建脚本；无需改动 tsconfig / eslint / .gitignore。

小程序仓库 `inkstack-miniprogram`（新建，与主仓库平级，独立 Git 仓库）：

- 完整的 Taro 4 + React + TypeScript 工程（package.json、tsconfig、config、project.config.json、`.env.development` / `.env.production`）。
- 页面、服务层、类型、Markdown 渲染组件与样式。
- `README.md`：本地开发（先启动主站 dev server，再 `npm install && npm run dev:weapp`）、构建、域名配置、微信开发者工具导入与提审步骤。
- 不依赖主仓库任何代码；不采用 monorepo / workspaces / git submodule。

## 8. 验证方式

后端（主仓库）：

- `npm run lint`、`npx tsc --noEmit`、`npm run build` 通过。
- 本地 `npm run dev` 后用 `curl` 冒烟验证：
  - `GET /api/v1/site`、`/api/v1/tags` 返回正确结构，零发布文章数的标签不出现；
  - `GET /api/v1/posts` 分页、`tag`、`search` 筛选正确，非法 `pageSize`/`tag` 返回 400；
  - `GET /api/v1/posts/<草稿 slug>` 返回 404，已发布 slug 返回内容与原始 Markdown；
  - 详情接口调用后 `viewCount` 递增，且返回值为累加前的实时值；
  - 相对图片地址被转为站点绝对 URL（配置 `NEXT_PUBLIC_APP_URL` 时），白名单主机的封面/头像被改写为 `/api/v1/images?url=...` 代理地址；
  - 图片代理接口：白名单主机图片返回 200 且带 `image/*` Content-Type 与缓存头；非白名单主机返回 403，缺少/非法 `url` 返回 400，上游失败返回 502，不跟随到白名单外的主机；
  - 后台修改文章/设置后接口缓存失效、返回最新数据。
- 确认没有改动网站现有页面与构建配置。

小程序（`inkstack-miniprogram` 仓库）：

- `npm install && npm run build:weapp` 构建成功，TypeScript 检查通过。
- 在微信开发者工具中导入 `inkstack-miniprogram/` 预览（本地接口需勾选「不校验合法域名」；正式校验开启状态下再测一次图片与接口域名），验证：首页分页/下拉刷新/触底加载/搜索、标签页跳转筛选、文章详情 Markdown 渲染（标题、列表、引用、表格、代码块横向滚动与高亮、Callout、图片预览、站内链接跳转、外链复制）、正文/封面图片经同域代理正常显示且非白名单外链加载失败时降级不崩溃、分享、404 与网络错误提示。
- 验证 seed 中的 `.svg` 封面/头像在小程序 `<Image>` 与正文中的显示效果；若不支持，需做兼容（如回退默认封面或提示使用位图封面）。

## 9. 留给实现者的决定

- Taro 初始化模板参数（TypeScript 模板、构建器配置细节）与具体依赖版本。
- 后端 API 代码组织：Route Handler 与序列化/校验辅助函数的具体文件位置与命名；API 专用详情查询的实现方式（新增 `getPublishedPostBySlug` 等）及缓存辅助函数的拆分。
- 接口响应中 `publishedAt` 为空的处理已在文中说明（返回 null，前端回退 `createdAt`），具体前端展示格式由实现者决定。
- 小程序的视觉风格细节（配色、卡片样式、间距）、tabBar 占位图标制作方式、搜索交互的具体形式。
- Markdown 渲染中子节点的具体组件拆分方式、`highlight.js` 主题样式在 WXSS 中的映射范围、外链复制提示的交互形式。
- 测试框架是否引入：项目目前没有测试设施；建议至少为 Markdown 解析/预处理、参数校验、URL 归一化等纯函数补充单测（如无可引入 vitest），或在实现计划中明确以 lint/tsc/build + curl + 开发者工具人工验证为准。
