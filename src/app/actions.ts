"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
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
