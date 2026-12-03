"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/browser";
import { BUILTIN_PRESETS, METRICS, metricDef, type MetricKey } from "@/lib/metrics";

export interface Preset {
  id: string;
  name: string;
  columns: MetricKey[];
  builtin: boolean;
}

const valid = (cols: string[]) => cols.filter((c) => METRICS.some((m) => m.key === c)) as MetricKey[];

/** Last state per table (which preset, which columns), remembered in this browser. */
function loadLocal(key: string): { presetId: string | null; cols: MetricKey[] } | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // older format was a plain array of columns
    if (Array.isArray(parsed)) return { presetId: null, cols: valid(parsed) };
    const cols = valid(parsed.cols ?? []);
    return cols.length ? { presetId: parsed.presetId ?? null, cols } : null;
  } catch {
    return null;
  }
}

function saveLocal(key: string, presetId: string | null, cols: MetricKey[]) {
  try {
    localStorage.setItem(key, JSON.stringify({ presetId, cols }));
  } catch {
    // storage unavailable: choice just isn't remembered
  }
}

/**
 * Column state for one table: current columns, the preset they came from,
 * built-in presets plus your saved ones (stored in your account).
 */
export function useColumnPresets(storageKey: string, fallback: MetricKey[]) {
  const [cols, setColsState] = useState<MetricKey[]>(fallback);
  const [presetId, setPresetId] = useState<string | null>(null);
  const [mine, setMine] = useState<Preset[]>([]);
  const [error, setError] = useState("");

  const builtins: Preset[] = BUILTIN_PRESETS.map((p) => ({ ...p, builtin: true }));
  const all = [...builtins, ...mine];

  const refresh = useCallback(async () => {
    const { data, error } = await createClient().from("column_presets").select("id, name, columns").order("name");
    if (error) setError(error.message);
    else setMine((data ?? []).map((p) => ({ id: p.id, name: p.name, columns: valid(p.columns), builtin: false })));
  }, []);

  useEffect(() => {
    const saved = loadLocal(storageKey);
    if (saved) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring a saved preference after mount
      setColsState(saved.cols);
      setPresetId(saved.presetId);
    }
    refresh();
  }, [storageKey, refresh]);

  function setCols(next: MetricKey[], fromPreset: string | null = null) {
    setColsState(next);
    setPresetId(fromPreset);
    saveLocal(storageKey, fromPreset, next);
  }

  function apply(id: string) {
    const p = all.find((x) => x.id === id);
    if (p) setCols(p.columns, p.id);
  }

  async function saveAs(name: string) {
    setError("");
    const { data, error } = await createClient()
      .from("column_presets")
      .upsert({ name: name.trim(), columns: cols, updated_at: new Date().toISOString() }, { onConflict: "owner_id,name" })
      .select("id")
      .single();
    if (error) return setError(error.message);
    await refresh();
    setPresetId(data.id);
    saveLocal(storageKey, data.id, cols);
  }

  async function update(id: string) {
    setError("");
    const { error } = await createClient()
      .from("column_presets")
      .update({ columns: cols, updated_at: new Date().toISOString() })
      .eq("id", id);
    if (error) return setError(error.message);
    await refresh();
    setPresetId(id);
    saveLocal(storageKey, id, cols);
  }

  async function remove(id: string) {
    setError("");
    const { error } = await createClient().from("column_presets").delete().eq("id", id);
    if (error) return setError(error.message);
    if (presetId === id) setPresetId(null);
    await refresh();
  }

  const active = all.find((p) => p.id === presetId) ?? null;
  const modified = !!active && active.columns.join() !== cols.join();

  return { cols, setCols, presetId, active, modified, builtins, mine, apply, saveAs, update, remove, error };
}

export type ColumnPresetsState = ReturnType<typeof useColumnPresets>;

