# 小程序点赞与收藏设计文档

日期：2026-12-28
项目：fullstack-blog（主仓库，Next.js + Prisma + Auth.js）+ inkstack-miniprogram（小程序独立仓库，Taro）

## 1. 背景与意图

小程序已经具备只读浏览（首页 / 标签 / 搜索 / 详情）和微信登录（Bearer Token + 「我的」资料页）。登录基础已经就绪，但用户登录后还没有任何可做的互动。本次给文章详情页加**点赞**和**收藏**，并在「我的」页提供**我的收藏**列表，让收藏有回看入口。数据直接复用网站端已有的 `Like` / `Bookmark` 表，与网站互通。

## 2. 范围

### 目标

- 主仓库：
  - `GET /api/v1/posts/[slug]` 响应增加互动字段：`likeCount`、`bookmarkCount`、`liked`、`bookmarked`（未登录时 `liked` / `bookmarked` 为 `false`）
  - 新增 `POST /api/v1/posts/[slug]/like`（切换点赞，需 Bearer）
  - 新增 `POST /api/v1/posts/[slug]/bookmark`（切换收藏，需 Bearer）
  - 新增 `GET /api/v1/me/bookmarks?page=&pageSize=`（我的收藏分页列表，需 Bearer）
  - 不新增数据库迁移
- 小程序：
  - 详情页底部固定操作栏：点赞、收藏（带计数），乐观更新、失败回滚
  - 未登录点击互动按钮 → 弹窗提示 → 引导到「我的」tab
  - 「我的」页新增「我的收藏」入口与收藏列表页
  - 接口层、类型、测试与 README 更新

### 非目标

- 不做「我的点赞」列表（`Like` 表没有时间字段，无法按点赞时间排序；后续要做需新增字段迁移）
- 不在列表页（首页 / 标签 / 搜索 / 收藏列表）显示互动状态或点赞数
- 不做评论、分享海报、消息通知
- 不修改网站端页面与 Server Action 行为
- 不在收藏列表中直接取消收藏（取消收藏在详情页操作）

### 反目标

- 不把用户态数据（`liked` / `bookmarked` / 计数）放进 `"use cache"` 或任何全站缓存
- 不新增 / 修改数据库表结构
- 不破坏现有文章列表、详情、「我的」页与网站端功能

## 3. 约束与前提

1. 点赞 / 收藏复用现有 `Like`、`Bookmark` 表（联合主键 `userId_postId`，删除用户 / 文章时数据库级联删除）。网站端已经读写这两张表，小程序接口写入后网站端可见，反之亦然。
2. 鉴权沿用 `/api/v1` 现有约定：`Authorization: Bearer <token>`，通过 `getApiUser(request)`（`src/lib/api/client-auth.ts`）取用户；需登录接口在未登录 / token 无效时返回 401 `{ error: "请先登录" }`（`unauthorizedResponse()`）。
3. 响应约定沿用现状：成功 `{ data }`，失败 `{ error }`。
4. 文章详情的内容部分仍来自 `getCachedPublishedPostBySlug`（`"use cache"`）；互动字段在路由处理函数里实时查询（与 `viewCount` 的 `getPostViewCount` 做法一致），不进入缓存。
5. **缓存失效**：Next.js 16 中 `updateTag` 只能在 Server Action 里调用，Route Handler 只能用 `revalidateTag`。目前网站端 Server Action 里调用的 `updateTag("post-${id}")` / `updateTag("user-${id}")` 没有对应的 `cacheTag` 消费方（实际缓存标签只有 `posts` 与 `site-settings`），且本次新增的互动状态与收藏列表都是实时查询、不缓存内容不受影响，所以新增的 Route Handler 写入后**不做缓存失效调用**。
6. 只对**已发布**文章开放互动；slug 不存在或文章未发布按 404 `{ error: "文章不存在" }` 处理（与现有详情接口一致），不写入数据。
7. 校验 slug 沿用 `parsePostSlug`（无效 → 400 `{ error: "无效的文章标识" }`）；分页校验规则沿用现有列表接口（默认 `page=1`、`pageSize=10`，`pageSize` 取值 1–20，非法 → 400）。
8. 详情接口的 Bearer 为**可选鉴权**：无 token、token 无效或过期都不返回 401，只按未登录处理（`liked = bookmarked = false`），不阻塞阅读；点赞 / 收藏切换接口仍严格 401。

