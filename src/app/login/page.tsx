"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/browser";
import { Logo } from "@/components/Logo";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) {
      setError(error.message);
      setState("error");
    } else {
      setState("sent");
    }
  }

  return (
    <main className="grid flex-1 place-items-center p-6">
      <div className="w-full max-w-sm space-y-6">
        <Logo />
        <div>
          <h1 className="text-2xl font-semibold">Sign in</h1>
          <p className="mt-1 text-sm text-muted">We&apos;ll email you a magic link.</p>
        </div>
        {state === "sent" ? (
          <p className="rounded-lg border border-border bg-surface p-4 text-sm">
            Check <b>{email}</b> for your sign-in link.
          </p>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 outline-none focus:border-muted"
            />
            <button
              disabled={state === "sending"}
              className="w-full rounded-lg bg-accent px-3 py-2 font-medium text-black disabled:opacity-50"
            >
              {state === "sending" ? "Sending…" : "Send magic link"}
            </button>
            {state === "error" && <p className="text-sm text-bad">{error}</p>}
          </form>
        )}
      </div>
    </main>
  );
}
