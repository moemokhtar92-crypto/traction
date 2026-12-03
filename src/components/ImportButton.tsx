"use client";

import { useFormStatus } from "react-dom";

/** Submit button that shows progress while its server action runs. */
export function ImportButton({
  formAction,
  label,
  pendingLabel,
  name,
  value,
  variant = "secondary",
}: {
  formAction: (formData: FormData) => Promise<void>;
  label: string;
  pendingLabel: string;
  name?: string;
  value?: string;
  variant?: "primary" | "secondary";
}) {
  const { pending, action } = useFormStatus();
  const mine = pending && action === formAction;
  const cls =
    variant === "primary"
      ? "rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-black disabled:opacity-50"
      : "rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm hover:bg-border disabled:opacity-50";
  return (
    <button formAction={formAction} name={name} value={value} disabled={pending} className={cls}>
      {mine ? pendingLabel : label}
    </button>
  );
}
