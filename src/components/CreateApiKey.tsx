"use client";

import { useActionState, useState } from "react";
import { createApiKeyAction, type CreateKeyState } from "@/app/apiKeyActions";

export function CreateApiKey() {
  const [state, action, pending] = useActionState<CreateKeyState, FormData>(createApiKeyAction, {});
  const [copied, setCopied] = useState(false);

  if (state.key) {
    return (
      <div className="space-y-3 rounded-xl border border-good/40 bg-surface p-5">
        <div className="text-sm font-medium text-good">Key created: {state.name}</div>
        <p className="text-sm text-muted">Copy it now. For security it is shown only once; if you lose it, revoke it and create a new one.</p>
        <div className="flex gap-2">
          <code className="flex-1 overflow-x-auto whitespace-nowrap rounded-lg border border-border bg-background px-3 py-2 text-sm">{state.key}</code>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(state.key!);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
            className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-black"
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-5">
      <label className="flex-1">
        <span className="text-sm text-muted">Key name</span>
        <input
          name="name"
          placeholder="Traction Launch"
          className="mt-1 w-full rounded-lg border border-border bg-surface-2 px-3 py-2 outline-none focus:border-muted"
        />
      </label>
      <button disabled={pending} className="rounded-lg bg-accent px-4 py-2 font-medium text-black disabled:opacity-50">
        {pending ? "Creating…" : "Create key"}
      </button>
      <label className="flex w-full items-center gap-2 text-sm text-muted">
        <input type="checkbox" name="launch_write" defaultChecked className="accent-white" />
        Also allow syncing Traction Launch data (launches, creative briefs, performance log). Unticked = read-only.
      </label>
      {state.error && <div className="w-full text-sm text-bad">{state.error}</div>}
    </form>
  );
}
