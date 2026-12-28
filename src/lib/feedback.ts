export function formatFeedbackUser(
  user: { name: string | null; email: string | null } | null,
): string {
  if (!user) return "游客";
  return user.name ?? user.email ?? "已登录用户";
}
