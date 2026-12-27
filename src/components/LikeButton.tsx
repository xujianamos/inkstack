// components/LikeButton.tsx
"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toggleLike } from "@/app/actions/interaction";

interface LikeButtonProps {
  postId: string;
  initialLiked: boolean;
  isAuthenticated: boolean;
}

/**
 * 点赞按钮(Optimistic UI)
 *
 * 交互流程:
 * 1. 用户点击
 * 2. 立即切换 UI 状态
 * 3. 后台发送请求
 * 4. 如果失败,回滚状态
 */
export function LikeButton({
  postId,
  initialLiked,
  isAuthenticated,
}: LikeButtonProps) {
  const [liked, setLiked] = useState(initialLiked);
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const pathname = usePathname();

  const redirectToSignIn = () => {
    router.push(
      `/auth/signin?callbackUrl=${encodeURIComponent(pathname ?? "/")}`,
    );
  };

  const handleClick = async () => {
    if (!isAuthenticated) {
      redirectToSignIn();
      return;
    }

    // Optimistic Update
    const previousState = liked;
    setLiked(!previousState);
    setLoading(true);

    try {
      const result = await toggleLike(postId);

      if (!result.success) {
        // 回滚
        setLiked(previousState);
        if (result.error?.includes("登录")) {
          redirectToSignIn();
        } else {
          alert(result.error);
        }
      }
    } catch (error) {
      // 回滚
      setLiked(previousState);
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      onClick={handleClick}
      disabled={loading}
      className={`flex items-center gap-2 px-4 py-2 rounded-full transition-all ${
        liked
          ? "bg-red-50 text-red-600 hover:bg-red-100"
          : "bg-gray-100 text-gray-600 hover:bg-gray-200"
      }`}
    >
      <span className={`text-xl ${liked ? "animate-pulse" : ""}`}>
        {liked ? "❤️" : "🤍"}
      </span>
      <span>{liked ? "已点赞" : "点赞"}</span>
    </button>
  );
}
