// components/MDXRenderer.tsx
import { MDXRemote } from "next-mdx-remote/rsc";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeSlug from "rehype-slug";
import { CodeBlock } from "./CodeBlock";
import { Callout } from "./Callout";

interface MDXRendererProps {
  content: string;
}

/**
 * MDX 内容渲染器
 *
 * 工作流程:
 * 1. MDXRemote: 将 Markdown/MDX 字符串编译并在服务端渲染为 HTML
 * 2. components: 自定义组件映射表
 *
 * @param content - Markdown 内容
 */
export async function MDXRenderer({ content }: MDXRendererProps) {
  return (
    <article className="prose prose-lg max-w-none dark:prose-invert prose-headings:relative">
      <MDXRemote
        source={content}
        options={{
          mdxOptions: {
            rehypePlugins: [
              rehypeSlug, // 先生成 slug
              [
                rehypeAutolinkHeadings,
                {
                  behavior: "wrap", // 将整个标题包装为链接
                  properties: {
                    className: ["anchor-link"],
                  },
                },
              ],
            ],
          },
        }}
        components={{
          // 自定义代码块渲染
          pre: CodeBlock,
          // 自定义提示框
          Callout,
          // 可以添加更多自定义组件
          img: CustomImage,
          a: CustomLink,
        }}
      />
    </article>
  );
}

/**
 * 自定义图片组件(懒加载)
 */
function CustomImage(props: React.ImgHTMLAttributes<HTMLImageElement>) {
  return (
    <img
      {...props}
      loading="lazy" // 懒加载
      className="rounded-lg shadow-md"
    />
  );
}

/**
 * 自定义链接组件(外部链接新窗口打开)
 */
function CustomLink(props: React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  const href = props.href;
  const isExternal = href?.startsWith("http");

  return (
    <a
      {...props}
      {...(isExternal && {
        target: "_blank",
        rel: "noopener noreferrer",
      })}
      className="text-blue-600 hover:underline"
    />
  );
}
