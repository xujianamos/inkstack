"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createPost, updatePost } from "@/app/actions/post";
import { uploadCoverImage } from "@/app/actions/upload";
import { generateExcerpt } from "@/app/actions/ai";
import {
  buildGradientCover,
  gradientCss,
  randomGradientColors,
} from "@/lib/cover";
import type { GradientColors } from "@/lib/cover";
import { initialPostFormValues } from "./postFormState";

export type PostFormTag = {
  id: string;
  name: string;
  color: string;
};

export type PostFormPost = {
  id: string;
  title: string;
  content: string;
  excerpt: string;
  coverImage: string;
  published: boolean;
  featured: boolean;
  tagIds: string[];
};

interface PostFormProps {
  tags: PostFormTag[];
  post?: PostFormPost | null;
  defaultGradient?: GradientColors;
}

export function PostForm({ tags, post, defaultGradient }: PostFormProps) {
  const router = useRouter();

  const [initialValues] = useState(() =>
    initialPostFormValues(post, defaultGradient),
  );
  const [title, setTitle] = useState(initialValues.title);
  const [content, setContent] = useState(initialValues.content);
  const [excerpt, setExcerpt] = useState(initialValues.excerpt);
  const [gradientColors, setGradientColors] = useState(
    initialValues.gradientColors,
  );
  const [coverImage, setCoverImage] = useState(initialValues.coverImage);
  const [tagIds, setTagIds] = useState<string[]>(initialValues.tagIds);
  const [published, setPublished] = useState(initialValues.published);
  const [featured, setFeatured] = useState(initialValues.featured);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const coverFileInputRef = useRef<HTMLInputElement>(null);
  const mdFileInputRef = useRef<HTMLInputElement>(null);

  // 新建文章保存成功后把表单恢复为空白初始值：
  // 开启 cacheComponents 后，Next.js 通过 Activity 在导航间保留页面状态，
  // 不重置的话再次进入新建页面会残留上一篇文章的内容。
  const resetForm = () => {
    const fresh = initialPostFormValues(null, initialValues.gradientColors);
    setTitle(fresh.title);
    setContent(fresh.content);
    setExcerpt(fresh.excerpt);
    setGradientColors(fresh.gradientColors);
    setCoverImage(fresh.coverImage);
    setTagIds(fresh.tagIds);
    setPublished(fresh.published);
    setFeatured(fresh.featured);
    setError(null);
    setCoverError(null);
  };

  const toggleTag = (tagId: string) => {
    setTagIds((prev) =>
      prev.includes(tagId)
        ? prev.filter((id) => id !== tagId)
        : [...prev, tagId],
    );
  };

  const handleGenerateExcerpt = async () => {
    setError(null);

    if (!content.trim()) {
      setError("请先填写文章内容,再生成摘要");
      return;
    }

    setGenerating(true);
    try {
      const generated = await generateExcerpt(content);
      setExcerpt(generated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成摘要失败,请稍后重试");
    } finally {
      setGenerating(false);
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // 清空文件选择，便于重复选择同一张图片
    e.target.value = "";
    if (!file) return;

    setCoverError(null);

    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
      setCoverError("仅支持 JPG、PNG、WebP、GIF 格式的图片");
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setCoverError("图片大小不能超过 4MB");
      return;
    }

    setUploadingCover(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const result = await uploadCoverImage(formData);
      if (!result.success) {
        setCoverError(result.error);
        return;
      }
      setCoverImage(result.url);
    } catch (err) {
      console.error(err);
      setCoverError("封面上传失败,请稍后重试");
    } finally {
      setUploadingCover(false);
    }
  };

  const applyGradient = (colors: { from: string; to: string }) => {
    setGradientColors(colors);
    setCoverImage(buildGradientCover(colors));
  };

  const handleRandomGradient = () => {
    applyGradient(randomGradientColors());
  };

  const handleImportMarkdown = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    if (file.size > 2 * 1024 * 1024) {
      setError("Markdown 文件不能超过 2MB");
      return;
    }
    if (content.trim() && !window.confirm("导入会覆盖当前正文内容，确定继续吗？")) {
      return;
    }
    try {
      const text = await file.text();
      if (!text.trim()) {
        setError("文件内容为空");
        return;
      }
      setContent(text);
    } catch (err) {
      console.error(err);
      setError("读取文件失败，请重试");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const input = {
        title,
        content,
        excerpt,
        coverImage,
        tagIds,
        published,
        featured,
      };

      const result = post
        ? await updatePost(post.id, input)
        : await createPost(input);

      if (!result.success) {
        setError(result.error || "保存失败,请稍后重试");
        return;
      }

      if (!post) {
        resetForm();
      }

      router.push("/admin/posts");
      router.refresh();
    } catch (err) {
      console.error(err);
      setError("保存失败,请稍后重试");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}

      {/* 标题 */}
      <div>
        <label htmlFor="post-title" className="mb-2 block text-sm font-medium">
          标题
        </label>
        <input
          id="post-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          maxLength={200}
          placeholder="输入文章标题"
          className="w-full rounded-lg border border-gray-300 px-4 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        />
      </div>

      {/* 摘要 */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <label htmlFor="post-excerpt" className="text-sm font-medium">
            摘要
          </label>
          <button
            type="button"
            onClick={handleGenerateExcerpt}
            disabled={generating}
            className="text-sm text-blue-600 hover:underline disabled:opacity-50"
          >
            {generating ? "AI 生成中..." : "✨ AI 生成摘要"}
          </button>
        </div>
        <textarea
          id="post-excerpt"
          value={excerpt}
          onChange={(e) => setExcerpt(e.target.value)}
          rows={3}
          maxLength={500}
          placeholder="留空则自动生成(AI 不可用时截取正文前 150 字)"
          className="w-full rounded-lg border border-gray-300 px-4 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        />
      </div>

      {/* 封面图 */}
      <div>
        <label htmlFor="post-cover" className="mb-2 block text-sm font-medium">
          封面图
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={coverFileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            onChange={handleCoverUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => coverFileInputRef.current?.click()}
            disabled={uploadingCover}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {uploadingCover ? "上传中..." : "上传图片封面"}
          </button>
          {coverImage && !uploadingCover && (
            <button
              type="button"
              onClick={() => {
                setCoverImage("");
                setCoverError(null);
              }}
              className="rounded-lg border border-red-200 px-4 py-2 text-sm text-red-600 hover:bg-red-50"
            >
              移除封面
            </button>
          )}
          <span className="text-xs text-gray-400">
            支持 JPG / PNG / WebP / GIF，大小不超过 4MB
          </span>
        </div>

        {coverError && (
          <p role="alert" className="mt-2 text-sm text-red-600">
            {coverError}
          </p>
        )}

        {coverImage && (
          <div className="mt-3 overflow-hidden rounded-lg border border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-gray-900/40">
            {gradientCss(coverImage) ? (
              <div
                className="h-40 w-full max-w-md"
                style={{ background: gradientCss(coverImage) ?? undefined }}
              />
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={coverImage}
                alt="封面预览"
                className="h-40 w-full max-w-md object-cover"
              />
            )}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleRandomGradient}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            🎲 随机渐变
          </button>
          <label className="flex items-center gap-2 text-sm text-gray-600">
            起始色
            <input
              type="color"
              value={gradientColors.from}
              onChange={(e) => applyGradient({ ...gradientColors, from: e.target.value })}
              className="h-8 w-12 cursor-pointer rounded border border-gray-300"
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-600">
            结束色
            <input
              type="color"
              value={gradientColors.to}
              onChange={(e) => applyGradient({ ...gradientColors, to: e.target.value })}
              className="h-8 w-12 cursor-pointer rounded border border-gray-300"
            />
          </label>
          <span className="text-xs text-gray-400">渐变封面无需上传图片</span>
        </div>

        <input
          id="post-cover"
          type="text"
          value={coverImage}
          onChange={(e) => setCoverImage(e.target.value)}
          placeholder="渐变封面或图片 URL（上传后自动填入；留空使用站点默认封面）"
          className="mt-3 w-full rounded-lg border border-gray-300 px-4 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        />
      </div>

      {/* 标签 */}
      <fieldset>
        <legend className="mb-2 text-sm font-medium">标签（可选）</legend>
        <div className="flex flex-wrap gap-2">
          {tags.map((tag) => {
            const selected = tagIds.includes(tag.id);
            return (
              <label
                key={tag.id}
                className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors ${
                  selected
                    ? "border-blue-500 bg-blue-50 text-blue-700"
                    : "border-gray-300 text-gray-600 hover:bg-gray-50"
                }`}
              >
                <input
                  type="checkbox"
                  checked={selected}
                  onChange={() => toggleTag(tag.id)}
                  className="sr-only"
                />
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: tag.color }}
                />
                {tag.name}
              </label>
            );
          })}
        </div>
        {tags.length === 0 && (
          <p className="mt-2 text-sm text-amber-600">
            还没有标签，可先到{" "}
            <Link href="/admin/tags" className="underline hover:text-amber-700">
              标签管理
            </Link>{" "}
            创建（标签为可选项）。
          </p>
        )}
      </fieldset>

      {/* 正文 */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <label htmlFor="post-content" className="text-sm font-medium">
            正文（Markdown，至少 100 字符）
          </label>
          <div className="flex items-center gap-3">
            <input
              ref={mdFileInputRef}
              type="file"
              accept=".md,.markdown,text/markdown,text/plain"
              onChange={handleImportMarkdown}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => mdFileInputRef.current?.click()}
              className="text-sm text-blue-600 hover:underline"
            >
              导入 .md 文件
            </button>
          </div>
        </div>
        <textarea
          id="post-content"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          required
          rows={20}
          placeholder="使用 Markdown 编写文章内容..."
          className="w-full rounded-lg border border-gray-300 px-4 py-3 font-mono text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        />
      </div>

      {/* 状态 */}
      <div className="flex flex-wrap items-center gap-6">
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={published}
            onChange={(e) => setPublished(e.target.checked)}
            className="h-4 w-4"
          />
          发布文章
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={featured}
            onChange={(e) => setFeatured(e.target.checked)}
            className="h-4 w-4"
          />
          设为精选
        </label>
      </div>

      {/* 操作 */}
      <div className="flex items-center gap-3 border-t pt-6">
        <button
          type="submit"
          disabled={loading}
          className="rounded-lg bg-gray-900 px-6 py-2.5 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50"
        >
          {loading ? "保存中..." : post ? "保存修改" : "创建文章"}
        </button>
        <Link
          href="/admin"
          className="rounded-lg border border-gray-300 px-6 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          取消
        </Link>
      </div>
    </form>
  );
}
