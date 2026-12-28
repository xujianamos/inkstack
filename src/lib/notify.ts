import { db } from "@/lib/db";
import { sendSubscribeMessage } from "@/lib/wechat";
import type { SubscribeMessageData } from "@/lib/wechat";

function truncate(value: string, max = 20): string {
  const chars = Array.from(value);
  if (chars.length <= max) return value;
  return `${chars.slice(0, max - 1).join("")}…`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function formatDateTime(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function buildReplyTemplateData(
  title: string,
  content: string,
  now: Date,
): SubscribeMessageData {
  return {
    thing2: { value: truncate(title) },
    thing3: { value: truncate(content) },
    time1: { value: formatDateTime(now) },
  };
}

export async function notifyCommentReply(input: {
  parentId: string;
  replierId: string;
  postId: string;
  slug: string;
  content: string;
}): Promise<void> {
  try {
    const templateId = (
      process.env.WECHAT_SUBSCRIBE_TEMPLATE_REPLY ?? ""
    ).trim();
    if (!templateId) return;

    const parent = await db.comment.findUnique({
      where: { id: input.parentId },
      select: { authorId: true, author: { select: { wechatOpenId: true } } },
    });
    if (!parent) return;
    if (parent.authorId === input.replierId) return;
    const openid = parent.author.wechatOpenId;
    if (!openid) return;

    const post = await db.post.findUnique({
      where: { id: input.postId },
      select: { title: true },
    });
    if (!post) return;

    const result = await sendSubscribeMessage({
      openid,
      templateId,
      page: `pages/post/index?slug=${encodeURIComponent(input.slug)}`,
      data: buildReplyTemplateData(post.title, input.content, new Date()),
    });
    if (!result.ok) {
      console.error("Failed to send subscribe message:", result.error);
    }
  } catch (error) {
    console.error("Failed to notify comment reply:", error);
  }
}
