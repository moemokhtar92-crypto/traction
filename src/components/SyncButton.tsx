"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function SyncButton({
  accountId,
  label = "Sync now",
  days,
}: {
  accountId: string;
  label?: string;
  days?: number;
}) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "syncing" | "error">("idle");
  const [message, setMessage] = useState("");

  async function run() {
    setState("syncing");
    setMessage("");
    const res = await fetch(`/api/sync/${accountId}${days ? `?days=${days}` : ""}`, { method: "POST" });
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      setState("idle");
      router.refresh();
    } else {
      setState("error");
      setMessage(body.error ?? "Sync failed");
    }
  }

  return (
    <div className="flex items-center gap-2">
      <button
        onClick={run}
        disabled={state === "syncing"}
        className="rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm hover:bg-border disabled:opacity-50"
      >
        {state === "syncing" ? "Syncing…" : label}
      </button>
      {state === "error" && <span className="max-w-xs truncate text-xs text-bad" title={message}>{message}</span>}
    </div>
  );
}
