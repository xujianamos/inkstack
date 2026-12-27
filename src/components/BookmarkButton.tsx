// components/BookmarkButton.tsx
"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toggleBookmark } from "@/app/actions/interaction";

interface BookmarkButtonProps {
  postId: string;
  initialBookmarked: boolean;
  isAuthenticated: boolean;
}

export function BookmarkButton({
  postId,
  initialBookmarked,
  isAuthenticated,
}: BookmarkButtonProps) {
  const [bookmarked, setBookmarked] = useState(initialBookmarked);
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

    const previousState = bookmarked;
    setBookmarked(!previousState);
    setLoading(true);

    try {
      const result = await toggleBookmark(postId);

      if (!result.success) {
        setBookmarked(previousState);
        if (result.error?.includes("登录")) {
          redirectToSignIn();
        } else {
          alert(result.error);
        }
      }
    } catch (error) {
      setBookmarked(previousState);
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
        bookmarked
          ? "bg-yellow-50 text-yellow-600 hover:bg-yellow-100"
          : "bg-gray-100 text-gray-600 hover:bg-gray-200"
      }`}
    >
      <span className="text-xl">{bookmarked ? "⭐" : "☆"}</span>
      <span>{bookmarked ? "已收藏" : "收藏"}</span>
    </button>
  );
}
