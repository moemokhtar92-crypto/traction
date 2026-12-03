"use client";

import { downloadCsv } from "@/lib/csv";
import { ExportButton } from "@/components/ExportButton";

type Cell = string | number | null;

/** Clients overview as CSV: one row per client, current vs previous period. */
export function OverviewExport({ filename, headers, rows }: { filename: string; headers: string[]; rows: Cell[][] }) {
  return <ExportButton onExport={() => downloadCsv(filename, headers, rows)} />;
}