## 4. 方案取舍

- **互动状态随详情接口返回（已选）**：`GET /api/v1/posts/[slug]` 可选校验 Bearer，一次性返回计数与当前用户状态，小程序详情页只发一次请求。未选独立状态接口（多一次往返、需处理加载竞态）。
- **切换式 POST 接口（已选）**：`POST .../like`、`POST .../bookmark` 无 body，切换并返回最新状态与计数，与网站端 `toggleLike` / `toggleBookmark` 语义一致。未选 POST/DELETE 幂等对（请求层无 PUT，且与网站端语义不一致）；未选按 postId 传参（现有 `/api/v1` 对外都用 slug）。
- **「我的收藏」列表（已选）**：`GET /api/v1/me/bookmarks` 返回与文章列表相同结构的 `ApiPostListItem` + `pagination`，小程序复用 `PostCard` 与分页逻辑。未选「我的点赞」列表（见非目标）。
- **入口位置（已选）**：详情页底部固定操作栏（长文任意位置都能点）；未登录弹窗引导到「我的」tab；「我的收藏」放在「我的」页菜单卡片，新开普通页面（不是 tab）。

## 5. 主仓库：后端数据与接口

### 5.1 数据访问封装

新建 `src/lib/api/interactions.ts`（或按现有代码风格并入 `src/lib/api/queries.ts` / `src/lib/posts.ts`，由实现者决定），提供：

- `getPostInteractionState(postId: string, userId: string | null): Promise<{ likeCount: number; bookmarkCount: number; liked: boolean; bookmarked: boolean }>`
  - 并行查询 `db.like.count({ where: { postId } })`、`db.bookmark.count({ where: { postId } })`；`userId` 非空时再并行查 `db.like.findUnique({ where: { userId_postId: { userId, postId } } })` 与 `db.bookmark.findUnique(...)` 判断存在性；`userId` 为空时 `liked = bookmarked = false`。
- `togglePostLike(userId: string, postId: string): Promise<{ liked: boolean; likeCount: number }>`
  - 与网站端 `toggleLike` 一致：`like.findUnique` 存在则 `delete`（`liked: false`），不存在则 `create`（`liked: true`）；创建时若触发唯一约束冲突（Prisma `P2002`，并发双击）视为已点赞成功，删除时若记录已不存在（`P2025`）视为已取消。最后返回 `db.like.count({ where: { postId } })`。
- `togglePostBookmark(userId: string, postId: string): Promise<{ bookmarked: boolean; bookmarkCount: number }>`：同上，表为 `Bookmark`。
- `getBookmarkedPosts(userId: string, { page, pageSize }): Promise<{ posts: PostListItemSource[]; pagination }>`
  - `where: { userId, post: { published: true } }`，按 `bookmark.createdAt` 倒序，`include.post` 取列表项所需字段（`id/title/slug/excerpt/coverImage/publishedAt/createdAt/readingTime/viewCount`、`author{name,image}`、`tags{tag{id,name,slug,color}}`），映射为 `serializePostSummary` 所需结构（`PostListItemSource`）；并行查 `total`（同样的 where）。不缓存。

### 5.2 `GET /api/v1/posts/[slug]`（修改）

- 路由签名从 `(_request, { params })` 改为 `(request, { params })`。
- 文章存在性校验通过后：`const user = await getApiUser(request)`，与 `getPostViewCount(post.id)` 并行调用 `getPostInteractionState(post.id, user?.id ?? null)`。
- `serializePostDetail` 的 options 增加 `likeCount`、`bookmarkCount`、`liked`、`bookmarked`，响应 `data` 增加同名字段：

```ts
type ApiPostDetail = {
  // ...现有字段不变
  likeCount: number;
  bookmarkCount: number;
  liked: boolean;      // 未登录 / 未点赞为 false
  bookmarked: boolean; // 未登录 / 未收藏为 false
};
```

### 5.3 `POST /api/v1/posts/[slug]/like`

