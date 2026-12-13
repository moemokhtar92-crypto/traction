import "server-only";
import { resolveRange } from "@/lib/dateRange";

/**
 * Date range from API query params. Same presets as the app
 * (?range=7d|14d|30d|90d|today|yesterday|this_month|last_month|custom&from=&to=),
 * but defaults to the last 30 days instead of 7 (more useful for planning).
 */
export function rangeFromRequest(req: Request) {
  const params = Object.fromEntries(new URL(req.url).searchParams);
  return resolveRange(params.range ? params : { ...params, range: "30d" });
}
