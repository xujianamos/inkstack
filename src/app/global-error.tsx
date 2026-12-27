"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="zh-CN">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily:
            'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
          background: "#f9fafb",
          color: "#111827",
        }}
      >
        <main style={{ maxWidth: 480, padding: 24, textAlign: "center" }}>
          <title>服务异常</title>
          <h1 style={{ fontSize: 28, fontWeight: 700, marginBottom: 12 }}>
            服务暂时不可用
          </h1>
          <p style={{ color: "#4b5563", lineHeight: 1.7, marginBottom: 24 }}>
            页面发生了严重错误,请稍后重试。
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              borderRadius: 9999,
              border: "none",
              background: "#111827",
              color: "#fff",
              padding: "12px 28px",
              fontSize: 14,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            重试
          </button>
        </main>
      </body>
    </html>
  );
}
