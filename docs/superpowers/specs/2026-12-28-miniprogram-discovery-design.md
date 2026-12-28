# 小程序内容发现（相关文章 / 作者主页 / 精选与热门 / 搜索历史）设计文档

日期：2026-12-28
项目：fullstack-blog（主仓库，Next.js + Prisma + Auth.js）+ inkstack-miniprogram（小程序独立仓库，Taro）

## 1. 背景与意图

小程序已完成只读浏览、登录与互动（点赞 / 收藏 / 评论）、我的内容。「内容发现」是 P1 的最后一块：文章详情页底部按标签推荐相关文章、点击作者进入作者主页、首页支持「最新 / 热门 / 精选」排序切换、首页记录搜索历史并支持清空。全部只读，不需要登录。

## 2. 范围

### 目标

- 主仓库：
  - `GET /api/v1/posts` 支持 `sort=latest|hot`（默认 latest）与 `featured=true|false` 过滤；`hot` 按浏览量倒序（`publishedAt` 兜底）
  - `GET /api/v1/posts/[slug]/related?limit=`：同标签的相关已发布文章（默认 5 篇，最多 10 篇）
  - `GET /api/v1/authors/[id]`：作者资料 + 已发布文章数
  - `GET /api/v1/authors/[id]/posts?page=&pageSize=`：作者已发布文章分页列表
  - `ApiPostDetail.author` 增加 `id`（作者主页入口需要）
  - README 与单测
- 小程序：
  - 首页新增「最新 / 热门 / 精选」切换；首页搜索框下展示搜索历史（最多 10 条，可点击搜索、可清空，本地存储）
  - 文章详情页新增「相关文章」区块；作者区域可点击进入作者主页
  - 新增作者主页（头像、昵称、简介、文章数 + 文章列表分页）
  - 接口层与类型、搜索历史工具、测试、README

### 非目标

- 不做全文搜索高亮、热门搜索词、搜索联想
- 不做「关注作者」、作者动态、多作者列表页
- 不做相关文章个性化推荐（仅按标签匹配）
- 不改网站端页面与既有 `/api/v1` 响应语义（除 `ApiPostDetail.author` 增加 `id`）
- 不做小程序端登录态依赖（本模块接口均为公开只读）

### 反目标

- 不新增数据库迁移
- 不破坏现有 `/api/v1/posts` 默认行为（不带 `sort` / `featured` 时与现在完全一致，默认按 `publishedAt` 倒序）
- 不把用户态数据放进缓存；相关文章 / 作者接口实时查询（或仅沿用现有 `posts` 缓存标签语义，不做新缓存层）
- 不展示未发布 / 草稿文章

## 3. 约束与前提

1. **现有字段**：`Post.featured`、`Post.viewCount`、`Post.authorId`、`PostTag` 已存在，无需迁移。
2. **`GET /api/v1/posts` 参数扩展**（`parsePostListQuery`）：
   - `sort`：可选，只允许 `"latest"` / `"hot"`，其它值 → 400 `"sort 参数无效"`；缺省按 latest 处理（不写入返回的 data，保持现有测试与响应语义不变）。
   - `featured`：可选，只允许 `"true"` / `"false"`（trim 后），其它值 → 400 `"featured 参数无效"`；`true` 时查询条件增加 `featured: true`；`false` 或缺省不过滤。
   - `getPosts`（`src/lib/posts.ts`）新增选项 `sort?: "latest" | "hot"`、`featured?: boolean`：`sort === "hot"` 时 `orderBy: [{ viewCount: "desc" }, { publishedAt: "desc" }]`，否则 `{ publishedAt: "desc" }`；`featured` 为 true 时 `where.featured = true`。`/api/v1/posts` 路由把解析结果透传给 `getCachedPosts`（`queries.ts` 的 `GetPostsOptions` 同步扩展）。
