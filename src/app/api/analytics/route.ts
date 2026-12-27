import { z } from "zod";
import { db } from "@/lib/db";
import { rateVital, VITAL_NAMES } from "@/lib/analytics";

const pathSchema = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine(
    (value) => value.startsWith("/") && !value.startsWith("//"),
    "无效的页面路径",
  );

const visitorIdSchema = z.string().trim().max(64).optional().nullable();

const payloadSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("pageview"),
    path: pathSchema,
    referrer: z.string().trim().max(200).optional().nullable(),
    visitorId: visitorIdSchema,
  }),
  z.object({
    type: z.literal("vital"),
    name: z.enum(VITAL_NAMES),
    value: z.number().finite().min(0).max(600000),
    path: pathSchema,
    visitorId: visitorIdSchema,
  }),
]);

/**
 * 接收前端上报的页面访问与 Core Web Vitals 数据（匿名，不记录 IP）
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "无效的请求体" }, { status: 400 });
  }

  const parsed = payloadSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "数据验证失败" },
      { status: 400 },
    );
  }

  const payload = parsed.data;
  const visitorId = payload.visitorId || null;

  try {
    if (payload.type === "pageview") {
      await db.pageView.create({
        data: {
          path: payload.path,
          referrer: payload.referrer || null,
          visitorId,
        },
      });
    } else {
      await db.webVital.create({
        data: {
          name: payload.name,
          value: payload.value,
          rating: rateVital(payload.name, payload.value),
          path: payload.path,
          visitorId,
        },
      });
    }
  } catch (error) {
    console.error("Failed to store analytics event:", error);
    return Response.json({ error: "保存失败" }, { status: 500 });
  }

  return new Response(null, { status: 204 });
}
