# 小程序「我的内容」（我的点赞 / 我的评论）设计文档

日期：2026-12-28
项目：fullstack-blog（主仓库，Next.js + Prisma + Auth.js）+ inkstack-miniprogram（小程序独立仓库，Taro）

## 1. 背景与意图

小程序已有微信登录、点赞 / 收藏、评论与回复，以及「我的收藏」列表。本次补齐「我的内容」：登录用户可以在「我的」页查看自己点赞过的文章和自己发表的评论，并在「我的评论」里删除自己的评论。点赞列表需要按点赞时间倒序，而 `Like` 表目前没有时间字段，因此新增一个向后兼容的 `createdAt` 字段。

## 2. 范围

### 目标

- 主仓库：
  - `Like` 模型新增 `createdAt DateTime @default(now())`（新迁移，向后兼容，已有记录回填为迁移时间）
  - 新增 `GET /api/v1/me/likes?page=&pageSize=`（需 Bearer）：我点赞过的已发布文章，按点赞时间倒序，返回结构与 `/api/v1/me/bookmarks` 相同（`ApiPostListItem[]` + `pagination`）
  - 新增 `GET /api/v1/me/comments?page=&pageSize=`（需 Bearer）：我发表的、已通过审核且文章仍已发布的评论，按评论时间倒序，返回 `ApiMyComment[]` + `pagination`
  - README 更新与单测
- 小程序：
  - 新增「我的点赞」页面（复用 `PostCard`，分页 / 下拉刷新 / 空状态 / 未登录引导 / 401 处理）
  - 新增「我的评论」页面（评论列表：文章标题、正文、时间、删除自己的评论、点击进入文章详情；分页 / 下拉刷新 / 空状态 / 未登录引导 / 401 处理）
  - 「我的」页菜单新增「我的点赞」「我的评论」入口；页面注册到 `app.config.ts`
  - 接口层（`fetchMyLikes` / `fetchMyComments`）、类型、测试与 README

### 非目标

- 不做他人主页 / 用户主页（属于模块 C 作者主页）
- 不做「我的点赞」列表内取消点赞（需要时进入文章详情页操作）；「我的评论」列表支持删除
- 不做评论的编辑、回复上下文展示（不显示「回复 @某某」）
- 不改网站端任何页面与 Server Action
- 不做收藏 / 点赞 / 评论的导出、搜索或筛选

### 反目标

- 不让已有 `Like` 记录丢失或迁移失败（`createdAt` 必须带默认值）
- 不把用户内容放进 `"use cache"`；Route Handler 不调用 `updateTag`
- 不暴露他人数据：两个接口只返回 `getApiUser` 当前用户自己的数据

## 3. 约束与前提

1. **数据库迁移**：`Like` 增加 `createdAt DateTime @default(now())`；迁移名建议 `add_like_created_at`。`Bookmark` 已有 `createdAt` 不动。用 `npx prisma migrate dev --name add_like_created_at` 生成并提交迁移文件。
2. **鉴权**：两个接口都需要 Bearer（`getApiUser` → 无则 401 `{ error: "请先登录" }`）。
3. **分页**：复用 `parsePaginationQuery`（默认 `page=1`、`pageSize=10`，范围 1–20，非法 → 400，文案沿用 `"page 参数无效"` / `"pageSize 取值范围为 1–20"`）。
4. **响应约定**：成功 `{ data, pagination }`；失败 `{ error }`；图片地址经 `serializePostSummary` 的 `normalizeImageUrl` 归一化为同域代理。
5. **我的点赞**：查询当前用户的 `Like` 中关联文章 `published: true` 的记录，按 `like.createdAt` 倒序；返回项与文章列表一致（`ApiPostListItem`），由 `serializePostSummary` 序列化。
6. **我的评论**：只返回当前用户 `approved: true` 且所属文章 `published: true` 的评论（与公开可见性一致），按评论 `createdAt` 倒序；返回项：
   ```ts
   export type ApiMyComment = {
     id: string;
     content: string;
     createdAt: string;
     parentId: string | null;
     post: { slug: string; title: string };
   };
   ```
   不返回作者信息、`postId`、`approved`。意外异常统一 500 `{ error: "加载失败，请稍后重试" }`。
7. **小程序端**：
   - 两个新页面均为普通页面（非 tab），未登录显示「登录后查看…」+「去登录」按钮（`Taro.switchTab({ url: "/pages/mine/index" })`）。
   - 接口 401 时 `clearStoredToken()` 并回到未登录空状态，提示「登录已失效，请重新登录」。
   - 「我的评论」删除复用已有 `deleteComment(id)`（`DELETE /api/v1/comments/[id]`），二次确认后从列表移除；401 按上一条处理，其它错误 toast `ApiError.message`。
8. **缓存**：两个接口实时查询，不缓存。

## 4. 方案取舍