3. **相关文章**：`limit` 默认为 5，合法范围 1–10，非法（非整数 / 超范围）→ 400 `"limit 参数无效"`。slug 非法 → 400 `"无效的文章标识"`；文章不存在 / 未发布 → 404 `"文章不存在"`。当前文章无标签 → 200 `{ data: [] }`。查询：`published: true`、`id != 当前文章`、`tags.some.tagId in 当前标签 id`，按 `publishedAt` 倒序，取 `limit` 篇；序列化为 `ApiPostListItem`。
4. **作者接口**：`id` 为 `User.id`（cuid），trim 后为空或长度 > 100 → 400 `"无效的作者标识"`；用户不存在 → 404 `"作者不存在"`。
   - `GET /api/v1/authors/[id]` → `{ data: { id, name, image, bio, postCount } }`，`image` 经 `normalizeImageUrl`，`postCount` 为该作者已发布文章数。
   - `GET /api/v1/authors/[id]/posts`：分页复用 `parsePaginationQuery`；只返回 `published: true` 的文章，按 `publishedAt` 倒序，返回 `{ data: ApiPostListItem[], pagination }`；作者不存在 → 404 `"作者不存在"`。
5. **`ApiPostDetail.author` 增加 `id`**：`getPublishedPostBySlug` 的 author select 增加 `id: true`；`PostDetailSource.author` 与 `serializePostDetail` 输出增加 `id: string`；小程序 `ApiPostDetail.author` 类型同步增加 `id: string`。
6. **搜索历史（小程序本地）**：`src/utils/search-history.ts`，storage key `inkstack_search_history`；`getSearchHistory(): string[]`（非数组 / 非字符串项过滤）；`addSearchHistory(term)`（trim，忽略空串，去重后置顶，最多保留 10 条，返回新数组）；`clearSearchHistory()`。首页提交搜索时记录，展示在搜索框下方，点击条目直接搜索，「清空」清空历史。
7. **缓存与错误**：所有新接口实时查询、不放进 `"use cache"`，Route Handler 不调用 `updateTag`；意外异常 500 `{ error: "加载失败，请稍后重试" }`；响应沿用 `{ data }` / `{ error }` 约定。
8. **小程序端**：相关文章区块只在有数据时显示（标题「相关文章」+ 标题/日期行，点击进入文章）；作者主页未找到显示「作者不存在」，加载失败显示重试；首页切换 tab 时列表更换（使用 `usePostList` 的 query 变化触发重新加载）；所有新接口无鉴权要求，401 不适用。

## 4. 方案取舍

- **相关文章实时查询不缓存（已选）**：实现简单、数据及时；个人博客量小，多一次 DB 查询可接受。未选 `"use cache"` 缓存（需要额外序列化边界与失效语义）。
- **作者接口独立路径 `/api/v1/authors/[id]` + `/posts`（已选）**：职责清晰，作者资料与分页列表解耦；未选给 `/api/v1/posts` 增加 `authorId` 参数（作者资料仍需单独接口，且会让列表接口参数更多）。
- **`sort` / `featured` 扩展既有列表接口（已选）**：复用分页、标签、搜索、序列化。未选新增 `/api/v1/posts/featured` 等独立接口（参数组合会重复实现）。
- **搜索历史存本地（已选）**：无需登录与服务端存储；未选服务端存储（需要登录与接口，收益低）。
- **首页用切换 chip（最新 / 热门 / 精选）而非并行多个区块（已选）**：复用单列表分页状态，交互简单；未选首页同时展示精选 + 普通列表（请求多、布局复杂）。

## 5. 主仓库：接口与数据访问

### 5.1 参数解析（`src/lib/api/params.ts`）

- `parsePostListQuery` 在原有 page/pageSize/tag/search 基础上解析：
  - `sort`：trim 后非空时只接受 `latest` / `hot`，否则 400 `"sort 参数无效"`；合法时写入 `data.sort`。
  - `featured`：trim 后非空时只接受 `true` / `false`（转为 boolean 写入 `data.featured`），否则 400 `"featured 参数无效"`。
