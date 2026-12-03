"use client";

/** Submit button that asks for confirmation first. */
export function ConfirmButton({ label, message }: { label: string; message: string }) {
  return (
    <button
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
      className="rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm text-bad hover:bg-border"
    >
      {label}
    </button>
  );
}
