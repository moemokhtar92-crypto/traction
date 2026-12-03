"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { PRESETS, type PresetId } from "@/lib/dateRange";

export function DateRangePicker({
  preset,
  since,
  until,
}: {
  preset: PresetId;
  since: string;
  until: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [from, setFrom] = useState(since);
  const [to, setTo] = useState(until);
  const [custom, setCustom] = useState(preset === "custom");

  // Remember the choice for a year so the next visit opens on the same range
  function remember(qs: string) {
    document.cookie = `tr_range=${encodeURIComponent(qs)}; path=/; max-age=31536000; samesite=lax`;
  }

  function choose(id: PresetId) {
    if (id === "custom") {
      setCustom(true);
      return;
    }
    setCustom(false);
    remember(`range=${id}`);
    router.push(`${pathname}?range=${id}`);
  }

  function applyCustom() {
    const qs = `range=custom&from=${from}&to=${to}`;
    remember(qs);
    router.push(`${pathname}?${qs}`);
  }

  const input = "rounded-lg border border-border bg-surface-2 px-2 py-1.5 text-sm [color-scheme:dark]";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        value={custom ? "custom" : preset}
        onChange={(e) => choose(e.target.value as PresetId)}
        className={input}
        aria-label="Date range"
      >
        {PRESETS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
      {custom && (
        <>
          <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={input} />
          <span className="text-sm text-muted">to</span>
          <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={input} />
          <button onClick={applyCustom} className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-black">
            Apply
          </button>
        </>
      )}
    </div>
  );
}
