"use client";

export function ExportButton({ onExport, label = "Export CSV" }: { onExport: () => void; label?: string }) {
  return (
    <button
      onClick={onExport}
      className="rounded-lg border border-border bg-surface-2 px-3 py-1 text-sm hover:bg-border"
      title="Download as CSV (opens in Excel or Google Sheets)"
    >
      ↓ {label}
    </button>
  );
}
