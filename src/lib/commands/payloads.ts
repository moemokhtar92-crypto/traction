/**
 * Payload rules for commands sent to Traction Launch.
 *
 * Unlike the sync schemas (which are lenient about what they receive), these produce
 * documents Traction Launch can write to Firestore AS-IS under its security rules:
 * exact camelCase keys, Firestore types, strings never null (empty = ""), enums exact.
 * The apps add userId, createdAt and updatedAt themselves.
 */

import { z } from "zod";

const str = (max: number) => z.string().max(max);

/** Every writable field per collection, with no defaults (used for partial updates). */
const PROJECT_FIELDS = {
  title: z.string().trim().min(1).max(120),
  scope: z.enum(["MEDIA_ONLY", "CRM_ONLY", "HYBRID"]),
  status: z.enum(["DRAFT", "QA", "READY", "LIVE", "DONE"]),
  priority: z.enum(["FOCUS", "NORMAL", "LATER"]),
  channels: z.array(z.string().trim().min(1).max(60)).max(12),
  lifecycleStage: z.enum(["", "ONBOARDING", "ACTIVATION", "RETENTION", "UPSELL", "WINBACK"]),
  audienceOrTrigger: str(300),
  launchDateEpochMs: z.number().int().min(0),
  /** Last day of the flight. Optional: older app versions may not know this field. */
  endDateEpochMs: z.number().int().min(0),
  plannedBudget: z.number().min(0),
  actualSpend: z.number().min(0),
  kpiMetric: str(40),
  kpiTarget: str(40),
  utmBaseUrl: str(300),
  utmSource: str(80),
  utmMedium: str(80),
  utmCampaign: str(120),
  utmContent: str(120),
  checklist: z
    .array(z.object({ id: z.string().min(1).max(100), label: z.string().trim().min(1).max(200), category: str(60), done: z.boolean() }).strict())
    .max(30),
  notes: str(2000),
};

const BRIEF_FIELDS = {
  projectId: str(128),
  platform: z.enum(["META", "TIKTOK", "GOOGLE", "YOUTUBE", "LINKEDIN"]),
  title: z.string().trim().min(1).max(120),
  format: str(60),
  angle: str(80),
  targetPersona: str(200),
  hook: str(400),
  bodyScript: str(2000),
  cta: str(120),
  status: z.enum(["IDEA", "SCRIPTING", "PRODUCTION", "TESTING", "WINNER"]),
};

const ENTRY_FIELDS = {
  projectId: str(128),
  channel: z.string().trim().min(1).max(60),
  track: z.enum(["MEDIA", "CRM"]),
  campaignName: z.string().trim().min(1).max(140),
  dateLabel: str(40),
  sourceType: z.enum(["CSV_UPLOAD", "MANUAL"]),
  importBatchName: str(120),
  spend: z.number().min(0),
  revenue: z.number().min(0),
  impressions: z.number().min(0),
  clicks: z.number().min(0),
  conversions: z.number().min(0),
};

/** Full documents for "create": required fields must be given, the rest get Firestore-safe defaults. */
const CREATE = {
  projects: z
    .object({
      ...PROJECT_FIELDS,
      status: PROJECT_FIELDS.status.default("DRAFT"),
      priority: PROJECT_FIELDS.priority.default("NORMAL"),
      channels: PROJECT_FIELDS.channels.default([]),
      lifecycleStage: PROJECT_FIELDS.lifecycleStage.default(""),
      audienceOrTrigger: PROJECT_FIELDS.audienceOrTrigger.default(""),
      launchDateEpochMs: PROJECT_FIELDS.launchDateEpochMs.default(0),
      // No default: only sent when set, so apps without the field still accept the plan
      endDateEpochMs: PROJECT_FIELDS.endDateEpochMs.optional(),
      plannedBudget: PROJECT_FIELDS.plannedBudget.default(0),
      actualSpend: PROJECT_FIELDS.actualSpend.default(0),
      kpiMetric: PROJECT_FIELDS.kpiMetric.default(""),
      kpiTarget: PROJECT_FIELDS.kpiTarget.default(""),
      utmBaseUrl: PROJECT_FIELDS.utmBaseUrl.default(""),
      utmSource: PROJECT_FIELDS.utmSource.default(""),
      utmMedium: PROJECT_FIELDS.utmMedium.default(""),
      utmCampaign: PROJECT_FIELDS.utmCampaign.default(""),
      utmContent: PROJECT_FIELDS.utmContent.default(""),
      checklist: PROJECT_FIELDS.checklist.default([]),
      notes: PROJECT_FIELDS.notes.default(""),
    })
    .strict(),
  creativeBriefs: z
    .object({
      ...BRIEF_FIELDS,
      projectId: BRIEF_FIELDS.projectId.default(""),
      format: BRIEF_FIELDS.format.default(""),
      angle: BRIEF_FIELDS.angle.default(""),
      targetPersona: BRIEF_FIELDS.targetPersona.default(""),
      hook: BRIEF_FIELDS.hook.default(""),
      bodyScript: BRIEF_FIELDS.bodyScript.default(""),
      cta: BRIEF_FIELDS.cta.default(""),
      status: BRIEF_FIELDS.status.default("IDEA"),
    })
    .strict(),
  performanceEntries: z
    .object({
      ...ENTRY_FIELDS,
      projectId: ENTRY_FIELDS.projectId.default(""),
      dateLabel: ENTRY_FIELDS.dateLabel.default(""),
      sourceType: ENTRY_FIELDS.sourceType.default("MANUAL"),
      importBatchName: ENTRY_FIELDS.importBatchName.default(""),
      spend: ENTRY_FIELDS.spend.default(0),
      revenue: ENTRY_FIELDS.revenue.default(0),
      impressions: ENTRY_FIELDS.impressions.default(0),
      clicks: ENTRY_FIELDS.clicks.default(0),
      conversions: ENTRY_FIELDS.conversions.default(0),
    })
    .strict(),
};