- **给 `Like` 加 `createdAt` 迁移（已选，先前已确认）**：按点赞时间倒序最符合直觉，迁移带默认值向后兼容。未选按文章发布时间排序（不改表但顺序不符合「我的点赞」预期）。
- **我的评论只展示已通过且文章已发布的评论（已选）**：与用户在文章页实际看到的内容一致，避免出现「在我的评论能看到但文章里看不到」的困惑。未选展示被隐藏评论并加标记（需要额外状态字段与 UI）。
- **「我的评论」列表项支持删除（已选）**：复用现有删除接口，二步确认，删除后本地移除；未选跳转到文章页才能删除（体验差）。
- **「我的点赞」列表不支持直接取消点赞（已选）**：保持列表只读，点进文章详情操作（与收藏列表一致的取舍）。
- **两个列表页结构与「我的收藏」保持一致（已选）**：复用 `PostCard`、`usePostList`（点赞列表）与同样的状态处理；评论列表因条目结构不同单独渲染。

## 5. 主仓库：数据模型、查询与接口

### 5.1 数据模型

```prisma
model Like {
  userId    String
  postId    String
  createdAt DateTime @default(now())

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
  post Post @relation(fields: [postId], references: [id], onDelete: Cascade)

  @@id([userId, postId])
  @@map("likes")
}
```

- 迁移文件：`prisma/migrations/<timestamp>_add_like_created_at/migration.sql`，内容为给 `likes` 表增加带默认值的非空 `createdAt` 列（`ALTER TABLE "likes" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;`）。
- 运行 `npx prisma migrate dev --name add_like_created_at` 生成迁移并应用到本地库（同时执行 `prisma generate` 更新客户端类型）；若本地迁移命令不可用（如需 shadow database 权限），改为手写迁移文件后执行 `npx prisma migrate deploy && npx prisma generate`。

### 5.2 数据访问与序列化

- `src/lib/api/interactions.ts`（或新的 `src/lib/api/my-content.ts`，由实现者决定；推荐放 `interactions.ts` 旁或在其中新增）：
  - `getLikedPosts(userId: string, { page, pageSize }): Promise<{ posts: PostListItemSource[]; pagination: { page; pageSize; total; totalPages } }>`
    - `where: { userId, post: { published: true } }`，`orderBy: { createdAt: "desc" }`，`skip = (page - 1) * pageSize`，`take = pageSize`，`include.post` 取列表项所需字段（`id/title/slug/excerpt/coverImage/publishedAt/createdAt/readingTime/viewCount`、`author{name,image}`、`tags{tag{id,name,slug,color}}`）；并行 `db.like.count({ where })`；映射为 `PostListItemSource[]`（与 `getBookmarkedPosts` 相同的映射方式）。不缓存。
  - `getMyComments(userId: string, { page, pageSize }): Promise<{ comments: MyCommentRecord[]; pagination }>`
    - `where: { authorId: userId, approved: true, post: { published: true } }`，`orderBy: { createdAt: "desc" }`，`select: { id, content, createdAt, parentId, post: { select: { slug: true, title: true } } }`；并行 `db.comment.count({ where })`。
    - `MyCommentRecord = { id: string; content: string; createdAt: Date; parentId: string | null; post: { slug: string; title: string } }`。
- `src/lib/api/serialize.ts`：
  - `export type ApiMyComment = { id: string; content: string; createdAt: string; parentId: string | null; post: { slug: string; title: string } }`
  - `export function serializeMyComment(comment: MyCommentRecord, _options?: { baseUrl: string }): ApiMyComment`（无图片字段；`createdAt` 转 ISO）。

### 5.3 `GET /api/v1/me/likes`

- 需 Bearer（401）；分页校验（400）。
- `getLikedPosts(user.id, parsed.data)` → `data: posts.map((post) => serializePostSummary(post, { baseUrl }))`，`pagination`。
- 成功 200 `{ data, pagination }`；意外异常 500 `{ error: "加载失败，请稍后重试" }`。

### 5.4 `GET /api/v1/me/comments`

- 需 Bearer（401）；分页校验（400）。
- `getMyComments(user.id, parsed.data)` → `data: comments.map((comment) => serializeMyComment(comment, { baseUrl }))`，`pagination`。
- 成功 200 `{ data, pagination }`；意外异常 500 `{ error: "加载失败，请稍后重试" }`。

### 5.5 文档

- 主仓库 `README.md` 接口表追加两个接口说明。

## 6. 小程序端（inkstack-miniprogram）

### 6.1 类型与接口层

- `src/types/api.ts`：新增
  ```ts
  export type ApiMyComment = {
    id: string;
    content: string;
    createdAt: string;
    parentId: string | null;
    post: { slug: string; title: string };
  };
  ```
- `src/services/api.ts`：
  - `fetchMyLikes(params: { page?: number; pageSize?: number } = {}, baseUrl?: string): Promise<{ items: ApiPostListItem[]; pagination: ApiPagination }>` → `GET /api/v1/me/likes`，响应校验与 `fetchPosts` / `fetchMyBookmarks` 相同。
  - `fetchMyComments(params: { page?: number; pageSize?: number } = {}, baseUrl?: string): Promise<{ items: ApiMyComment[]; pagination: ApiPagination }>` → `GET /api/v1/me/comments`；校验 `data` 为数组，每项含 string `id/content/createdAt`、`parentId` 为 string 或 null、`post` 对象含 string `slug/title`，否则抛 `malformedPayload()`。

