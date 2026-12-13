"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { generateKey } from "@/lib/api/keys";

export type CreateKeyState = { key?: string; name?: string; error?: string };

/** Creates a read-only API key. The plain key is returned once and never stored. */
export async function createApiKeyAction(_prev: CreateKeyState, formData: FormData): Promise<CreateKeyState> {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Give the key a name, e.g. Traction Launch." };
  const supabase = await createClient();
  const { key, prefix, hash } = generateKey();
  const { error } = await supabase.from("api_keys").insert({ name, key_prefix: prefix, key_hash: hash, scopes: ["read"] });
  if (error) return { error: error.message };
  revalidatePath("/settings/api-keys");
  return { key, name };
}

/** Revokes a key immediately. Apps using it stop working on their next request. */
export async function revokeApiKeyAction(formData: FormData) {
  const supabase = await createClient();
  await supabase
    .from("api_keys")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", String(formData.get("id")))
    .is("revoked_at", null);
  revalidatePath("/settings/api-keys");
}
