// lib/analytics.ts
// 访问分析相关的常量与 Core Web Vitals 阈值

export const VITAL_NAMES = ["LCP", "INP", "CLS", "FCP", "TTFB"] as const;
export type VitalName = (typeof VITAL_NAMES)[number];
export type VitalRating = "good" | "needs-improvement" | "poor";

type VitalMeta = {
  label: string;
  description: string;
  good: number;
  poor: number;
  unit: "ms" | "score";
};

export const VITAL_META: Record<VitalName, VitalMeta> = {
  LCP: {
    label: "LCP",
    description: "最大内容绘制",
    good: 2500,
    poor: 4000,
    unit: "ms",
  },
  INP: {
    label: "INP",
    description: "交互延迟",
    good: 200,
    poor: 500,
    unit: "ms",
  },
  CLS: {
    label: "CLS",
    description: "累积布局偏移",
    good: 0.1,
    poor: 0.25,
    unit: "score",
  },
  FCP: {
    label: "FCP",
    description: "首次内容绘制",
    good: 1800,
    poor: 3000,
    unit: "ms",
  },
  TTFB: {
    label: "TTFB",
    description: "首字节时间",
    good: 800,
    poor: 1800,
    unit: "ms",
  },
};

export const RATING_LABELS: Record<VitalRating, string> = {
  good: "良好",
  "needs-improvement": "需改进",
  poor: "差",
};

// 状态色板（固定，不随主题变化）
export const RATING_COLORS: Record<VitalRating, string> = {
  good: "#0aac23",
  "needs-improvement": "#fbb315",
  poor: "#dc3c3d",
};

export function rateVital(name: VitalName, value: number): VitalRating {
  const meta = VITAL_META[name];
  if (value <= meta.good) return "good";
  if (value <= meta.poor) return "needs-improvement";
  return "poor";
}

/**
 * 格式化指标值：CLS 保留三位小数，时间类指标小于 1 秒显示 ms，否则显示 s
 */
export function formatVitalValue(name: VitalName, value: number): string {
  const meta = VITAL_META[name];
  if (meta.unit === "score") return value.toFixed(3);
  if (value >= 1000) return `${(value / 1000).toFixed(2)} s`;
  return `${Math.round(value)} ms`;
}
