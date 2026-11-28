"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { activateAccount, ApiError } from "@/lib/api/admin";
import { ThemeToggle } from "@/components/theme/ThemeToggle";

/**
 * Destination for the one-time activation link issued when an administrator
 * provisions a doctor or staff account. The token is read from the query string
 * and consumed once by POST /api/auth/activate.
 */
export default function ActivatePage() {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setToken(params.get("token"));
    setReady(true);
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || submitting) return;

    if (password !== confirmation) {
      setError("The two passwords do not match.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      await activateAccount(token, password);
      setDone(true);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not set your password.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="relative grid min-h-screen place-items-center bg-[#F3F8F8] px-4 py-10 dark:bg-transparent">
      <div className="fixed right-4 top-4 z-20 rounded-full border border-border bg-surface/90 p-1 shadow-soft backdrop-blur-sm">
        <ThemeToggle size="sm" />
      </div>

      <div className="w-full max-w-[430px] rounded-2xl border border-[#E5ECEC] bg-surface p-6 shadow-soft dark:border-border">
        <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[#0A9189] dark:text-primary-dark">
          Medora
        </p>

        {!ready ? (
          <p className="mt-3 text-[12px] text-[#7A8B9C] dark:text-foreground-muted">Checking your link…</p>
        ) : done ? (
          <>
            <h1 className="mt-2 text-[19px] font-bold text-[#0F2D4A] dark:text-foreground">Password set</h1>
            <p className="mt-1.5 text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
              Your account is ready. Sign in with your email address and the password you
              just chose.
            </p>
            <Link
              href="/login"
              className="mt-5 inline-flex h-10 w-full items-center justify-center rounded-xl bg-[#0A9189] text-[12px] font-semibold text-white transition hover:bg-[#087F78] dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
            >
              Go to sign in
            </Link>
          </>
        ) : !token ? (
          <>
            <h1 className="mt-2 text-[19px] font-bold text-[#0F2D4A] dark:text-foreground">Link not valid</h1>
            <p className="mt-1.5 text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
              This address is missing its activation token. Ask the clinic administrator to
              send a new invitation.
            </p>
            <Link
              href="/login"
              className="mt-5 inline-flex text-[12px] font-semibold text-[#0A9189] hover:underline dark:text-primary-dark"
            >
              Back to sign in
            </Link>
          </>
        ) : (
          <>
            <h1 className="mt-2 text-[19px] font-bold text-[#0F2D4A] dark:text-foreground">Set your password</h1>
            <p className="mt-1.5 text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
              Choose a password with at least 8 characters, one uppercase letter, one
              lowercase letter and one number.
            </p>

            <form className="mt-4 space-y-3" onSubmit={submit}>
              <div>
                <label
                  htmlFor="password"
                  className="mb-1 block text-[12px] font-medium text-[#0F2D4A] dark:text-foreground"
                >
                  New password
                </label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="h-10 w-full rounded-xl border border-[#E5ECEC] bg-input-background px-3 text-[13.5px] text-[#0F2D4A] outline-none transition focus:border-[#0A9189] focus:ring-2 focus:ring-[#0A9189]/15 dark:border-input-border dark:text-foreground dark:focus:border-primary"
                />
              </div>

              <div>
                <label
                  htmlFor="confirmation"
                  className="mb-1 block text-[12px] font-medium text-[#0F2D4A] dark:text-foreground"
                >
                  Confirm password
                </label>
                <input
                  id="confirmation"
                  name="confirmation"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  className="h-10 w-full rounded-xl border border-[#E5ECEC] bg-input-background px-3 text-[13.5px] text-[#0F2D4A] outline-none transition focus:border-[#0A9189] focus:ring-2 focus:ring-[#0A9189]/15 dark:border-input-border dark:text-foreground dark:focus:border-primary"
                />
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-lg border border-[#E5484D]/30 bg-[#FDECEF] px-3 py-2 text-[12px] leading-relaxed text-[#B42318] dark:border-[#FB7185]/35 dark:bg-danger/15 dark:text-[#FFC9D1]"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-[#0A9189] text-[12px] font-semibold text-white transition hover:bg-[#087F78] disabled:opacity-60 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
              >
                {submitting ? "Saving…" : "Set password"}
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
