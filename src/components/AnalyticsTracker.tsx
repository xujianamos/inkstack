"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useReportWebVitals } from "next/web-vitals";
import { VITAL_NAMES } from "@/lib/analytics";

const VITAL_NAME_SET = new Set<string>(VITAL_NAMES);
const VISITOR_ID_KEY = "inkstack_visitor_id";

function getVisitorId(): string | undefined {
  try {
    let id = window.localStorage.getItem(VISITOR_ID_KEY);
    if (!id) {
      id = crypto.randomUUID();
      window.localStorage.setItem(VISITOR_ID_KEY, id);
    }
    return id;
  } catch {
    return undefined;
  }
}

function send(payload: unknown) {
  try {
    void fetch("/api/analytics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {
      // 统计上报失败不影响页面
    });
  } catch {
    // 忽略
  }
}

// 必须是稳定引用，避免 useReportWebVitals 重复上报历史指标
function handleVital(metric: { name: string; value: number }) {
  if (!VITAL_NAME_SET.has(metric.name)) return;
  const path = window.location.pathname;
  if (path.startsWith("/admin")) return;
  send({
    type: "vital",
    name: metric.name,
    value: metric.value,
    path,
    visitorId: getVisitorId(),
  });
}

export function AnalyticsTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname || pathname.startsWith("/admin")) return;

    let referrer: string | undefined;
    try {
      if (document.referrer) {
        const url = new URL(document.referrer);
        if (url.host !== window.location.host) referrer = url.hostname;
      }
    } catch {
      // 忽略无效 referrer
    }

    send({
      type: "pageview",
      path: pathname,
      referrer,
      visitorId: getVisitorId(),
    });
  }, [pathname]);

  useReportWebVitals(handleVital);

  return null;
}