### 6.2 「我的点赞」页面

- `src/pages/likes/index.tsx` + `index.config.ts`（标题「我的点赞」，`enablePullDownRefresh: true`）+ `index.scss`。
- 结构参照 `src/pages/bookmarks/index.tsx`：外层 `loggedIn` 状态（初始 `getStoredToken() !== null`）；未登录显示「登录后查看点赞」+「去登录」；已登录用 `usePostList({}, fetchMyLikes)` 渲染 `PostCard` 列表（初始加载中 / 错误+重试 / 空列表「还没有点赞的文章」/ 下拉刷新 / 触底加载 / 没有更多了）；`errorStatus === 401` 时 `clearStoredToken()` + 切回未登录 + toast「登录已失效，请重新登录」。
- 样式参照 `bookmarks/index.scss`（类名前缀 `likes-`）。

### 6.3 「我的评论」页面

- `src/pages/comments/index.tsx` + `index.config.ts`（标题「我的评论」，`enablePullDownRefresh: true`）+ `index.scss`。
- 数据加载：新 hook 或在页面内用 `usePostList` 同款分页逻辑（`fetchMyComments`，Page 结构为 `{ items: ApiMyComment[]; pagination }`；实现者可选：泛化 `usePostList` 的 item 类型 / 新增 `useMyCommentList` / 页面内实现）；要求支持下拉刷新、触底加载、失败重试、加载中、没有更多了。
- 未登录 → 「登录后查看评论」+「去登录」（`switchTab` 到「我的」）；401 → 清除 token、切回未登录、toast「登录已失效，请重新登录」。
- 列表项：文章标题、评论正文（`<Text>`，`white-space: pre-wrap`）、时间 `formatDate(createdAt)`；点击条目进入文章详情 `Taro.navigateTo({ url: \`/pages/post/index?slug=${encodeURIComponent(post.slug)}\` })`；每条有「删除」按钮：`Taro.showModal({ title: "删除评论", content: "确定删除这条评论吗？", confirmColor: "#ef4444" })`，确认后调 `deleteComment(id)`，成功从列表移除并 toast「评论已删除」；401 按上方处理；其它错误 toast `ApiError.message`。
- 空列表显示「还没有评论」。

### 6.4 「我的」页入口与页面注册

- `src/pages/mine/index.tsx`：已登录菜单卡片中，在「我的收藏」之后依次增加「我的点赞」（`/pages/likes/index`）与「我的评论」（`/pages/comments/index`）两行，样式沿用 `mine-menu-row` / `mine-menu-text` / `mine-menu-arrow`。
- `src/app.config.ts`：`pages` 增加 `"pages/likes/index"`、`"pages/comments/index"`。

### 6.5 文档与测试

- `src/services/api.test.ts` 增加 `fetchMyLikes` / `fetchMyComments` 的成功、分页参数、异常返回格式用例。
- 小程序 `README.md` 补充「我的点赞」「我的评论」说明。

## 7. 验证

主仓库：

- `npm test`：新增 `getLikedPosts`（只返回已发布文章、按 `like.createdAt` 倒序、分页、映射字段）、`getMyComments`（过滤 `approved: true` 与 `post.published: true`、倒序、字段）、`serializeMyComment`、两个路由（401 / 400 分页 / 200 / 500）单测；`npx tsc --noEmit`、`npm run build` 通过。
- `npx prisma migrate status` 显示迁移已应用。
- curl 冒烟：无 token → 401；点赞两篇文章后 `GET /api/v1/me/likes` 按点赞时间倒序返回（解除点赞后消失）；发表评论后 `GET /api/v1/me/comments` 返回自己的评论与文章 slug/title；隐藏评论（后台设为不通过）后不出现在我的评论；分页 `pageSize=21` → 400。

小程序：

- `npm test`、`npm run build:weapp`、`npm run smoke:runtime` 通过。
- 微信开发者工具人工验证：「我的」页出现「我的点赞」「我的评论」入口；未登录进入显示登录引导；登录后我的点赞按最近点赞排序、下拉刷新 / 翻页 / 空状态 / 点击进入文章；我的评论显示文章标题、正文、时间，点击进入文章，删除二次确认后消失；清掉 token 后进入页面回到未登录态；401 提示并回到未登录态。

## 8. 留给实现者的决定

- 数据访问函数放 `src/lib/api/interactions.ts` 还是新文件；是否抽公共的「分页 + 映射 PostListItemSource」辅助。
- 「我的评论」页面的分页实现方式（泛化 `usePostList` / 新 hook / 页面内实现）。
- 「我的评论」列表项样式、删除按钮位置、标题截断方式。
- 迁移命令不可用时的替代方式（手写 SQL 迁移文件）。
- README 文案措辞。
