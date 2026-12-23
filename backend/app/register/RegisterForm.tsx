"use client";

import { useState } from "react";
import { CheckCircle2, Circle, Eye, EyeOff, MailCheck } from "lucide-react";
import { getPasswordChecks, validateNewPassword } from "@/app/lib/password_core.mjs";

export default function RegisterForm() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [pendingState, setPendingState] = useState<{
    message: string;
    emailDeliveryConfigured: boolean;
    emailDelivered: boolean;
  } | null>(null);
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const checks = getPasswordChecks(password, confirmPassword);
  const validation = validateNewPassword(password, confirmPassword, email);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      setError("Enter your full name (at least 2 characters).");
      return;
    }
    if (!validation.valid) {
      setError(validation.error);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, email, password, confirmPassword }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: string;
        emailDeliveryConfigured?: boolean;
        emailDelivered?: boolean;
      };
      if (!res.ok || !body.ok) {
        setError(body.error ?? "Could not complete registration.");
        return;
      }
      setPendingState({
        message: body.message ?? "Please verify your email address before signing in.",
        emailDeliveryConfigured: Boolean(body.emailDeliveryConfigured),
        emailDelivered: Boolean(body.emailDelivered),
      });
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  async function onResend() {
    setResending(true);
    setResendStatus(null);
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        emailDeliveryConfigured?: boolean;
      };
      if (!res.ok) {
        setResendStatus(body.error ?? "Could not resend verification email.");
        return;
      }
      setResendStatus(
        body.emailDeliveryConfigured === false
          ? "Token refreshed, but outbound email delivery is not configured (set RESEND_API_KEY and EMAIL_FROM)."
          : body.message ?? "Verification email request processed."
      );
    } catch {
      setResendStatus("Could not reach the server.");
    } finally {
      setResending(false);
    }
  }

  if (pendingState) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef3fe] text-[#315ee7]">
            <MailCheck className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-[#172b4d]">Verify your email</h2>
            <p className="mt-1 text-sm text-slate-600">{pendingState.message}</p>
          </div>
        </div>

        {!pendingState.emailDeliveryConfigured && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Email delivery is not configured in this environment yet (`RESEND_API_KEY` and{" "}
            `EMAIL_FROM` are required to send verification emails).
          </p>
        )}

        {pendingState.emailDeliveryConfigured && !pendingState.emailDelivered && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            We could not deliver the verification email right now. Please click &ldquo;Resend verification email&rdquo; below to try again.
          </p>
        )}

        {resendStatus && (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
            {resendStatus}
          </p>
        )}

        <button
          type="button"
          onClick={onResend}
          disabled={resending}
          className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-[#172b4d] hover:bg-slate-50 disabled:opacity-60"
        >
          {resending ? "Sending…" : "Resend verification email"}
        </button>

        <a
          href="/login"
          className="text-center text-sm font-semibold text-[#315ee7] hover:underline"
        >
          Back to sign in
        </a>
      </div>
    );
  }

  const input =
    "w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#315ee7] focus:ring-2 focus:ring-[#315ee7]/20";

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        Full name
        <input
          type="text"
          autoComplete="name"
          required
          minLength={2}
          maxLength={120}
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          className={input}
        />
      </label>

      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        Email
        <input
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={input}
        />
      </label>

      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        Password
        <div className="relative">
          <input
            type={showPw ? "text" : "password"}
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${input} pr-10`}
          />
          <button
            type="button"
            onClick={() => setShowPw((v) => !v)}
            aria-label={showPw ? "Hide password" : "Show password"}
            className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
          >
            {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </label>

      <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
        Confirm password
        <div className="relative">
          <input
            type={showConfirm ? "text" : "password"}
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className={`${input} pr-10`}
          />
          <button
            type="button"
            onClick={() => setShowConfirm((v) => !v)}
            aria-label={showConfirm ? "Hide confirmation password" : "Show confirmation password"}
            className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
          >
            {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </label>

      <div className="rounded-lg border border-slate-100 bg-[#f8fafc] p-3">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Password requirements
        </p>
        <ul className="space-y-1.5 text-xs">
          {checks.map((c) => (
            <li
              key={c.id}
              className={`flex items-center gap-2 ${c.met ? "text-emerald-700" : "text-slate-500"}`}
            >
              {c.met ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              ) : (
                <Circle className="h-3.5 w-3.5 shrink-0 text-slate-300" />
              )}
              <span>{c.label}</span>
            </li>
          ))}
        </ul>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="rounded-lg bg-[#315ee7] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2449c6] disabled:opacity-60"
      >
        {busy ? "Creating account…" : "Create account"}
      </button>
    </form>
  );
}
