/**
 * Helpers for accepting Firestore documents from Traction Launch as-is.
 *
 * Android and Web send each document exactly as stored in Firestore (camelCase
 * keys, same enums). These helpers absorb the differences between SDKs, e.g.
 * timestamps arrive as epoch ms, ISO strings, or { seconds, nanoseconds } objects.
 */

import "server-only";
import { z } from "zod";

/** Firestore document ids: letters, digits, - and _ (Firestore auto-ids are 20 chars). */
export const DOC_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Any timestamp shape a Firestore SDK produces, normalised to an ISO string (or null):
 * epoch ms number, ISO string, { seconds, nanoseconds } (Web/Kotlin SDK toJSON),
 * { _seconds, _nanoseconds } (Admin SDK in Cloud Functions).
 */
export const firestoreTimestamp = z
  .union([
    z.number(),
    z.string(),
    z.object({ seconds: z.number(), nanoseconds: z.number().optional() }),
    z.object({ _seconds: z.number(), _nanoseconds: z.number().optional() }),
  ])
  .nullish()
  .transform((v) => {
    if (v === null || v === undefined) return null;
    if (typeof v === "number") return v > 0 ? new Date(v).toISOString() : null;
    if (typeof v === "string") {
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const seconds = "seconds" in v ? v.seconds : v._seconds;
    return new Date(seconds * 1000).toISOString();
  });

/** Empty strings become null, so "" and missing mean the same thing in Traction. */
export const optionalText = (max: number) =>
  z
    .string()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

/** Epoch ms -> { at: ISO timestamp, date: YYYY-MM-DD in the business timezone }. 0 means "no date". */
export function epochToDate(ms: number | null | undefined, timeZone = "Africa/Cairo") {
  if (!ms || ms <= 0) return { at: null, date: null };
  const d = new Date(ms);
  // en-CA formats as YYYY-MM-DD
  const date = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return { at: d.toISOString(), date };
}

/**
 * Numeric value from a typed KPI target: "3.5x" -> 3.5, "$25" -> 25, "EGP 1,200" -> 1200,
 * "24%" -> 0.24 (percentages become fractions, matching Traction's rates). Null if no number.
 */
export function parseKpiTarget(text: string | null | undefined) {
  if (!text) return null;
  const match = text.replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  if (!match) return null;
  const n = Number(match[0]);
  return text.includes("%") ? n / 100 : n;
}
