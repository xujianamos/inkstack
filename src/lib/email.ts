// lib/email.ts
// 邮件发送：配置了 RESEND_API_KEY 时通过 Resend 发送；开发环境未配置时打印到控制台

interface EmailPayload {
  to: string;
  subject: string;
  text: string;
  html: string;
}

async function sendEmail({ to, subject, text, html }: EmailPayload): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM ?? "墨栈 InkStack <onboarding@resend.dev>";

  if (!apiKey) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("缺少环境变量 RESEND_API_KEY,无法发送邮件");
    }
    // 开发环境未配置邮件服务时，将邮件内容打印到控制台，方便本地调试
    console.info(
      `[email] 未配置 RESEND_API_KEY,以下邮件未真实发送:\nTo: ${to}\nSubject: ${subject}\n${text}`,
    );
    return;
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to, subject, text, html }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`发送邮件失败(${response.status}): ${body}`);
  }
}

/**
 * 发送重置密码邮件
 */
export async function sendPasswordResetEmail(
  to: string,
  resetUrl: string,
): Promise<void> {
  const subject = "重置你的墨栈 InkStack密码";
  const text = [
    "你请求了重置密码。请在 1 小时内打开以下链接设置新密码:",
    resetUrl,
    "",
    "如果这不是你本人的操作,请忽略此邮件。",
  ].join("\n");
  const safeUrl = resetUrl.replace(/&/g, "&amp;");
  const html = `<p>你请求了重置密码。请在 1 小时内打开以下链接设置新密码:</p><p><a href="${safeUrl}">${safeUrl}</a></p><p>如果这不是你本人的操作,请忽略此邮件。</p>`;

  await sendEmail({ to, subject, text, html });
}
