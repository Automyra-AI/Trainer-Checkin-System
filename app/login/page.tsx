"use client";

import { motion } from "framer-motion";
import { AlertCircle, Eye, EyeOff, Loader2, LockKeyhole, Mail, QrCode } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { Button } from "@/components/ui";
import type { ApiResponse } from "@/lib/types";

// Only allow same-site relative paths, so ?next= can't send someone off-site.
function safeNext(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/dashboard";
  return value;
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError("");
    setSubmitting(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });
      const json = (await response.json().catch(() => null)) as ApiResponse | null;
      if (!json?.success) throw new Error(json && !json.success ? json.error : "Unable to sign in");
      router.replace(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in");
      setPassword("");
      setSubmitting(false);
    }
  };

  return (
    <main className="grid min-h-screen place-items-center px-5 py-10">
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: "easeOut" }}
        className="w-full max-w-md overflow-hidden rounded-lg bg-white shadow-glass ring-1 ring-line"
      >
        <div className="h-2 bg-red-600" />
        <div className="relative bg-black px-8 py-8 text-white">
          <div className="pointer-events-none absolute inset-0 opacity-25 [background-image:linear-gradient(rgba(255,255,255,.14)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.1)_1px,transparent_1px)] [background-size:28px_28px]" />
          <div className="relative">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-md bg-red-600 shadow-lg">
              <QrCode className="h-6 w-6" aria-hidden />
            </span>
            <p className="mt-5 text-xs font-semibold uppercase tracking-[0.18em] text-red-300">Trainer Attendance</p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight">Sign in to the dashboard</h1>
            <p className="mt-2 text-sm text-slate-300">Admin access for managing clients, sessions and check-ins.</p>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-5 px-8 py-8" noValidate>
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md bg-red-50 px-3 py-2.5 text-sm text-red-700 ring-1 ring-red-100"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label htmlFor="email" className="text-sm font-medium text-ink">
              Email
            </label>
            <div className="relative mt-1.5">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                id="email"
                type="email"
                autoComplete="username"
                autoFocus
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                className="focus-ring h-11 w-full rounded-md border border-line bg-white pl-9 pr-3 text-sm shadow-sm transition placeholder:text-slate-400 hover:border-slate-300"
              />
            </div>
          </div>

          <div>
            <label htmlFor="password" className="text-sm font-medium text-ink">
              Password
            </label>
            <div className="relative mt-1.5">
              <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
                className="focus-ring h-11 w-full rounded-md border border-line bg-white pl-9 pr-11 text-sm shadow-sm transition placeholder:text-slate-400 hover:border-slate-300"
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="focus-ring absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded text-slate-500 hover:bg-cloud hover:text-ink"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <Button type="submit" className="h-11 w-full" disabled={submitting || !email.trim() || !password}>
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Signing in...
              </>
            ) : (
              "Sign in"
            )}
          </Button>
        </form>
      </motion.section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
