"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Circle, Eye, EyeOff, Lock } from "lucide-react";
import { getPasswordChecks, validateNewPassword } from "@/app/lib/password_core.mjs";

export default function FirstLoginPasswordDialog({
  fullName,
  email,
}: {
  fullName: string;
  email: string;
}) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const checks = getPasswordChecks(newPassword, confirmPassword);
  const validation = validateNewPassword(newPassword, confirmPassword, email);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validation.valid) {
      setError(validation.error);
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword, confirmPassword }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        ok?: boolean;
        redirectTo?: string;
      };
      if (!res.ok || !body.ok || !body.redirectTo) {
        setError(body.error ?? "Could not update your password.");
        return;
      }
      setSuccess("Password updated. Redirecting to ClaimGuard…");
      window.location.href = body.redirectTo;
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  async function onSignOut() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.reload();
  }

  const input =
    "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 pr-10 text-sm outline-none focus:border-[#315ee7] focus:ring-2 focus:ring-[#315ee7]/20";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 px-4 py-6 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="first-login-password-title"
    >
      <div className="panel w-full max-w-md p-6 shadow-xl">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef3fe] text-[#315ee7]">
            <Lock className="h-5 w-5" />
          </span>
          <div>
            <h2
              id="first-login-password-title"
              className="text-lg font-bold tracking-tight text-[#172b4d]"
            >
              Set your permanent password
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Signed in as <span className="font-medium text-slate-700">{fullName}</span> ({email}).
              You must update your initial password before accessing ClaimGuard.
            </p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
            New password
            <div className="relative">
              <input
                type={showNew ? "text" : "password"}
                autoComplete="new-password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={input}
                disabled={busy}
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                aria-label={showNew ? "Hide new password" : "Show new password"}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
              >
                {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
            Confirm new password
            <div className="relative">
              <input
                type={showConfirm ? "text" : "password"}
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={input}
                disabled={busy}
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
          {success && (
            <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              {success}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-[#315ee7] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2449c6] disabled:opacity-60"
          >
            {busy ? "Updating password…" : "Update password & continue"}
          </button>

          <button
            type="button"
            onClick={onSignOut}
            disabled={busy}
            className="text-center text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            Sign out instead
          </button>
        </form>
      </div>
    </div>
  );
}
