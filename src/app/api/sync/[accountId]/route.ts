import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { syncAdAccount } from "@/lib/sync/syncAccount";

export const maxDuration = 300;

/** Manual "Sync now" for one ad account. RLS makes sure you own it. */
export async function POST(req: Request, ctx: RouteContext<"/api/sync/[accountId]">) {
  const { accountId } = await ctx.params;
  const supabase = await createClient();
  const { data: account } = await supabase
    .from("ad_accounts")
    .select("id")
    .eq("id", accountId)
    .maybeSingle();
  if (!account) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const daysParam = Number(new URL(req.url).searchParams.get("days"));
  const days = Number.isFinite(daysParam) && daysParam > 0 ? Math.min(daysParam, 365) : undefined;
  const result = await syncAdAccount(account.id, days);
  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}
