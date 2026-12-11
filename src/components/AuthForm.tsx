"use client";
import Link from "next/link";
import { useState } from "react";
import { APP_NAME } from "@/lib/brand";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch(`/api/auth/${mode}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) window.location.href = "/";
    else {
      setError(data.error ?? "Something went wrong");
      setBusy(false);
    }
  }

  const field =
    "w-full rounded-xl border border-black/10 bg-transparent px-3 py-2.5 text-[16px] outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 dark:border-white/15";

  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{APP_NAME}</h1>
          <p className="mt-1 text-sm text-neutral-500">{mode === "login" ? "Sign in to your reminders." : "Create your account."}</p>
        </div>
        <input className={field} type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input
          className={field}
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          placeholder={mode === "login" ? "Password" : "Password (8+ characters)"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={mode === "signup" ? 8 : undefined}
          required
        />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button disabled={busy} className="w-full rounded-xl bg-teal-600 py-2.5 font-medium text-white disabled:opacity-50">
          {busy ? "…" : mode === "login" ? "Sign in" : "Create account"}
        </button>
        <p className="text-center text-sm text-neutral-500">
          {mode === "login" ? (
            <>New here? <Link className="text-teal-600" href="/signup">Create an account</Link></>
          ) : (
            <>Have an account? <Link className="text-teal-600" href="/login">Sign in</Link></>
          )}
        </p>
      </form>
    </main>
  );
}
