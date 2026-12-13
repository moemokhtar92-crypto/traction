"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { DEMO_COOKIE } from "@/lib/demo";
import { createClient } from "@/lib/supabase/server";
import { syncAdAccount } from "@/lib/sync/syncAccount";

const optNum = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  return s === "" ? null : Number(s);
};

export async function createClientAction(formData: FormData) {
  const supabase = await createClient();
  const { data: client, error } = await supabase
    .from("clients")
    .insert({
      name: String(formData.get("name") ?? "").trim(),
      industry: String(formData.get("industry") ?? "").trim() || null,
      website: String(formData.get("website") ?? "").trim() || null,
      currency: String(formData.get("currency") ?? "USD"),
    })
    .select("id")
    .single();
  if (error || !client) throw new Error(error?.message ?? "Could not create client");

  await supabase.from("kpi_targets").insert({
    client_id: client.id,
    primary_metric: String(formData.get("primary_metric") ?? "cpa"),
    target_cpa: optNum(formData.get("target_cpa")),
    target_roas: optNum(formData.get("target_roas")),
    target_cpl: optNum(formData.get("target_cpl")),
    monthly_budget: optNum(formData.get("monthly_budget")),
  });

  revalidatePath("/");
  redirect(`/clients/${client.id}/accounts`);
}

export async function linkAdAccountAction(formData: FormData) {
  const supabase = await createClient();
  const clientId = String(formData.get("client_id"));
  const { error } = await supabase.from("ad_accounts").upsert(
    {
      client_id: clientId,
      platform: String(formData.get("platform")),
      external_id: String(formData.get("external_id")),
      name: String(formData.get("name") ?? ""),
      currency: String(formData.get("currency") ?? "") || null,
      timezone: String(formData.get("timezone") ?? "") || null,
    },
    { onConflict: "platform,external_id" },
  );
  if (error) throw new Error(error.message);
  revalidatePath(`/clients/${clientId}`);
  redirect(`/clients/${clientId}`);
}

export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

interface MetaAccountInput {
  external_id: string;
  name: string;
  currency: string | null;
  timezone: string | null;
}

/** Creates a client from a Meta ad account (name + currency come from Meta), links it, and returns the ad account id. */
async function importOne(acc: MetaAccountInput) {
  const supabase = await createClient();
  const { data: client, error } = await supabase
    .from("clients")
    .insert({ name: acc.name, currency: acc.currency || "USD" })
    .select("id")
    .single();
  if (error || !client) throw new Error(error?.message ?? "Could not create client");
  await supabase.from("kpi_targets").insert({ client_id: client.id });
  const { data: account, error: linkError } = await supabase
    .from("ad_accounts")
    .insert({
      client_id: client.id,
      platform: "meta",
      external_id: acc.external_id,
      name: acc.name,
      currency: acc.currency,
      timezone: acc.timezone,
    })
    .select("id")
    .single();
  if (linkError || !account) throw new Error(linkError?.message ?? "Could not link account");
  return { clientId: client.id as string, adAccountId: account.id as string };
}

const readAccount = (formData: FormData, i = ""): MetaAccountInput => ({
  external_id: String(formData.get(`external_id${i}`)),
  name: String(formData.get(`name${i}`) ?? ""),
  currency: String(formData.get(`currency${i}`) ?? "") || null,
  timezone: String(formData.get(`timezone${i}`) ?? "") || null,
});

/** One click: import a Meta ad account as a client and pull its last 30 days. */
export async function importMetaAccountAction(formData: FormData) {
  const { clientId, adAccountId } = await importOne(readAccount(formData, `_${formData.get("row")}`));
  await syncAdAccount(adAccountId);
  revalidatePath("/");
  redirect(`/clients/${clientId}?range=30d`);
}

/** Imports every selected account at once. Data loads on "Sync now" or the nightly sync. */
export async function importManyMetaAccountsAction(formData: FormData) {
  const picked = formData.getAll("pick").map(String);
  for (const i of picked) await importOne(readAccount(formData, `_${i}`));
  revalidatePath("/");
  redirect("/");
}

/** Edit a client's details and KPI targets. */
export async function updateClientAction(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("client_id"));
  const { error } = await supabase
    .from("clients")
    .update({
      name: String(formData.get("name") ?? "").trim(),
      industry: String(formData.get("industry") ?? "").trim() || null,
      website: String(formData.get("website") ?? "").trim() || null,
      currency: String(formData.get("currency") ?? "USD"),
    })
    .eq("id", id);
  if (error) throw new Error(error.message);
  await supabase.from("kpi_targets").upsert({
    client_id: id,
    primary_metric: String(formData.get("primary_metric") ?? "cpa"),
    target_cpa: optNum(formData.get("target_cpa")),
    target_roas: optNum(formData.get("target_roas")),
    target_cpl: optNum(formData.get("target_cpl")),
    monthly_budget: optNum(formData.get("monthly_budget")),
    updated_at: new Date().toISOString(),
  });
  revalidatePath("/", "layout");
  redirect(`/clients/${id}/settings?saved=1`);
}