- 新增 `parseRelatedLimit(params: URLSearchParams): ParseResult<number>`：`limit` 缺省返回 5；非纯数字或不在 1–10 → 400 `"limit 参数无效"`。
- 新增 `parseAuthorId(id: string): ParseResult<string>`：trim 后非空且长度 ≤ 100 → ok，否则 400 `"无效的作者标识"`。

### 5.2 `GET /api/v1/posts`（修改）

- 路由把 `parsed.data`（含新增的 `sort` / `featured`）传给 `getCachedPosts`。
- `GetPostsOptions` 增加 `sort?: "latest" | "hot"; featured?: boolean`；`getPosts` 按约束 2 调整 `where` 与 `orderBy`。

### 5.3 数据访问（新文件 `src/lib/api/discovery.ts`）

- `getRelatedPosts(postId: string, tagIds: string[], limit: number): Promise<PostListItemSource[]>`：查询已发布文章（排除 `postId`、`tags.some.tagId in tagIds`），`orderBy: { publishedAt: "desc" }`，`take: limit`，include 作者（`name/image`）与标签（`tag{id,name,slug,color}`），映射为 `PostListItemSource[]`。
- `getAuthorProfile(authorId: string): Promise<{ id: string; name: string | null; image: string | null; bio: string | null; postCount: number } | null>`：并行查 `db.user.findUnique({ where: { id }, select: { id, name, image, bio } })` 与 `db.post.count({ where: { authorId, published: true } })`；用户不存在返回 null。
- `getAuthorPosts(authorId: string, { page, pageSize }): Promise<{ posts: PostListItemSource[]; pagination }>`：`where: { authorId, published: true }`，`orderBy: { publishedAt: "desc" }`，`skip/take`，include 作者与标签并映射；并行 count。
- `serializeAuthorProfile(profile, { baseUrl })` 加到 `src/lib/api/serialize.ts`：`{ id, name, image: normalizeImageUrl(image, baseUrl), bio, postCount }`。
- `serializePostDetail` 的 author 增加 `id`（来自 `PostDetailSource.author.id`）。

### 5.4 `GET /api/v1/posts/[slug]/related`

- 校验 slug（400）→ `getCachedPublishedPostBySlug(slug)`（404 `"文章不存在"`）→ 解析 `limit`（400）。
- 取当前文章标签 id 列表 `post.tags.map(({ tag }) => tag.id)`；为空返回 `{ data: [] }`。
- `getRelatedPosts(post.id, tagIds, limit)` → `serializePostSummary`（`baseUrl = NEXT_PUBLIC_APP_URL ?? ""`）→ 200 `{ data }`。
- 顺序建议：先校验 slug 与 limit（参数错误优先），再查文章。

### 5.5 `GET /api/v1/authors/[id]`

- 校验 `id`（`parseAuthorId`，400）→ `getAuthorProfile`（null → 404 `"作者不存在"`）→ `serializeAuthorProfile` → 200 `{ data }`。

### 5.6 `GET /api/v1/authors/[id]/posts`

- 校验 `id`（400）→ 分页 `parsePaginationQuery`（400）→ 确认作者存在（可复用 `getAuthorProfile` 或 `db.user.findUnique` 只查 id；不存在 404 `"作者不存在"`）→ `getAuthorPosts` → 200 `{ data: ApiPostListItem[], pagination }`。

### 5.7 文档

- `README.md` 接口表补充 3 个新接口与 `/api/v1/posts` 的 `sort` / `featured` 参数说明。

## 6. 小程序端（inkstack-miniprogram）

### 6.1 类型与接口层

- `src/types/api.ts`：
  - `ApiPostDetail.author` 增加 `id: string`。
  - 新增 `export type ApiAuthorProfile = { id: string; name: string | null; image: string | null; bio: string | null; postCount: number }`、`export type ApiPostSort = "latest" | "hot"`。
