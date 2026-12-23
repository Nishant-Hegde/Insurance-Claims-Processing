"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, MailWarning } from "lucide-react";

export default function VerifyEmailClient({ token }: { token: string | null }) {
  const [status, setStatus] = useState<"idle" | "verifying" | "verified" | "error">(
    token ? "verifying" : "idle"
  );
  const [message, setMessage] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [resendBusy, setResendBusy] = useState(false);
  const [resendNote, setResendNote] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/auth/verify-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          message?: string;
          error?: string;
        };
        if (!active) return;
        if (res.ok && body.ok) {
          setStatus("verified");
          setMessage(body.message ?? "Your email address is verified. You can now sign in.");
        } else {
          setStatus("error");
          setMessage(body.error ?? "This verification link is invalid or has expired.");
        }
      } catch {
        if (!active) return;
        setStatus("error");
        setMessage("Could not reach the server to verify your email.");
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  async function onResend(e: React.FormEvent) {
    e.preventDefault();
    setResendBusy(true);
    setResendNote(null);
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
        setResendNote(body.error ?? "Could not resend verification email.");
        return;
      }
      setResendNote(
        body.emailDeliveryConfigured === false
          ? "Token refreshed, but outbound email delivery is not configured (RESEND_API_KEY / EMAIL_FROM)."
          : body.message ?? "If an unverified account exists, a new verification email was prepared."
      );
    } catch {
      setResendNote("Could not reach the server.");
    } finally {
      setResendBusy(false);
    }
  }

  if (status === "verifying") {
    return <p className="text-sm text-slate-600">Verifying your email address…</p>;
  }

  if (status === "verified") {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-[#172b4d]">Email verified</h2>
            <p className="mt-1 text-sm text-slate-600">{message}</p>
          </div>
        </div>
        <a
          href="/login"
          className="rounded-lg bg-[#315ee7] px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-[#2449c6]"
        >
          Continue to sign in
        </a>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {status === "error" && (
        <div className="flex items-start gap-2.5 rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-800">
          <MailWarning className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      <form onSubmit={onResend} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-slate-700">
          Resend verification email
          <input
            type="email"
            required
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#315ee7] focus:ring-2 focus:ring-[#315ee7]/20"
          />
        </label>
        {resendNote && (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">{resendNote}</p>
        )}
        <button
          type="submit"
          disabled={resendBusy}
          className="rounded-lg bg-[#315ee7] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#2449c6] disabled:opacity-60"
        >
          {resendBusy ? "Sending…" : "Send verification link"}
        </button>
      </form>

      <a href="/login" className="text-center text-xs font-semibold text-[#315ee7] hover:underline">
        Back to sign in
      </a>
    </div>
  );
}
