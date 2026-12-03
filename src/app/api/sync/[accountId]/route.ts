import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { syncAdAccount } from "@/lib/sync/syncAccount";

export const maxDuration = 300;

/** Manual "Sync now" for one ad account. RLS makes sure you own it. */
export async function POST(_req: Request, ctx: RouteContext<"/api/sync/[accountId]">) {
  const { accountId } = await ctx.params;
  const supabase = await createClient();
  const { data: account } = await supabase
    .from("ad_accounts")
    .select("id")
    .eq("id", accountId)
    .maybeSingle();
  if (!account) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const result = await syncAdAccount(account.id);
  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}
