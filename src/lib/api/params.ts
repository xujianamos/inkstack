import { z } from "zod";

export type PaginationQuery = {
  page: number;
  pageSize: number;
};

export type PostListQuery = PaginationQuery & {
  tag?: string;
  search?: string;
  sort?: "latest" | "hot";
  featured?: boolean;
};

export type ParseResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

const intStringSchema = z.string().regex(/^\d+$/);
const tagSchema = z.string().regex(/^[a-z0-9-]{1,50}$/);
const searchSchema = z.string().max(100);

export function parsePaginationQuery(
  params: URLSearchParams,
): ParseResult<PaginationQuery> {
  const rawPage = params.get("page")?.trim() ?? "";
  let page = 1;
  if (rawPage !== "") {
    if (!intStringSchema.safeParse(rawPage).success) {
      return { ok: false, error: "page 参数无效" };
    }
    page = Number(rawPage);
    if (!Number.isSafeInteger(page) || page < 1) {
      return { ok: false, error: "page 参数无效" };
    }
  }

  const rawPageSize = params.get("pageSize")?.trim() ?? "";
  let pageSize = 10;
  if (rawPageSize !== "") {
    if (!intStringSchema.safeParse(rawPageSize).success) {
      return { ok: false, error: "pageSize 取值范围为 1–20" };
    }
    pageSize = Number(rawPageSize);
    if (pageSize < 1 || pageSize > 20) {
      return { ok: false, error: "pageSize 取值范围为 1–20" };
    }
  }

  return { ok: true, data: { page, pageSize } };
}

export function parsePostListQuery(
  params: URLSearchParams,
): ParseResult<PostListQuery> {
  const paged = parsePaginationQuery(params);
  if (!paged.ok) return paged;

  const data: PostListQuery = { ...paged.data };

  const rawTag = params.get("tag")?.trim() ?? "";
  if (rawTag !== "") {
    if (!tagSchema.safeParse(rawTag).success) {
      return { ok: false, error: "tag 参数无效" };
    }
    data.tag = rawTag;
  }

  const rawSearch = params.get("search")?.trim() ?? "";
  if (rawSearch !== "") {
    if (!searchSchema.safeParse(rawSearch).success) {
      return { ok: false, error: "search 长度不能超过 100 个字符" };
    }
    data.search = rawSearch;
  }

  const rawSort = params.get("sort")?.trim() ?? "";
  if (rawSort !== "") {
    if (rawSort !== "latest" && rawSort !== "hot") {
      return { ok: false, error: "sort 参数无效" };
    }
    data.sort = rawSort;
  }

  const rawFeatured = params.get("featured")?.trim() ?? "";
  if (rawFeatured !== "") {
    if (rawFeatured !== "true" && rawFeatured !== "false") {
      return { ok: false, error: "featured 参数无效" };
    }
    data.featured = rawFeatured === "true";
  }

  return { ok: true, data };
}

export function parseRelatedLimit(params: URLSearchParams): ParseResult<number> {
  const rawLimit = params.get("limit")?.trim() ?? "";
  let limit = 5;
  if (rawLimit !== "") {
    if (!intStringSchema.safeParse(rawLimit).success) {
      return { ok: false, error: "limit 参数无效" };
    }
    limit = Number(rawLimit);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10) {
      return { ok: false, error: "limit 参数无效" };
    }
  }
  return { ok: true, data: limit };
}

export function parseAuthorId(id: string): ParseResult<string> {
  const trimmed = id.trim();
  if (trimmed === "" || trimmed.length > 100) {
    return { ok: false, error: "无效的作者标识" };
  }
  return { ok: true, data: trimmed };
}

export function parsePostSlug(slug: string): ParseResult<string> {
  const trimmed = slug.trim();
  if (trimmed === "" || trimmed.length > 200) {
    return { ok: false, error: "无效的文章标识" };
  }
  return { ok: true, data: trimmed };
}
