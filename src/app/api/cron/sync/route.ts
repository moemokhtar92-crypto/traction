import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncAdAccount } from "@/lib/sync/syncAccount";

export const maxDuration = 300;

/** Scheduled sync of every ad account. Vercel Cron calls this with CRON_SECRET. */
export async function GET(req: Request) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const admin = createAdminClient();
  const { data: accounts } = await admin.from("ad_accounts").select("id, name");
  const results = [];
  for (const a of accounts ?? []) {
    results.push({ account: a.name, ...(await syncAdAccount(a.id)) });
  }
  return NextResponse.json({ synced: results.length, results });
}
