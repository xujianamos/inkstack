// lib/ai.ts
import OpenAI from "openai";

/**
 * 惰性创建 OpenAI 客户端,避免在未配置 API Key 时于模块加载阶段报错
 */
function getOpenAIClient() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("缺少环境变量 OPENAI_API_KEY,请检查 .env.local");
  }
  return new OpenAI({ apiKey });
}

/**
 * 使用 AI 生成文章摘要
 *
 * @param content - 文章正文
 * @returns 生成的摘要文本
 *
 * 应用场景:
 * - 创建文章时自动生成 excerpt
 * - 批量处理历史文章
 */
export async function generateExcerpt(content: string): Promise<string> {
  // 限制输入长度,避免超出 Token 限制
  const truncatedContent = content.substring(0, 2000);

  const completion = await getOpenAIClient().chat.completions.create({
    model: "gpt-4-turbo",
    temperature: 0.7, // 创造性:0-1,越高越随机
    messages: [
      {
        role: "user",
        content: `请为以下文章内容生成一段简洁的摘要(不超过 200 字)。
要求:
1. 突出核心观点
2. 语言精炼流畅
3. 吸引读者继续阅读

文章内容:
${truncatedContent}`,
      },
    ],
  });

  return completion.choices[0]?.message?.content?.trim() ?? "";
}

/**
 * 智能推荐标签
 *
 * @param title - 文章标题
 * @param content - 文章正文
 * @returns 标签名称数组
 */
export async function suggestTags(
  title: string,
  content: string,
): Promise<string[]> {
  const completion = await getOpenAIClient().chat.completions.create({
    model: "gpt-4-turbo",
    temperature: 0.5, // 更低温度,更稳定
    messages: [
      {
        role: "user",
        content: `基于以下文章标题和内容,推荐 3-5 个相关的技术标签。
要求:
1. 标签应为常见的技术术语
2. 用逗号分隔,不要编号
3. 每个标签不超过 10 个字符

标题: ${title}
内容: ${content.substring(0, 1500)}`,
      },
    ],
  });

  const text = completion.choices[0]?.message?.content ?? "";

  // 解析返回结果
  return text
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 5); // 最多 5 个标签
}

/**
 * 生成文章预计阅读时间
 *
 * @param content - 文章正文
 * @returns 阅读时间(分钟)
 */
export function calculateReadingTime(content: string): number {
  const wordsPerMinute = 300; // 中文阅读速度
  const wordCount = content.length / 2; // 粗略估算中文字数
  return Math.ceil(wordCount / wordsPerMinute);
}