/** Partial field sets for "update": only the keys you send are changed (Firestore merge). */
const UPDATE = {
  projects: z.object(PROJECT_FIELDS).partial().strict(),
  creativeBriefs: z.object(BRIEF_FIELDS).partial().strict(),
  performanceEntries: z.object(ENTRY_FIELDS).partial().strict(),
};

const ChecklistAdd = z
  .object({
    items: z
      .array(z.object({ label: z.string().trim().min(1).max(200), category: str(60).default("") }).strict())
      .min(1)
      .max(30),
  })
  .strict();

export const COLLECTIONS = ["projects", "creativeBriefs", "performanceEntries"] as const;
export type Collection = (typeof COLLECTIONS)[number];
export const OPS = ["create", "update", "delete", "add_checklist_items"] as const;
export type Op = (typeof OPS)[number];

export const CommandInput = z.object({
  collection: z.enum(COLLECTIONS),
  op: z.enum(OPS),
  target_id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/).nullish(),
  payload: z.record(z.string(), z.unknown()).default({}),
  note: z.string().max(300).nullish(),
  traction_meta: z
    .object({
      link_client_id: z.uuid().optional(),
      link_campaign_ids: z.array(z.string().regex(/^\d{1,30}$/)).max(50).optional(),
    })
    .strict()
    .default({}),
});
export type CommandInput = z.input<typeof CommandInput>;

/** Short random id for checklist items, in the same style as Firestore auto-ids. */
export function newItemId() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => chars[b % chars.length]).join("");
}

/**
 * Validates a command and returns it normalized (defaults filled, checklist ids assigned),
 * or an error message naming the problem field.
 */
export function normalizeCommand(raw: unknown):
  | { ok: true; value: { collection: Collection; op: Op; target_id: string | null; payload: Record<string, unknown>; note: string | null; traction_meta: Record<string, unknown> } }
  | { ok: false; error: string } {
  const base = CommandInput.safeParse(raw);
  if (!base.success) return { ok: false, error: describe(base.error) };
  const c = base.data;
  if (c.op !== "create" && !c.target_id) return { ok: false, error: "target_id: required for update, delete and add_checklist_items" };
  if (c.op === "add_checklist_items" && c.collection !== "projects") return { ok: false, error: "add_checklist_items only applies to projects" };
  if (c.op !== "create" && (c.traction_meta.link_client_id || c.traction_meta.link_campaign_ids))
    return { ok: false, error: "traction_meta links are only for create (link existing plans in Traction directly)" };

  let payload: Record<string, unknown> = {};
  if (c.op === "create") {
    const p = CREATE[c.collection].safeParse(c.payload);
    if (!p.success) return { ok: false, error: describe(p.error, "payload") };
    payload = p.data;
  } else if (c.op === "update") {
    const p = UPDATE[c.collection].safeParse(c.payload);
    if (!p.success) return { ok: false, error: describe(p.error, "payload") };
    if (Object.keys(p.data).length === 0) return { ok: false, error: "payload: send at least one field to update" };
    payload = p.data;
  } else if (c.op === "add_checklist_items") {
    const p = ChecklistAdd.safeParse(c.payload);
    if (!p.success) return { ok: false, error: describe(p.error, "payload") };
    payload = { items: p.data.items.map((i) => ({ id: newItemId(), label: i.label, category: i.category, done: false })) };
  }
  return {
    ok: true,
    value: { collection: c.collection, op: c.op, target_id: c.target_id ?? null, payload, note: c.note ?? null, traction_meta: c.traction_meta },
  };
}

function describe(error: z.ZodError, prefix = "") {
  const issue = error.issues[0];
  const path = [prefix, ...issue.path.map(String)].filter(Boolean).join(".");
  return `${path || "body"}: ${issue.message}`;
}
