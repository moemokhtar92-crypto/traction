import { createClientAction } from "@/app/actions";
import { Field } from "@/components/Field";

export default function NewClientPage() {
  return (
    <div className="max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">New client</h1>
        <p className="text-sm text-muted">Who they are and what &quot;good&quot; looks like. You can change targets later.</p>
      </div>
      <form action={createClientAction} className="space-y-4 rounded-xl border border-border bg-surface p-5">
        <Field label="Client name" name="name" required placeholder="Aleena" />
        <div className="grid grid-cols-2 gap-4">
          <Field label="Industry" name="industry" placeholder="Fashion e-commerce" />
          <Field label="Website" name="website" placeholder="https://…" />
        </div>
        <label className="block">
          <span className="text-sm text-muted">Currency</span>
          <select name="currency" defaultValue="USD" className="mt-1 w-full rounded-lg border border-border bg-surface-2 px-3 py-2">
            {["USD", "EGP", "SAR", "AED", "GBP", "EUR"].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>

        <div className="border-t border-border pt-4">
          <div className="mb-3 text-sm font-medium">KPI targets</div>
          <label className="mb-4 block">
            <span className="text-sm text-muted">Primary metric</span>
            <select name="primary_metric" defaultValue="cpa" className="mt-1 w-full rounded-lg border border-border bg-surface-2 px-3 py-2">
              <option value="cpa">CPA (cost per purchase)</option>
              <option value="roas">ROAS</option>
              <option value="cpl">CPL (cost per lead)</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Target CPA" name="target_cpa" type="number" step="0.01" />
            <Field label="Target ROAS" name="target_roas" type="number" step="0.01" />
            <Field label="Target CPL" name="target_cpl" type="number" step="0.01" />
            <Field label="Monthly budget" name="monthly_budget" type="number" step="1" />
          </div>
        </div>

        <button className="rounded-lg bg-accent px-4 py-2 font-medium text-black">Create client</button>
      </form>
    </div>
  );
}
