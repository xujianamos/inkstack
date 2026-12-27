import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { getSingleSearchParam } from "@/lib/auth-errors";
import {
  formatVitalValue,
  RATING_COLORS,
  RATING_LABELS,
  rateVital,
  VITAL_META,
  VITAL_NAMES,
  type VitalName,
  type VitalRating,
} from "@/lib/analytics";

export const metadata = {
  title: "访问分析 - 管理后台",
};

const RANGES = [
  { days: 7, label: "近 7 天" },
  { days: 30, label: "近 30 天" },
];

type AdminAnalyticsPageProps = {
  searchParams: Promise<{ range?: string | string[] }>;
};

type PvSummaryRow = { pv: number; uv: number };
type DailyRow = { day: Date; pv: number; uv: number };
type TopPageRow = { path: string; pv: number; uv: number };
type ReferrerRow = { source: string; count: number };
type VitalSummaryRow = {
  name: string;
  p75: number;
  samples: number;
  good: number;
  needs: number;
  poor: number;
};
type VitalRouteRow = { path: string; name: string; p75: number; samples: number };

const RATING_ORDER: VitalRating[] = ["good", "needs-improvement", "poor"];

function getAnalyticsWindow(rangeDays: number) {
  const now = new Date();
  const since = new Date(now.getTime() - rangeDays * 24 * 60 * 60 * 1000);
  // 补齐范围里的每一天（按 UTC 日期，与数据库 date_trunc 一致）
  const dayKeys: string[] = [];
  for (let i = rangeDays - 1; i >= 0; i--) {
    const d = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i),
    );
    dayKeys.push(d.toISOString().slice(0, 10));
  }
  return { since, dayKeys };
}