- 需 Bearer：`getApiUser` 为空 → 401。
- slug 经 `parsePostSlug` 校验（无效 → 400 `"无效的文章标识"`）；`db.post.findFirst({ where: { slug, published: true }, select: { id: true } })` 为空 → 404 `"文章不存在"`。
- 调 `togglePostLike(user.id, post.id)`。
- 成功 200：`{ data: { liked: boolean, likeCount: number } }`。
- 意外异常 → 500 `{ error: "操作失败，请稍后重试" }`（记录 `console.error`）。
- 不读取请求体（可为空）。

### 5.4 `POST /api/v1/posts/[slug]/bookmark`

- 同 5.3；成功 200：`{ data: { bookmarked: boolean, bookmarkCount: number } }`。

### 5.5 `GET /api/v1/me/bookmarks`

- 需 Bearer，未登录 → 401。
- 查询参数 `page`、`pageSize` 按现有列表接口规则校验（默认 1 / 10，范围 1–20，非法 → 400）；可复用 `parsePostListQuery`（忽略 `tag` / `search`）或抽出公共分页解析函数。
- 调 `getBookmarkedPosts`，`serializePostSummary`（`baseUrl = NEXT_PUBLIC_APP_URL ?? ""`）序列化，响应：

```json
{
  "data": [/* ApiPostListItem[]，与 GET /api/v1/posts 结构一致 */],
  "pagination": { "page": 1, "pageSize": 10, "total": 3, "totalPages": 1 }
}
```

- 意外异常 → 500 `{ error: "加载失败，请稍后重试" }`。
- `coverImage` / 作者头像经 `serializePostSummary` 的 `normalizeImageUrl` 归一化为同域代理地址。

### 5.6 文档

- 主仓库 `README.md` 的「微信小程序」接口表补充新接口与详情字段；小程序 `README.md` 同步。

## 6. 小程序端（inkstack-miniprogram）

### 6.1 类型与接口层

- `src/types/api.ts`：
  - `ApiPostDetail` 增加 `likeCount`、`bookmarkCount`、`liked`、`bookmarked`。
  - 新增 `ApiLikeResult = { liked: boolean; likeCount: number }`、`ApiBookmarkResult = { bookmarked: boolean; bookmarkCount: number }`。
- `src/services/api.ts`（复用 `requestJson`，自动带 Bearer Token）：
  - `toggleLike(slug: string, baseUrl?: string): Promise<ApiLikeResult>` → `POST /api/v1/posts/${encodeURIComponent(slug)}/like`，校验 `liked` 为 boolean、`likeCount` 为 number，否则抛 `malformedPayload()`。
  - `toggleBookmark(slug: string, baseUrl?: string): Promise<ApiBookmarkResult>` → `POST /api/v1/posts/${encodeURIComponent(slug)}/bookmark`，校验 `bookmarked` 为 boolean、`bookmarkCount` 为 number。
  - `fetchMyBookmarks(params: { page?: number; pageSize?: number } = {}, baseUrl?: string): Promise<{ items: ApiPostListItem[]; pagination: ApiPagination }>` → `GET /api/v1/me/bookmarks`，响应校验同 `fetchPosts`。
- `src/services/request.ts` 无需改动（`requestJson` 的 `body` 传 `undefined` 即可）。

### 6.2 文章详情页操作栏

`src/pages/post/index.tsx` + `index.scss`：

- 页面底部固定操作栏（`position: fixed; bottom: 0`，适配 `env(safe-area-inset-bottom)`；文章内容底部留出与操作栏等高的内边距，避免最后内容被遮挡）：

```
┌────────────────────────────────┐
│    ♡ 点赞 12       ☆ 收藏 3     │
└────────────────────────────────┘
```

- 状态：`liked` / `bookmarked` / `likeCount` / `bookmarkCount` 初始化自详情接口返回；已点赞 / 已收藏用实心图标与选中色（点赞红、收藏琥珀色，与网站端一致），未选中用空心。
- 点击流程（乐观更新，与网站端按钮一致）：
  1. 未登录（`getStoredToken()` 为空）→ `Taro.showModal({ content: "登录后才能点赞" / "登录后才能收藏" })`，确认后 `Taro.switchTab({ url: "/pages/mine/index" })`，不切换本地状态。
  2. 已登录 → 立即切换本地 `liked` / `bookmarked` 并 ±1 计数，调 `toggleLike(slug)` / `toggleBookmark(slug)`，成功后以接口返回的状态与计数为准。
  3. 失败回滚到操作前的状态与计数；`ApiError.status === 401` 时清除本地 token 并提示「登录已失效，请重新登录」（参照「我的」页 `handleAuthFailure`），其他错误 `Taro.showToast` 显示 `ApiError.message`。
  4. 请求进行中忽略同一按钮的重复点击（busy 标记或禁用态）。