/** Toolbar control: preset dropdown + "Edit columns" panel (choose, reorder, save). */
export function ColumnControls({ state }: { state: ColumnPresetsState }) {
  const { cols, setCols, presetId, active, modified, builtins, mine, apply, saveAs, update, remove, error } = state;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const toggle = (k: MetricKey) => setCols(cols.includes(k) ? cols.filter((c) => c !== k) : [...cols, k]);
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= cols.length) return;
    const next = [...cols];
    [next[i], next[j]] = [next[j], next[i]];
    setCols(next);
  };

  const groups = [...new Set(METRICS.map((m) => m.group))];
  const selectValue = presetId && !modified ? presetId : "__custom";
  const sel = "rounded-lg border border-border bg-surface-2 px-2 py-1 text-sm";

  return (
    <div className="relative flex items-center gap-2" ref={ref}>
      <select value={selectValue} onChange={(e) => e.target.value !== "__custom" && apply(e.target.value)} className={sel} aria-label="Column preset">
        <option value="__custom">{active && modified ? `${active.name} (edited)` : "Custom columns"}</option>
        <optgroup label="Presets">
          {builtins.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </optgroup>
        {mine.length > 0 && (
          <optgroup label="My presets">
            {mine.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      <button onClick={() => setOpen((o) => !o)} className="rounded-lg border border-border bg-surface-2 px-3 py-1 text-sm hover:bg-border">
        Edit columns
      </button>

      {open && (
        <div className="absolute right-0 top-9 z-30 flex max-h-[520px] w-[560px] max-w-[90vw] flex-col rounded-xl border border-border bg-surface-2 shadow-2xl">
          <div className="grid flex-1 grid-cols-2 overflow-hidden">
            <div className="overflow-y-auto border-r border-border p-3">
              <div className="mb-2 text-xs uppercase tracking-wide text-muted">Available metrics</div>
              {groups.map((g) => (
                <div key={g} className="mb-3">
                  <div className="mb-1 text-xs font-medium text-muted">{g}</div>
                  {METRICS.filter((m) => m.group === g).map((m) => (
                    <label key={m.key} className="flex items-center gap-2 py-0.5 text-sm" title={m.hint}>
                      <input type="checkbox" checked={cols.includes(m.key)} onChange={() => toggle(m.key)} className="accent-white" />
                      {m.label}
                    </label>
                  ))}
                </div>
              ))}
            </div>
            <div className="overflow-y-auto p-3">
              <div className="mb-2 text-xs uppercase tracking-wide text-muted">Your columns, in order ({cols.length})</div>
              {cols.length === 0 && <div className="text-sm text-muted">Pick metrics on the left.</div>}
              {cols.map((c, i) => (
                <div key={c} className="group flex items-center gap-1 rounded px-1 py-0.5 text-sm hover:bg-surface">
                  <span className="w-5 text-xs text-muted">{i + 1}</span>
                  <span className="flex-1">{metricDef(c).label}</span>
                  <button onClick={() => move(i, -1)} disabled={i === 0} className="px-1 text-muted hover:text-foreground disabled:opacity-20" aria-label="Move up">
                    ↑
                  </button>
                  <button onClick={() => move(i, 1)} disabled={i === cols.length - 1} className="px-1 text-muted hover:text-foreground disabled:opacity-20" aria-label="Move down">
                    ↓
                  </button>
                  <button onClick={() => toggle(c)} className="px-1 text-muted hover:text-bad" aria-label="Remove">
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2 border-t border-border p-3">
            {active && !active.builtin && modified && (
              <button onClick={() => update(active.id)} className="w-full rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-surface">
                Update &ldquo;{active.name}&rdquo; with these columns
              </button>
            )}
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!name.trim() || cols.length === 0) return;
                await saveAs(name);
                setName("");
              }}
            >
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Name this preset, e.g. Weekly client report"
                className="flex-1 rounded-lg border border-border bg-surface px-2 py-1.5 text-sm outline-none focus:border-muted"
              />
              <button disabled={!name.trim() || cols.length === 0} className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-black disabled:opacity-40">
                Save preset
              </button>
            </form>
            {mine.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                <span className="text-xs text-muted">My presets:</span>
                {mine.map((p) => (
                  <span key={p.id} className="flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs">
                    <button onClick={() => apply(p.id)} className="hover:underline">
                      {p.name}
                    </button>
                    <button
                      onClick={() => window.confirm(`Delete preset "${p.name}"?`) && remove(p.id)}
                      className="text-muted hover:text-bad"
                      aria-label={`Delete ${p.name}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
            {error && <div className="text-xs text-bad">{error}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
