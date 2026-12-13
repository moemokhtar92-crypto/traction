/**
 * Outbox: everything Traction (or Claude, or an API caller) has asked Traction Launch
 * to do, with its status. Pending commands can be cancelled until an app claims them.
 */
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { COMMAND_COLUMNS, type CommandRow } from "@/lib/commands/queue";
import { cancelCommandAction } from "@/app/commandActions";
import { Breadcrumbs } from "@/components/ReportView";

export default function OutboxPage({ searchParams }: PageProps<"/launches/outbox">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface" />}>
      <Outbox searchParams={searchParams} />
    </Suspense>
  );
}

const STATUS_TONE: Record<string, string> = {
  pending: "text-warn",
  claimed: "text-accent",
  applied: "text-good",
  failed: "text-bad",
  cancelled: "text-muted",
};

const OP_LABEL: Record<string, string> = {
  create: "Create",
  update: "Update",
  delete: "Delete",
  add_checklist_items: "Add checklist items",
};

const COLLECTION_LABEL: Record<string, string> = { projects: "launch plan", creativeBriefs: "creative brief", performanceEntries: "performance entry" };

/** One-line human summary of what a command does. */
function describe(c: CommandRow) {
  const p = c.payload as Record<string, unknown>;
  if (c.op === "add_checklist_items") return `${(p.items as unknown[]).length} item(s): ${(p.items as { label: string }[]).map((i) => i.label).join(", ")}`;
  if (c.op === "update") return Object.entries(p).map(([k, v]) => `${k} → ${String(v)}`).join(", ");
  if (typeof p.title === "string") return p.title;
  if (typeof p.campaignName === "string") return p.campaignName;
  return c.target_id ?? "";
}

async function Outbox({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const sp = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.from("launch_commands").select(COMMAND_COLUMNS).order("created_at", { ascending: false }).limit(100);
  const commands = (data ?? []) as CommandRow[];
  const waiting = commands.filter((c) => c.status === "pending" || c.status === "claimed").length;

  return (
    <div className="max-w-5xl space-y-6">
      <Breadcrumbs items={[{ label: "Launches", href: "/launches" }, { label: "Outbox" }]} />
      <div>
        <h1 className="text-2xl font-semibold">Outbox to Traction Launch</h1>
        <p className="text-sm text-muted">
          Actions wait here until the Android or Web app is open, then get applied within about a minute. {waiting} waiting.
        </p>
      </div>
      {sp.queued && (
        <div className="rounded-lg border border-border bg-surface px-4 py-3 text-sm text-good">
          Queued. Open Traction Launch (Android or Web) and it will be applied within a minute.
        </div>
      )}
      {commands.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted">
          Nothing sent yet. <Link href="/launches/new" className="underline">Create a launch plan</Link>.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead className="bg-surface text-left text-xs uppercase text-muted">
              <tr>
                <th className="px-4 py-3">Action</th>
                <th className="px-3 py-3">Details</th>
                <th className="px-3 py-3">From</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">When</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody>
              {commands.map((c) => (
                <tr key={c.id} className="border-t border-border align-top">
                  <td className="whitespace-nowrap px-4 py-3">
                    {OP_LABEL[c.op]} {COLLECTION_LABEL[c.collection]}
                  </td>
                  <td className="max-w-md px-3 py-3 text-muted">
                    <div className="truncate" title={describe(c)}>
                      {describe(c)}
                    </div>
                    {c.error && <div className="text-xs text-bad">{c.error}</div>}
                  </td>
                  <td className="px-3 py-3 text-muted">{c.created_by}</td>
                  <td className={`px-3 py-3 ${STATUS_TONE[c.status]}`}>
                    {c.status}
                    {c.claimed_by && c.status !== "pending" && <div className="text-xs text-muted">{c.claimed_by}</div>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs text-muted">{new Date(c.applied_at ?? c.created_at).toLocaleString()}</td>
                  <td className="px-3 py-3 text-right">
                    {c.status === "pending" && (
                      <form action={cancelCommandAction}>
                        <input type="hidden" name="id" value={c.id} />
                        <button className="text-xs text-muted underline hover:text-bad">Cancel</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
