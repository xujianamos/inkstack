// lib/auth-errors.ts
// Auth.js 错误码到中文提示的映射，供登录页与错误页共用

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  Configuration:
    "登录服务配置有误，请检查环境变量与 GitHub OAuth 配置。",
  AccessDenied: "登录被拒绝，请尝试使用其他账号。",
  Verification: "登录链接已失效或已被使用，请重新登录。",
  OAuthSignin: "无法连接 GitHub 登录服务，请稍后重试。",
  OAuthCallback: "GitHub 登录回调处理失败，请稍后重试。",
  OAuthCreateAccount: "无法创建账号，请稍后重试。",
  EmailCreateAccount: "无法创建账号，请稍后重试。",
  Callback: "登录回调处理失败，请稍后重试。",
  OAuthAccountNotLinked:
    "该邮箱已通过其他方式注册，请使用原来的登录方式。",
  EmailSignInError: "发送登录邮件失败，请稍后重试。",
  CredentialsSignin: "邮箱或密码不正确。",
  SessionRequired: "请先登录后再访问该页面。",
};

export function getAuthErrorMessage(code?: string | null): string | null {
  if (!code) return null;
  return AUTH_ERROR_MESSAGES[code] ?? "登录失败，请稍后重试。";
}

export function getSingleSearchParam(
  value: string | string[] | undefined,
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