- `src/services/api.ts`：
  - `fetchPosts` 参数类型增加 `sort?: ApiPostSort; featured?: boolean`；调用 `request` 时 `sort: params.sort`、`featured: params.featured === undefined ? undefined : params.featured ? "true" : "false"`（`request` 的 query 仅接受 string | number | undefined）。
  - `fetchRelatedPosts(slug: string, baseUrl?: string): Promise<ApiPostListItem[]>` → `GET /api/v1/posts/${encodeURIComponent(slug)}/related`；校验 `body.data` 为数组且每项含字符串 `id/title/slug`，否则 `malformedPayload()`。
  - `fetchAuthor(id: string, baseUrl?: string): Promise<ApiAuthorProfile>` → `GET /api/v1/authors/${encodeURIComponent(id)}`；校验字段（id/name/image/bio/postCount 类型，`image` 可为 null 或 string，`postCount` 为 number），否则 `malformedPayload()`。
  - `fetchAuthorPosts(id: string, params: { page?: number; pageSize?: number } = {}, baseUrl?: string): Promise<{ items: ApiPostListItem[]; pagination: ApiPagination }>` → `GET /api/v1/authors/${encodeURIComponent(id)}/posts`；校验同 `fetchPosts`。
  - `usePostList`（`src/hooks/usePostList.ts`）：`PostListQuery` 增加 `sort?: ApiPostSort; featured?: boolean`；`PostListFetcher` 的 params 类型同步增加；调用 fetcher 时仅在 `sort` / `featured` 有值时附带（`...(sort ? { sort } : {})`、`...(featured !== undefined ? { featured } : {})`），保证现有调用与测试的调用参数不变。

### 6.2 首页：排序切换与搜索历史

- `src/pages/index/index.tsx` + `index.scss`：
  - 新增 tab 状态 `tab: "latest" | "hot" | "featured"`（默认 `"latest"`）；`usePostList({ sort: tab === "hot" ? "hot" : undefined, featured: tab === "featured" ? true : undefined })`。
  - 搜索框下新增一行 tab：`最新` / `热门` / `精选`，选中项高亮（主题色 `#1f6feb` 文字 + 下划线或边框，样式由实现者按现有风格定）；点击切换 tab，列表由 hook 重新加载。
  - 搜索历史区域：state `history: string[]`（初始 `getSearchHistory()`）；`submitSearch` 时 `const next = addSearchHistory(q); setHistory(next);` 再跳转搜索结果页。仅当 `history.length > 0` 时渲染：标题「搜索历史」+ 右侧「清空」（`clearSearchHistory(); setHistory([])`）+ chips（点击 `Taro.navigateTo({ url: \`/pages/posts/index?search=${encodeURIComponent(term)}\` })`）。
- 新增 `src/utils/search-history.ts` + `search-history.test.ts`（参照 `auth-storage.test.ts` mock `@tarojs/taro` 的 storage 方法）：
  - `SEARCH_HISTORY_KEY = "inkstack_search_history"`、`MAX_SEARCH_HISTORY = 10`
  - `getSearchHistory(): string[]`：读取非数组返回 `[]`，过滤非字符串与空白项。
  - `addSearchHistory(term: string): string[]`：trim 后为空返回当前历史；移除已有同名项、置顶、截断到 10 条并写回存储，返回新数组。
  - `clearSearchHistory(): void`：`removeStorageSync`。

### 6.3 文章详情页：相关文章与作者入口