export default function AdminAnalyticsPage({
  searchParams,
}: AdminAnalyticsPageProps) {
  return (
    <Suspense fallback={<p className="text-gray-500">加载中...</p>}>
      <AdminAnalyticsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function AdminAnalyticsContent({ searchParams }: AdminAnalyticsPageProps) {
  await connection();
  await requireAdmin("/admin/analytics");

  const params = await searchParams;
  const rangeParam = getSingleSearchParam(params.range) ?? "";
  const rangeDays = RANGES.some((item) => String(item.days) === rangeParam)
    ? Number(rangeParam)
    : 7;
  const { since, dayKeys } = getAnalyticsWindow(rangeDays);

  const [
    pvRows,
    dailyRows,
    topPageRows,
    referrerRows,
    vitalSummaryRows,
    vitalRouteRows,
  ] = await Promise.all([
    db.$queryRaw<PvSummaryRow[]>`
      SELECT COUNT(*)::int AS pv, COUNT(DISTINCT "visitorId")::int AS uv
      FROM page_views
      WHERE "createdAt" >= ${since}
    `,
    db.$queryRaw<DailyRow[]>`
      SELECT date_trunc('day', "createdAt") AS day,
             COUNT(*)::int AS pv,
             COUNT(DISTINCT "visitorId")::int AS uv
      FROM page_views
      WHERE "createdAt" >= ${since}
      GROUP BY 1
      ORDER BY 1
    `,
    db.$queryRaw<TopPageRow[]>`
      SELECT path, COUNT(*)::int AS pv, COUNT(DISTINCT "visitorId")::int AS uv
      FROM page_views
      WHERE "createdAt" >= ${since}
      GROUP BY path
      ORDER BY pv DESC
      LIMIT 10
    `,
    db.$queryRaw<ReferrerRow[]>`
      SELECT COALESCE(NULLIF(referrer, ''), '直接访问') AS source,
             COUNT(*)::int AS count
      FROM page_views
      WHERE "createdAt" >= ${since}
      GROUP BY 1
      ORDER BY count DESC
      LIMIT 8
    `,
    db.$queryRaw<VitalSummaryRow[]>`
      SELECT name,
             percentile_cont(0.75) WITHIN GROUP (ORDER BY value) AS p75,
             COUNT(*)::int AS samples,
             COUNT(*) FILTER (WHERE rating = 'good')::int AS good,
             COUNT(*) FILTER (WHERE rating = 'needs-improvement')::int AS needs,
             COUNT(*) FILTER (WHERE rating = 'poor')::int AS poor
      FROM web_vitals
      WHERE "createdAt" >= ${since}
      GROUP BY name
    `,
    db.$queryRaw<VitalRouteRow[]>`
      SELECT path, name,
             percentile_cont(0.75) WITHIN GROUP (ORDER BY value) AS p75,
             COUNT(*)::int AS samples
      FROM web_vitals
      WHERE "createdAt" >= ${since}
      GROUP BY path, name
    `,
  ]);

  const pv = pvRows[0]?.pv ?? 0;
  const uv = pvRows[0]?.uv ?? 0;
  const pagesPerVisitor = uv > 0 ? (pv / uv).toFixed(1) : "0";

  const dailyMap = new Map(
    dailyRows.map((row) => [row.day.toISOString().slice(0, 10), row]),
  );
  const dailySeries = dayKeys.map((key) => ({
    key,
    pv: dailyMap.get(key)?.pv ?? 0,
    uv: dailyMap.get(key)?.uv ?? 0,
  }));
  const maxDailyPv = Math.max(1, ...dailySeries.map((item) => item.pv));

  const vitalSummary = new Map(
    vitalSummaryRows
      .filter((row) => (VITAL_NAMES as readonly string[]).includes(row.name))
      .map((row) => [row.name as VitalName, row]),
  );
  const vitalSamples = vitalSummaryRows.reduce(
    (sum, row) => sum + row.samples,
    0,
  );

  const routeMap = new Map<
    string,
    { path: string; samples: number; metrics: Partial<Record<VitalName, number>> }
  >();
  for (const row of vitalRouteRows) {
    if (!(VITAL_NAMES as readonly string[]).includes(row.name)) continue;
    const name = row.name as VitalName;
    const entry = routeMap.get(row.path) ?? {
      path: row.path,
      samples: 0,
      metrics: {},
    };
    entry.samples += row.samples;
    entry.metrics[name] = row.p75;
    routeMap.set(row.path, entry);
  }
  const vitalRoutes = [...routeMap.values()]
    .sort((a, b) => b.samples - a.samples)
    .slice(0, 10);

  const kpis = [
    {
      label: "页面浏览量 (PV)",
      value: pv.toLocaleString("zh-CN"),
      hint: `近 ${rangeDays} 天全部页面访问`,
    },
    {
      label: "独立访客 (UV)",
      value: uv.toLocaleString("zh-CN"),
      hint: "按匿名访客标识去重",
    },
    {
      label: "人均浏览",
      value: pagesPerVisitor,
      hint: "PV / UV",
    },
    {
      label: "性能指标样本",
      value: vitalSamples.toLocaleString("zh-CN"),
      hint: "Core Web Vitals 上报次数",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">访问分析</h1>
          <p className="mt-1 text-sm text-gray-500">
            页面访问量与 Core Web Vitals 监控（站内匿名采集，Vercel 控制台另有官方报表）
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {RANGES.map((item) => {
            const active = item.days === rangeDays;
            return (
              <Link
                key={item.days}
                href={`/admin/analytics?range=${item.days}`}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "border-gray-900 bg-gray-900 text-white dark:border-white dark:bg-white dark:text-gray-900"
                    : "border-gray-200 text-gray-600 hover:bg-gray-50"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </div>

      {/* 概览指标 */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900/40"
          >
            <p className="text-sm text-gray-500">{kpi.label}</p>
            <p className="mt-2 text-3xl font-bold tabular-nums text-gray-900 dark:text-gray-100">
              {kpi.value}
            </p>
            <p className="mt-1 text-xs text-gray-400">{kpi.hint}</p>
          </div>
        ))}
      </div>

      {/* Core Web Vitals */}
      <section className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900/40">
        <div className="mb-4">
          <h2 className="font-semibold">Core Web Vitals（p75）</h2>
          <p className="mt-0.5 text-xs text-gray-500">
            取第 75 百分位数值，达到「良好」需 75% 以上的访问落在良好阈值内
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {VITAL_NAMES.map((name) => {
            const row = vitalSummary.get(name);
            if (!row) {
              return (
                <div
                  key={name}
                  className="rounded-lg border border-gray-100 p-4 dark:border-gray-800"
                >
                  <p className="text-sm font-medium">
                    {VITAL_META[name].label}
                    <span className="ml-1.5 text-xs font-normal text-gray-400">
                      {VITAL_META[name].description}
                    </span>
                  </p>
                  <p className="mt-3 text-sm text-gray-400">暂无数据</p>
                </div>
              );
            }

            const rating = rateVital(name, row.p75);
            const total = row.good + row.needs + row.poor;
            const counts: Record<VitalRating, number> = {
              good: row.good,
              "needs-improvement": row.needs,
              poor: row.poor,
            };
            const distributionLabel = RATING_ORDER.map(
              (key) =>
                `${RATING_LABELS[key]} ${counts[key]} 次（${total > 0 ? Math.round((counts[key] / total) * 100) : 0}%）`,
            ).join("，");

            return (
              <div
                key={name}
                className="rounded-lg border border-gray-100 p-4 dark:border-gray-800"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-medium">
                    {VITAL_META[name].label}
                    <span className="ml-1.5 text-xs font-normal text-gray-400">
                      {VITAL_META[name].description}
                    </span>
                  </p>
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-gray-200 px-2 py-0.5 text-xs text-gray-700 dark:border-gray-700 dark:text-gray-200">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: RATING_COLORS[rating] }}
                      aria-hidden
                    />
                    {RATING_LABELS[rating]}
                  </span>
                </div>

                <p className="mt-3 text-2xl font-bold tabular-nums text-gray-900 dark:text-gray-100">
                  {formatVitalValue(name, row.p75)}
                </p>
                <p className="mt-0.5 text-xs text-gray-400">
                  {row.samples.toLocaleString("zh-CN")} 个样本
                </p>

                <div
                  className="mt-3 flex h-2 gap-[2px] overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"
                  role="img"
                  aria-label={`${name} 评级分布：${distributionLabel}`}
                >
                  {RATING_ORDER.filter((key) => counts[key] > 0).map((key) => (
                    <div
                      key={key}
                      className="h-full"
                      style={{
                        width: `${(counts[key] / total) * 100}%`,
                        backgroundColor: RATING_COLORS[key],
                      }}
                      title={`${RATING_LABELS[key]}：${counts[key]} 次`}
                    />
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-gray-500">
                  {RATING_ORDER.map((key) => (
                    <span key={key} className="inline-flex items-center gap-1">
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: RATING_COLORS[key] }}
                        aria-hidden
                      />
                      {RATING_LABELS[key]} {counts[key]}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 每日访问趋势 */}
      <section className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900/40">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">每日页面浏览量</h2>
          <p className="text-xs text-gray-400">
            悬停或聚焦柱形查看当日 PV / UV
          </p>
        </div>

        {pv === 0 ? (
          <p className="text-sm text-gray-500">该时间范围内暂无访问数据</p>
        ) : (
          <>
            <div className="flex h-40 items-end gap-[2px]">
              {dailySeries.map((item) => (
                <div
                  key={item.key}
                  tabIndex={0}
                  aria-label={`${item.key}：浏览 ${item.pv} 次，访客 ${item.uv} 位`}
                  className="group relative flex h-full min-w-0 flex-1 items-end outline-none"
                >
                  <div
                    className="w-full rounded-t-[4px] bg-[#257de0] transition-opacity group-hover:opacity-80 group-focus-visible:opacity-80 dark:bg-[#338ced]"
                    style={{
                      height: `${item.pv > 0 ? Math.max(4, (item.pv / maxDailyPv) * 100) : 0}%`,
                    }}
                  />
                  <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-gray-900 px-2 py-1 text-xs text-white shadow group-hover:block group-focus-visible:block dark:bg-white dark:text-gray-900">
                    {item.key} · 浏览 {item.pv} · 访客 {item.uv}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-[2px] text-[10px] tabular-nums text-gray-400">
              {dailySeries.map((item, index) => {
                const showLabel =
                  rangeDays <= 7 || index % 5 === 0 || index === dailySeries.length - 1;
                return (
                  <span key={item.key} className="min-w-0 flex-1 text-center">
                    {showLabel ? item.key.slice(5) : ""}
                  </span>
                );
              })}
            </div>

            <details className="mt-4 text-sm">
              <summary className="w-fit cursor-pointer text-xs text-gray-500 hover:text-gray-700">
                查看每日数据表
              </summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-gray-200 text-gray-500 dark:border-gray-800">
                    <tr>
                      <th className="px-2 py-1.5 font-medium">日期</th>
                      <th className="px-2 py-1.5 text-right font-medium">浏览量</th>
                      <th className="px-2 py-1.5 text-right font-medium">独立访客</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {dailySeries.map((item) => (
                      <tr key={item.key}>
                        <td className="px-2 py-1.5 tabular-nums">{item.key}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{item.pv}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{item.uv}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* 热门页面 */}
        <section className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900/40">
          <h2 className="mb-4 font-semibold">热门页面</h2>
          {topPageRows.length === 0 ? (
            <p className="text-sm text-gray-500">暂无数据</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-gray-200 text-xs text-gray-500 dark:border-gray-800">
                  <tr>
                    <th className="px-2 py-2 font-medium">页面路径</th>
                    <th className="px-2 py-2 text-right font-medium">浏览量</th>
                    <th className="px-2 py-2 text-right font-medium">访客</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {topPageRows.map((row) => (
                    <tr key={row.path}>
                      <td className="max-w-[260px] truncate px-2 py-2 font-mono text-xs">
                        {row.path}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">{row.pv}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{row.uv}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* 访问来源 */}
        <section className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900/40">
          <h2 className="mb-4 font-semibold">访问来源</h2>
          {referrerRows.length === 0 ? (
            <p className="text-sm text-gray-500">暂无数据</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-200 text-xs text-gray-500 dark:border-gray-800">
                <tr>
                  <th className="px-2 py-2 font-medium">来源</th>
                  <th className="px-2 py-2 text-right font-medium">访问次数</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {referrerRows.map((row) => (
                  <tr key={row.source}>
                    <td className="max-w-[260px] truncate px-2 py-2 text-xs">
                      {row.source}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{row.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      {/* 页面性能明细 */}
      <section className="rounded-xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900/40">
        <h2 className="mb-1 font-semibold">页面性能明细（p75）</h2>
        <p className="mb-4 text-xs text-gray-500">
          按页面统计 Core Web Vitals，样本最多的前 10 个页面
        </p>
        {vitalRoutes.length === 0 ? (
          <p className="text-sm text-gray-500">暂无数据</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-gray-200 text-xs text-gray-500 dark:border-gray-800">
                <tr>
                  <th className="px-2 py-2 font-medium">页面路径</th>
                  <th className="px-2 py-2 text-right font-medium">LCP</th>
                  <th className="px-2 py-2 text-right font-medium">INP</th>
                  <th className="px-2 py-2 text-right font-medium">CLS</th>
                  <th className="px-2 py-2 text-right font-medium">FCP</th>
                  <th className="px-2 py-2 text-right font-medium">TTFB</th>
                  <th className="px-2 py-2 text-right font-medium">样本</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {vitalRoutes.map((route) => (
                  <tr key={route.path}>
                    <td className="max-w-[240px] truncate px-2 py-2 font-mono text-xs">
                      {route.path}
                    </td>
                    {VITAL_NAMES.map((name) => {
                      const value = route.metrics[name];
                      const rating =
                        value !== undefined ? rateVital(name, value) : null;
                      return (
                        <td
                          key={name}
                          className="whitespace-nowrap px-2 py-2 text-right tabular-nums"
                        >
                          {value === undefined ? (
                            <span className="text-gray-400">-</span>
                          ) : (
                            <span className="inline-flex items-center justify-end gap-1.5">
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{
                                  backgroundColor: rating
                                    ? RATING_COLORS[rating]
                                    : undefined,
                                }}
                                aria-hidden
                              />
                              {formatVitalValue(name, value)}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="px-2 py-2 text-right tabular-nums text-gray-500">
                      {route.samples}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
