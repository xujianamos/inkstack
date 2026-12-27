import Image from "next/image";

/**
 * 路由切换时的全站加载态。
 *
 * 图标直接复用了 src/app/icon.svg（Next.js 会把它暴露在 /icon.svg），
 * 配合悬浮动画、光晕和渐变进度条，颜色取自图标本身的蓝 / 靛 / 紫三层。
 */
export function PageLoading({ compact = false }: { compact?: boolean }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex w-full flex-col items-center justify-center gap-6 ${
        compact ? "min-h-[50vh] py-16" : "min-h-[60vh] flex-1 py-24"
      }`}
    >
      <div className="relative flex items-center justify-center">
        {/* 柔和光晕 */}
        <div
          aria-hidden
          className="absolute h-20 w-20 rounded-full bg-gradient-to-br from-blue-400 via-indigo-400 to-purple-400 opacity-40 blur-2xl animate-[page-loader-glow_2s_ease-in-out_infinite] motion-reduce:animate-none"
        />
        <Image
          src="/icon.svg"
          alt=""
          width={64}
          height={64}
          unoptimized
          priority
          aria-hidden
          className="relative h-16 w-16 animate-[page-loader-bob_1.6s_ease-in-out_infinite] motion-reduce:animate-none"
        />
      </div>

      <div className="flex flex-col items-center gap-3">
        {/* 渐变进度条 */}
        <div
          aria-hidden
          className="h-1 w-32 overflow-hidden rounded-full bg-gray-200/80 dark:bg-gray-800"
        >
          <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-blue-500 via-indigo-500 to-purple-500 animate-[page-loader-slide_1.3s_ease-in-out_infinite] motion-reduce:animate-none" />
        </div>

        <p className="text-sm tracking-widest text-gray-500 dark:text-gray-400">
          加载中
          <span className="inline-flex w-5 justify-start">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                aria-hidden
                className="animate-[page-loader-dot_1.2s_ease-in-out_infinite] motion-reduce:animate-none"
                style={{ animationDelay: `${i * 0.18}s` }}
              >
                .
              </span>
            ))}
          </span>
          <span className="sr-only">，请稍候</span>
        </p>
      </div>
    </div>
  );
}
