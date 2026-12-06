"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MailCheck,
  RefreshCw,
} from "lucide-react";
import { MedoraLogo } from "@/components/ui/MedoraLogo";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { cn } from "@/lib/cn";

type Status = "waiting" | "verifying" | "verified" | "error";

const DELIVERY_FAILED_NOTICE =
  "Your account was created, but the verification email could not be sent. Confirm the address below and request a new link.";

export function VerifyEmailView({
  initialEmail,
  token,
  deliveryFailed = false,
}: {
  initialEmail: string;
  token: string;
  deliveryFailed?: boolean;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [status, setStatus] = useState<Status>(token ? "verifying" : "waiting");
  // Sign-up reports whether the provider actually accepted the message. When it
  // did not, saying "check your inbox" would leave the patient waiting for an
  // email that was never sent, so the screen says so plainly instead.
  const [undelivered, setUndelivered] = useState(deliveryFailed && !token);
  const [message, setMessage] = useState<string | null>(
    deliveryFailed && !token ? DELIVERY_FAILED_NOTICE : null
  );
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [destination, setDestination] = useState<string | null>(null);
  const verifyStartedRef = useRef(false);

  useEffect(() => {
    if (!token) {
      try {
        const stored = window.sessionStorage.getItem("medora_dev_verify_url");
        if (stored) setPreviewUrl(stored);
      } catch {
        // sessionStorage can be unavailable.
      }
      return;
    }

    if (verifyStartedRef.current) return;
    verifyStartedRef.current = true;

    (async () => {
      try {
        const res = await fetch("/api/auth/verify-email", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ token }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setStatus("error");
          setMessage(data?.message || "This verification link is invalid or has expired.");
          return;
        }
        setStatus("verified");
        if (data?.email) setEmail(data.email);

        // The backend establishes the session on the strength of the emailed
        // token, so a verified patient is already signed in — no second trip
        // through the login form.
        const authenticated = Boolean(data?.authenticated);
        const target = authenticated
          ? data?.profileComplete
            ? "/patient/dashboard"
            : "/patient/profile?complete=1"
          : "/login?verified=1";

        setSignedIn(authenticated);
        setDestination(target);
        setMessage(
          authenticated
            ? "You're signed in. Taking you to your account…"
            : data?.message || "Email verified. You can now sign in."
        );

        try {
          window.sessionStorage.removeItem("medora_dev_verify_url");
        } catch {
          // ignore
        }
      } catch {
        setStatus("error");
        setMessage("Unable to verify your email. Please try again.");
      }
    })();
  }, [token]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  // Verification signs the patient in, so continue into the app instead of
  // asking them to sign in again. The button below stays as the fallback.
  //
  // A full navigation, not router.replace: the session cookie was just set by
  // this response, and the patient layout's guard would otherwise run against
  // the auth context fetched before verification (still "signed out") and
  // bounce straight back to /login.
  useEffect(() => {
    if (status !== "verified" || !signedIn || !destination) return;
    const timer = window.setTimeout(() => window.location.assign(destination), 900);
    return () => window.clearTimeout(timer);
  }, [status, signedIn, destination]);

  const resend = async () => {
    if (resending || cooldown > 0) return;
    if (!email.trim()) {
      setMessage("Enter the email address you signed up with.");
      return;
    }

    setResending(true);
    setMessage(null);
    try {
      const res = await fetch("/api/auth/verification/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setMessage(data?.message || "A new link could not be sent. Please try again.");
        return;
      }
      setMessage(data?.message || "If an unverified account exists, a new link has been sent.");
      if (data?.previewUrl) setPreviewUrl(data.previewUrl);
      // The endpoint answers identically for every address so it cannot be used
      // to discover which emails are registered, so it cannot confirm delivery
      // either. Drop the warning and let the patient retry if nothing arrives.
      setUndelivered(false);
      setCooldown(60);
    } catch {
      setMessage("Unable to connect to the server. Please try again.");
    } finally {
      setResending(false);
    }
  };

  const icon = useMemo(() => {
    if (status === "verifying") return <Loader2 size={26} className="animate-spin" aria-hidden />;
    if (status === "verified") return <CheckCircle2 size={26} aria-hidden />;
    if (status === "error") return <AlertCircle size={26} aria-hidden />;
    return <MailCheck size={26} aria-hidden />;
  }, [status]);

  return (
    <div className="relative flex min-h-[100svh] items-center justify-center overflow-hidden bg-surface-subtle px-4 py-10 dark:bg-transparent">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_18%,rgba(10,145,137,0.14),transparent_32%),radial-gradient(circle_at_82%_78%,rgba(10,145,137,0.10),transparent_34%)] dark:bg-[radial-gradient(circle_at_18%_18%,rgba(62,125,92,0.22),transparent_34%),radial-gradient(circle_at_82%_78%,rgba(62,125,92,0.16),transparent_36%)]"
      />

      <div className="relative w-full max-w-[520px]">
        <div className="mb-5 flex items-center justify-between">
          <Link href="/" aria-label="Medora home" className="inline-block">
            <MedoraLogo variant="primary" height={30} priority />
          </Link>
          <ThemeToggle />
        </div>

        <div className="rounded-2xl border border-[#DCEBE6] bg-white p-6 shadow-[0_24px_70px_-42px_rgba(15,45,74,0.45)] dark:border-border dark:bg-surface sm:p-8">
          <span
            className={cn(
              "grid h-14 w-14 place-items-center rounded-2xl",
              status === "verified"
                ? "bg-[#E7FBF8] text-[#047857] dark:bg-[#9FE3B8]/15 dark:text-[#9FE3B8]"
                : status === "error"
                  ? "bg-[#FFF5F6] text-[#C0353B] dark:bg-[#3A1D22] dark:text-[#FF9AA5]"
                  : "bg-[#EAFBF8] text-[#0A9189] dark:bg-primary/20 dark:text-primary-dark"
            )}
          >
            {icon}
          </span>

          <h1 className="mt-4 text-[24px] font-bold leading-tight tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[27px]">
            {status === "verified"
              ? "Email verified"
              : status === "error"
                ? "Verification link problem"
                : status === "verifying"
                  ? "Verifying your email"
                  : undelivered
                    ? "We couldn't send your link"
                    : "Check your inbox"}
          </h1>

          <p className="mt-2 text-[13px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
            {status === "verified"
              ? signedIn
                ? "Your account is ready. Taking you to your patient profile."
                : "Your Medora account is ready. Sign in to continue to your patient dashboard."
              : status === "error"
                ? "The link may have expired or already been used. Request a fresh link below."
                : status === "verifying"
                  ? "One moment while we confirm your email address."
                  : undelivered
                    ? "Your Medora account exists, but the verification email never left our mail provider. Request a new link below."
                    : "We sent a verification link to your email. Open it to activate your patient account."}
          </p>

          {email ? (
            <p className="mt-3 inline-flex max-w-full items-center gap-2 rounded-full bg-[#F4FAF8] px-3 py-1.5 text-[12px] font-medium text-[#0F2D4A] dark:bg-surface-muted dark:text-foreground">
              <MailCheck size={13} className="shrink-0 text-[#0A9189] dark:text-primary-dark" aria-hidden />
              <span className="truncate">{email}</span>
            </p>
          ) : (
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              aria-label="Email address"
              className="mt-3 h-10 w-full rounded-xl border border-[#DCEBE6] bg-white px-3 text-[13px] text-[#0F2D4A] outline-none transition focus:border-[#0A9189] focus:ring-2 focus:ring-[#0A9189]/20 dark:border-border dark:bg-surface-muted dark:text-foreground"
            />
          )}

          {message ? (
            <div
              role="status"
              className={cn(
                "mt-4 flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-left text-[12px] leading-snug",
                status === "error"
                  ? "border-[#F3C6CB] bg-[#FFF5F6] text-[#A11D27] dark:border-[#7F2A35] dark:bg-[#3A1D22] dark:text-[#FFD5DA]"
                  : undelivered
                    ? "border-[#F6DFA8] bg-[#FFF9EC] text-[#8A5A06] dark:border-[#7A5A1E] dark:bg-[#2E2412] dark:text-[#FCD34D]"
                    : "border-[#CDE9E2] bg-[#F2FCF9] text-[#0F5B50] dark:border-primary/30 dark:bg-primary/10 dark:text-foreground-secondary"
              )}
            >
              <span className="mt-[1px] shrink-0">
                {status === "error" || undelivered ? (
                  <AlertCircle size={14} aria-hidden />
                ) : (
                  <CheckCircle2 size={14} aria-hidden />
                )}
              </span>
              <span>{message}</span>
            </div>
          ) : null}

          {previewUrl && status !== "verified" ? (
            <a
              href={previewUrl}
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#0A9189]/40 bg-[#F2FCF9] px-3 py-2.5 text-[12px] font-semibold text-[#0A9189] transition hover:bg-[#E7FBF8] dark:border-primary/40 dark:bg-primary/10 dark:text-primary-dark"
            >
              <ExternalLink size={14} aria-hidden />
              Open verification link (development)
            </a>
          ) : null}

          <div className="mt-5 flex flex-col gap-2">
            {status === "verified" ? (
              <Link
                href={destination ?? "/login?verified=1"}
                className="inline-flex h-11 items-center justify-center rounded-full bg-[#0A9189] px-5 text-[13.5px] font-semibold text-white transition hover:bg-[#087F78] dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
              >
                {signedIn ? "Continue to your account" : "Sign in to Medora"}
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => void resend()}
                disabled={resending || cooldown > 0}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#0A9189] px-5 text-[13.5px] font-semibold text-white transition hover:bg-[#087F78] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
              >
                <RefreshCw size={14} className={cn(resending && "animate-spin")} aria-hidden />
                {resending ? "Sending..." : cooldown > 0 ? `Resend in ${cooldown}s` : "Resend verification email"}
              </button>
            )}

            <Link
              href="/login"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full text-[12.5px] font-medium text-[#5B6B7C] transition hover:text-[#0A9189] dark:text-foreground-secondary dark:hover:text-primary-dark"
            >
              <ArrowLeft size={13} aria-hidden />
              Back to sign in
            </Link>
          </div>
        </div>

        <p className="mt-4 text-center text-[11px] leading-relaxed text-[#8A99A8] dark:text-foreground-muted">
          Verification is required once, when you create a patient account. Later sign-ins go straight to your dashboard.
        </p>
      </div>
    </div>
  );
}