- `src/components/RelatedPosts/index.tsx` + `index.scss`：props `{ slug: string }`；mount/`slug` 变化时调 `fetchRelatedPosts(slug)`；加载中 / 失败静默不显示；有数据时渲染 `<View className="related-posts">`：标题「相关文章」+ 每项（标题、日期 `formatDate(publishedAt ?? createdAt)`；点击 `Taro.navigateTo({ url: \`/pages/post/index?slug=${encodeURIComponent(post.slug)}\` })`）。
- `src/pages/post/index.tsx`：在 `post-article` 之后、`CommentSection` 之前渲染 `<RelatedPosts slug={slug} />`。
- 作者区域（`post-author`）改为可点击：`onClick={() => Taro.navigateTo({ url: \`/pages/author/index?id=${encodeURIComponent(post.author.id)}\` })}`，并在作者名后加「›」样式提示可点（样式自定）。

### 6.4 作者主页

- `src/pages/author/index.tsx` + `index.config.ts`（标题「作者主页」）+ `index.scss`：
  - 读取 `id`（`useRouter().params.id`，`decodeParam`）；无效 / 缺失显示「作者不存在」。
  - 加载资料 `fetchAuthor(id)`：加载中「加载中...」；404 或失败显示错误文案 +「重试」。
  - 资料头部：头像 `resolveImageUrl(profile.image)`（无则占位）、昵称 `profile.name?.trim() || "微信用户"`、简介 `profile.bio`（有则显示）、`文章 ${profile.postCount}`。
  - 文章列表：`const fetcher = useCallback((params: { page: number; pageSize: number; tag?: string; search?: string }) => fetchAuthorPosts(id, params), [id]);` `usePostList({}, fetcher)`；`PostCard` 列表；下拉刷新、触底加载、加载中 / 失败重试 / 空列表「还没有发布文章」/ 没有更多了。
  - 在 `src/app.config.ts` 注册 `"pages/author/index"`。
- 小程序 `README.md` 补充内容发现相关说明（相关文章、作者主页、首页最新/热门/精选、搜索历史）。

## 7. 验证

主仓库：

- `npm test`：`params.test` 增加 sort/featured/limit/authorId 用例；`posts.public.test`（或新测试文件）覆盖 `getPosts` 的 hot 排序与 featured 过滤；`discovery.test` 覆盖 `getRelatedPosts`（排除当前、published、标签条件、limit）、`getAuthorProfile`、`getAuthorPosts`；`serialize.test` 覆盖 `serializeAuthorProfile` 与 `serializePostDetail.author.id`；路由测试覆盖 `/api/v1/posts` sort/featured 透传、`related`（400/404/无标签空数组/limit 校验/200）、`authors/[id]`（400/404/200）、`authors/[id]/posts`（400/404/分页/200/500）。
- `npx tsc --noEmit`、`npm run build` 通过。
- curl 冒烟：`GET /api/v1/posts?sort=hot` 按浏览量倒序；`?featured=true` 只返回精选；`?sort=bad` → 400；`GET /api/v1/posts/[slug]/related` 返回同标签其它文章且不含自身；`GET /api/v1/authors/[id]` 与 `/posts` 正常返回。

小程序：

- `npm test`（新增 `search-history.test`、api service / usePostList 新增用例）、`npm run build:weapp`、`npm run smoke:runtime` 通过。
- 微信开发者工具人工验证：首页切换「最新 / 热门 / 精选」列表变化；搜索后首页出现搜索历史、点击可再次搜索、清空后消失、重复搜索置顶；详情页底部显示相关文章并可进入；点击作者进入作者主页，展示资料与文章列表，分页 / 下拉刷新正常；不存在的作者显示「作者不存在」。

## 8. 留给实现者的决定

- `src/lib/api/discovery.ts` 中查询是否复用 `src/lib/api/interactions.ts` 的映射辅助；`getPosts` 的 `sort/featured` 选项类型定义位置。
- 首页 tab 与搜索历史的样式、间距、选中态颜色细节；搜索历史 chips 是否横向滚动。
- 相关文章条目的样式与是否显示阅读时长 / 作者；组件内部是否做加载骨架。
- 作者主页头部布局、头像尺寸、空状态文案细节。
- `README.md` 文案措辞。