- 详情加载中 / 404 / 加载失败时不显示操作栏（沿用现有页面状态处理）。

### 6.3 「我的收藏」

- `src/app.config.ts` 注册页面 `pages/bookmarks/index`（非 tab）。
- 「我的」页（`src/pages/mine/index.tsx`）：已登录态在菜单卡片增加一行「我的收藏」（文案 + `›` 箭头），点击 `Taro.navigateTo({ url: "/pages/bookmarks/index" })`；未登录态不显示该入口。
- 新页面 `src/pages/bookmarks/index.tsx` + `index.config.ts`（标题「我的收藏」，`enablePullDownRefresh: true`）+ `index.scss`：
  - 进入页面无 token → 显示「登录后查看收藏」空状态 + 「去登录」按钮（`Taro.switchTab` 到「我的」）。
  - 有 token → 调 `fetchMyBookmarks` 分页加载；列表项复用 `PostCard`；支持下拉刷新、触底加载、失败重试、加载中 / 没有更多了（与 `pages/posts/index.tsx` 一致）。
  - 空列表提示「还没有收藏的文章」。
  - 接口 401 → 清除 token 并切到未登录空状态；其他错误 toast / 状态提示。
- 列表 hook：将 `usePostList` 的分页逻辑泛化为可注入的取数函数（或新增 `useBookmarkList` 复用同样模式），现有调用方行为不变。返回列表页时是否自动刷新（`useDidShow`）由实现者决定。

### 6.4 小程序测试

- `src/services/api.test.ts` 增加 `toggleLike` / `toggleBookmark` / `fetchMyBookmarks` 的成功、路径编码、异常返回格式用例。
- 列表 hook 改造后保持现有 `usePostList.test.ts` 通过。

## 7. 验证

主仓库：

- `npm test`：新增数据封装、详情接口互动字段（登录 / 未登录 / 无效 token 按未登录）、点赞 / 收藏切换接口（401 / 400 / 404 / 成功 / 并发冲突 P2002·P2025 / 500）、我的收藏接口（401 / 分页参数非法 / 只返回已发布文章 / 空列表）单测。
- `npx tsc --noEmit`、`npm run build` 通过。
- curl 冒烟：无 token 调 toggle → 401；无效 slug → 400；不存在文章 → 404；带有效 token 连续两次调 like：第一次 `liked: true`、第二次 `liked: false`，`likeCount` 同步变化；`GET /api/v1/posts/[slug]` 带 token 返回 `liked: true`，不带 token 返回 `liked: false` 且 `likeCount` 一致；`GET /api/v1/me/bookmarks` 返回刚收藏的文章；未发布文章不会出现在收藏列表。

小程序：

- `npm test`、`npm run build:weapp`、`npm run smoke:runtime` 通过。
- 微信开发者工具人工验证：未登录点赞弹窗 → 去登录到「我的」tab；登录后点赞 / 收藏状态切换且数字变化，退出重进详情保持；取消点赞 / 收藏恢复；接口报错时状态回滚并 toast；「我的」→「我的收藏」分页、下拉刷新、空状态、点击进入文章；收藏后去详情取消，回列表刷新消失；清掉 token 后点互动按钮弹登录引导。

## 8. 留给实现者的决定

- 数据访问函数放在新文件 `src/lib/api/interactions.ts` 还是并入现有模块；分页参数解析是否抽公共函数。
- P2002 / P2025 并发冲突的具体处理代码与日志文案。
- 操作栏图标用字符（♡ / ♥ / ☆ / ★）还是图片资源；间距、颜色与安全区样式细节。
- 列表 hook 泛化方式（扩展 `usePostList` 支持 fetcher 参数 vs 新增 `useBookmarkList`）。
- 收藏列表从详情页返回时是否自动刷新（`useDidShow` 或事件）。
- 弹窗标题、toast 文案与加载态样式细节。