/** Hide a client from the overview without losing any data (or bring it back). */
export async function setClientArchivedAction(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("client_id"));
  const archived = formData.get("archived") === "1";
  const { error } = await supabase.from("clients").update({ status: archived ? "archived" : "active" }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect(archived ? "/" : `/clients/${id}`);
}

/**
 * Disconnect one ad account from Traction. Removes its synced campaigns, ads and
 * insights from Traction only; nothing changes in the ad account on Meta.
 */
export async function unlinkAdAccountAction(formData: FormData) {
  const supabase = await createClient();
  const clientId = String(formData.get("client_id"));
  const { error } = await supabase
    .from("ad_accounts")
    .delete()
    .eq("id", String(formData.get("ad_account_id")))
    .eq("client_id", clientId);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect(`/clients/${clientId}/settings?unlinked=1`);
}

/**
 * Permanently delete a client and everything Traction stored for it. Requires
 * typing the client's name. Nothing changes on Meta.
 */
export async function deleteClientAction(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("client_id"));
  const typed = String(formData.get("confirm_name") ?? "").trim();
  const { data: client } = await supabase.from("clients").select("name").eq("id", id).maybeSingle();
  if (!client) redirect("/");
  if (typed !== client.name.trim()) redirect(`/clients/${id}/settings?confirm=mismatch`);
  const { error } = await supabase.from("clients").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect("/?deleted=1");
}

/**
 * Links a launch plan to a Traction client and some of its campaigns, so Traction
 * shows live plan vs actual. Campaigns not belonging to that client are dropped.
 * Plan content stays owned by Traction Launch; these links are Traction's.
 */
export async function linkLaunchAction(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("launch_id"));
  const clientId = String(formData.get("client_id") ?? "") || null;
  let campaignIds = formData.getAll("campaign_ids").map(String);

  if (!clientId) {
    campaignIds = [];
  } else if (campaignIds.length) {
    const { data: accounts } = await supabase.from("ad_accounts").select("id").eq("client_id", clientId);
    const { data: valid } = await supabase
      .from("campaigns")
      .select("external_id")
      .in("ad_account_id", (accounts ?? []).map((a) => a.id))
      .in("external_id", campaignIds);
    const ok = new Set((valid ?? []).map((c) => c.external_id));
    campaignIds = campaignIds.filter((c) => ok.has(c));
  }

  const { error } = await supabase.from("launch_projects").update({ client_id: clientId, linked_campaign_ids: campaignIds }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/launches", "layout");
  redirect(`/launches/${id}?linked=1`);
}

/** Links a creative brief to the real ads built from it (ads must belong to one of your clients). */
export async function linkBriefAdsAction(formData: FormData) {
  const supabase = await createClient();
  const briefId = String(formData.get("brief_id"));
  const launchId = String(formData.get("launch_id"));
  const adIds = formData.getAll("ad_ids").map(String);
  // RLS limits this lookup to ads in your own accounts
  const { data: valid } = adIds.length ? await supabase.from("ads").select("external_id").in("external_id", adIds) : { data: [] };
  const ok = new Set((valid ?? []).map((a) => a.external_id));
  const { error } = await supabase.from("creative_briefs").update({ linked_ad_ids: adIds.filter((a) => ok.has(a)) }).eq("id", briefId);
  if (error) throw new Error(error.message);
  revalidatePath(`/launches/${launchId}`);
  redirect(`/launches/${launchId}?brief_linked=1#briefs`);
}

/** Removes a synced plan from Traction. Traction Launch sends it again on its next save. */
export async function deleteLaunchAction(formData: FormData) {
  const supabase = await createClient();
  await supabase.from("launch_projects").delete().eq("id", String(formData.get("launch_id")));
  revalidatePath("/launches", "layout");
  redirect("/launches");
}

/** Demo mode on/off (dashboard only; see lib/demo.ts). Lasts 12 hours so it can't stay on by accident for days. */
export async function toggleDemoAction() {
  const jar = await cookies();
  if (jar.get(DEMO_COOKIE)?.value === "1") jar.delete(DEMO_COOKIE);
  else jar.set(DEMO_COOKIE, "1", { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 12 });
  revalidatePath("/", "layout");
}
