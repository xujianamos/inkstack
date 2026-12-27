// lib/audit.ts
import { db } from "@/lib/db";

interface AuditLogInput {
  actorId?: string | null;
  actorName?: string | null;
  action: string;
  target?: string | null;
  detail?: string | null;
}

/**
 * 写入一条操作日志（失败时只记录错误，不影响主流程）
 */
export async function recordAuditLog(input: AuditLogInput): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        actorId: input.actorId ?? null,
        actorName: input.actorName ?? null,
        action: input.action,
        target: input.target ?? null,
        detail: input.detail ?? null,
      },
    });
  } catch (error) {
    console.error("Failed to record audit log:", error);
  }
}
