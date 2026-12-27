import { format } from "date-fns";
import { zhCN } from "date-fns/locale";

/**
 * 将日期格式化为中文年月日，例如：2026年12月27日
 */
export function formatDate(date: Date | string): string {
  return format(new Date(date), "yyyy年MM月dd日", {
    locale: zhCN,
  });
}
