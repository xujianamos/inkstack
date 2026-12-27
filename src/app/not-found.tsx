import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "页面走丢了 · 404 - 墨栈 InkStack",
  description: "你访问的页面不存在或已被移动。",
};

export default function NotFound() {
  return (
    <main className="relative flex flex-1 items-center justify-center overflow-hidden bg-gradient-to-b from-blue-50 via-white to-purple-50 px-4 py-20 dark:from-gray-950 dark:via-gray-950 dark:to-gray-900">
      {/* 背景装饰 */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -left-24 top-10 h-72 w-72 rounded-full bg-blue-200/50 blur-3xl dark:bg-blue-500/10" />
        <div className="absolute -right-20 bottom-0 h-80 w-80 rounded-full bg-purple-200/50 blur-3xl dark:bg-purple-500/10" />
        <div className="absolute left-1/2 top-1/2 h-[440px] w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-blue-200/70 dark:border-gray-800" />
      </div>

      <div className="relative w-full max-w-xl text-center">
        {/* 插画 */}
        <div className="mx-auto mb-4 w-full max-w-[280px]">
          <NotFoundIllustration />
        </div>

        {/* 状态标签 */}
        <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-blue-200 bg-white/80 px-4 py-1 text-sm font-medium text-blue-600 shadow-sm backdrop-blur dark:border-blue-500/30 dark:bg-gray-900/70 dark:text-blue-400">
          <span className="h-2 w-2 rounded-full bg-blue-500" />
          Error 404
        </p>

        {/* 标题 */}
        <h1 className="mb-4 text-7xl font-black leading-none tracking-tight sm:text-8xl">
          <span className="bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 bg-clip-text text-transparent dark:from-blue-400 dark:via-indigo-400 dark:to-purple-400">
            404
          </span>
        </h1>
        <h2 className="mb-3 text-2xl font-bold text-gray-900 sm:text-3xl dark:text-gray-100">
          页面走丢了
        </h2>

        {/* 说明 */}
        <p className="mx-auto mb-8 max-w-md text-base leading-relaxed text-gray-600 dark:text-gray-400">
          你访问的页面不存在、已被删除,或者链接地址有误。
          <br className="hidden sm:block" />
          不妨回到首页,继续浏览精彩的技术文章。
        </p>

        {/* 操作按钮 */}
        <div className="flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="/"
            className="group inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-purple-600 px-7 py-3 text-base font-semibold text-white shadow-lg shadow-blue-500/20 transition-all hover:-translate-y-0.5 hover:from-blue-700 hover:to-purple-700 hover:shadow-xl hover:shadow-purple-500/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <svg
              className="h-5 w-5 transition-transform group-hover:-translate-x-0.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 10.5 12 3l9 7.5" />
              <path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" />
            </svg>
            返回首页
          </Link>
        </div>

        {/* 底部提示 */}
        <p className="mt-8 text-sm text-gray-400 dark:text-gray-500">
          如果你是通过书签或旧链接访问,该页面可能已经移动或下线。
        </p>
      </div>
    </main>
  );
}

/**
 * 404 插画:一个带着问号的浏览器窗口
 */
function NotFoundIllustration() {
  return (
    <svg
      viewBox="0 0 280 200"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="页面未找到插画"
      className="h-auto w-full drop-shadow-sm"
    >
      <defs>
        <linearGradient
          id="nf-window"
          x1="40"
          y1="28"
          x2="240"
          y2="176"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#EFF6FF" />
          <stop offset="1" stopColor="#F5F3FF" />
        </linearGradient>
        <linearGradient
          id="nf-question"
          x1="140"
          y1="76"
          x2="140"
          y2="136"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#2563EB" />
          <stop offset="1" stopColor="#7C3AED" />
        </linearGradient>
      </defs>

      {/* 装饰圆点与星芒 */}
      <circle cx="26" cy="44" r="6" fill="#BFDBFE" />
      <circle cx="258" cy="34" r="4" fill="#DDD6FE" />
      <circle cx="248" cy="164" r="7" fill="#BFDBFE" />
      <circle cx="18" cy="150" r="3" fill="#DDD6FE" />
      <path
        d="M254 76l2.4 6.2L262.6 84l-6.2 1.8L254 92l-2.4-6.2L245.4 84l6.2-1.8L254 76Z"
        fill="#C4B5FD"
      />
      <path
        d="M24 92l1.8 4.7L30.5 98l-4.7 1.3L24 104l-1.8-4.7L17.5 98l4.7-1.3L24 92Z"
        fill="#93C5FD"
      />

      {/* 浏览器窗口 */}
      <rect
        x="40"
        y="28"
        width="200"
        height="148"
        rx="18"
        fill="url(#nf-window)"
        stroke="#BFDBFE"
        strokeWidth="2"
      />
      <path d="M40 58h200" stroke="#BFDBFE" strokeWidth="2" />
      <circle cx="60" cy="43" r="4.5" fill="#FCA5A5" />
      <circle cx="76" cy="43" r="4.5" fill="#FCD34D" />
      <circle cx="92" cy="43" r="4.5" fill="#86EFAC" />

      {/* 地址栏 */}
      <rect
        x="108"
        y="35"
        width="116"
        height="16"
        rx="8"
        fill="#FFFFFF"
        fillOpacity="0.75"
        stroke="#DBEAFE"
      />
      <path
        d="M118 43h56M182 43h20"
        stroke="#CBD5E1"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray="1 6"
      />

      {/* 大问号 */}
      <text
        x="140"
        y="134"
        textAnchor="middle"
        fontSize="76"
        fontWeight="800"
        fontFamily="ui-sans-serif, system-ui, -apple-system, Segoe UI, Helvetica, Arial, sans-serif"
        fill="url(#nf-question)"
      >
        ?
      </text>

      {/* 底部断开的虚线路径 */}
      <path
        d="M72 156c12-8 26 8 38 0s26 8 38 0 26 8 38 0 26 8 38 0"
        stroke="#A5B4FC"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray="4 8"
      />
    </svg>
  );
}
