import "server-only";
import { cookies } from "next/headers";
import { resolveRange } from "@/lib/dateRange";

export const RANGE_COOKIE = "tr_range";

type Params = Record<string, string | string[] | undefined>;

/**
 * Range for a page: the URL wins (shared links, bookmarks); otherwise the last
 * range you picked, remembered in a cookie; otherwise last 7 days.
 */
export async function getRange(searchParams: Params) {
  if (searchParams.range) return resolveRange(searchParams);
  const saved = (await cookies()).get(RANGE_COOKIE)?.value;
  if (saved) {
    const parsed = Object.fromEntries(new URLSearchParams(decodeURIComponent(saved)));
    return resolveRange(parsed);
  }
  return resolveRange({});
}
