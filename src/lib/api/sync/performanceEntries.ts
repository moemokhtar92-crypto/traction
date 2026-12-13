/**
 * Performance log: Firestore /users/{uid}/performanceEntries/{entryId} <-> performance_entries.
 *
 * These are the planner's own numbers (CSV uploads and manual entries, across ad and
 * CRM channels). They are kept separate from Traction's synced ad data, which
 * comes straight from the platforms; launches report both side by side.
 */

import "server-only";
import { z } from "zod";
import { firestoreTimestamp, optionalText } from "@/lib/api/sync/firestore";
import type { SyncResource } from "@/lib/api/sync/resource";

export const PerformanceEntryDoc = z.object({
  userId: z.string().optional(),
  projectId: optionalText(128),
  channel: z.string().trim().min(1).max(60),
  track: z.enum(["MEDIA", "CRM"]),
  campaignName: z.string().trim().min(1).max(140),
  dateLabel: optionalText(40),
  sourceType: z.enum(["CSV_UPLOAD", "MANUAL"]),
  importBatchName: optionalText(120),
  spend: z.number().min(0).default(0),
  revenue: z.number().min(0).default(0),
  impressions: z.number().min(0).default(0),
  clicks: z.number().min(0).default(0),
  conversions: z.number().min(0).default(0),
  createdAt: firestoreTimestamp,
  updatedAt: firestoreTimestamp,
});

type EntryInput = z.output<typeof PerformanceEntryDoc>;

export interface EntryRow {
  id: string;
  external_id: string;
  launch_external_id: string | null;
  channel: string;
  track: string;
  campaign_name: string;
  date_label: string | null;
  source_type: string;
  import_batch_name: string | null;
  spend: number | string;
  revenue: number | string;
  impressions: number | string;
  clicks: number | string;
  conversions: number | string;
  source_created_at: string | null;
  synced_at: string;
}

function toRow(ownerId: string, externalId: string, d: EntryInput) {
  return {
    owner_id: ownerId,
    source: "traction_launch",
    external_id: externalId,
    launch_external_id: d.projectId,
    channel: d.channel,
    track: d.track,
    campaign_name: d.campaignName,
    date_label: d.dateLabel,
    source_type: d.sourceType,
    import_batch_name: d.importBatchName,
    spend: d.spend,
    revenue: d.revenue,
    impressions: d.impressions,
    clicks: d.clicks,
    conversions: d.conversions,
    source_created_at: d.createdAt,
    source_updated_at: d.updatedAt,
    synced_at: new Date().toISOString(),
  };
}

const ratio = (a: number, b: number, digits = 4) => (b > 0 ? Math.round((a / b) * 10 ** digits) / 10 ** digits : null);

export async function serializeEntries(rows: EntryRow[]) {
  return rows.map((e) => {
    const [spend, revenue, impressions, clicks, conversions] = [e.spend, e.revenue, e.impressions, e.clicks, e.conversions].map(Number);
    return {
      id: e.external_id,
      traction_id: e.id,
      launch_id: e.launch_external_id,
      channel: e.channel,
      track: e.track,
      campaign_name: e.campaign_name,
      date_label: e.date_label,
      source_type: e.source_type,
      import_batch_name: e.import_batch_name,
      spend,
      revenue,
      impressions,
      clicks,
      conversions,
      roas: ratio(revenue, spend, 3),
      cpa: ratio(spend, conversions, 2),
      ctr: ratio(clicks, impressions, 5),
      source_created_at: e.source_created_at,
      synced_at: e.synced_at,
    };
  });
}

export type PerformanceEntry = Awaited<ReturnType<typeof serializeEntries>>[number];

export const performanceEntriesResource: SyncResource<typeof PerformanceEntryDoc, PerformanceEntry> = {
  label: "performance entry",
  table: "performance_entries",
  columns:
    "id, external_id, launch_external_id, channel, track, campaign_name, date_label, source_type, import_batch_name, spend, revenue, impressions, clicks, conversions, source_created_at, synced_at",
  schema: PerformanceEntryDoc,
  toRow,
  serialize: serializeEntries,
  filter: (q, p) => {
    if (p.get("launch_id")) q = q.eq("launch_external_id", p.get("launch_id"));
    if (p.get("track")) q = q.eq("track", p.get("track")!.toUpperCase());
    if (p.get("channel")) q = q.eq("channel", p.get("channel"));
    if (p.get("batch")) q = q.eq("import_batch_name", p.get("batch"));
    return q;
  },
  order: { column: "source_created_at", ascending: false },
};
