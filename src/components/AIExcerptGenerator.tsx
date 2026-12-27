// components/AIExcerptGenerator.tsx
"use client";

import { useState } from "react";
import { generateExcerpt } from "@/app/actions/ai";

export function AIExcerptGenerator({ content }: { content: string }) {
  const [loading, setLoading] = useState(false);
  const [excerpt, setExcerpt] = useState("");

  const handleGenerate = async () => {
    setLoading(true);
    try {
      const result = await generateExcerpt(content);
      setExcerpt(result);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <button onClick={handleGenerate} disabled={loading}>
        {loading ? "AI 生成中..." : "✨ 自动生成摘要"}
      </button>
      {excerpt && <textarea value={excerpt} />}
    </div>
  );
}
