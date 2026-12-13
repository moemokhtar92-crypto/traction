"use client";

import { useState } from "react";

/** Copies text to the clipboard with a short confirmation. */
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          setDone(false);
        }
      }}
      className="rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm hover:bg-border"
    >
      {done ? "Copied" : label}
    </button>
  );
}
