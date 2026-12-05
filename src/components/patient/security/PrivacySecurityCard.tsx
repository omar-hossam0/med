"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Monitor,
  ShieldCheck,
} from "lucide-react";
import { ModalShell } from "@/components/patient/appointments/ModalShell";
import { useAuth } from "@/lib/auth-context";
import { useAccountSecurity } from "@/lib/patient/AccountSecurityProvider";
import { accountSecurityApi, describeApiError } from "@/lib/api/patient";
import { cn } from "@/lib/cn";

/**
 * Privacy & Security — one component, rendered on both Profile and Settings.
 *
 * Everything shown here is real. Where a capability does not exist yet the row
 * says so and the control is disabled; nothing simulates success:
 *   • password change        → live (`POST /api/auth/password/change`)
 *   • session list / revoke  → live (`/api/auth/sessions`)
 *   • sign out of all        → live (`POST /api/auth/logout-all`)
 *   • email change           → unavailable: no email provider is configured
 *   • two-factor             → unavailable: no MFA schema or implementation
 */

const CARD =
  "rounded-2xl border border-[#E6EFEE] bg-white p-4 shadow-[0_10px_30px_-26px_rgba(15,45,74,0.32)] dark:border-border dark:bg-surface sm:p-5";

export function PrivacySecurityCard({ className }: { className?: string }) {
  const { status, sessions, loading, error, refresh } = useAccountSecurity();
  const [dialog, setDialog] = useState<"password" | "sessions" | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const activeSessions = sessions.length;

  return (
    <section className={cn(CARD, className)}>
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#EAFBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]">
          <ShieldCheck size={15} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-[14px] font-bold tracking-[-0.01em] text-[#0F2D4A] dark:text-foreground">
            Privacy &amp; Security
          </h2>
          <p className="mt-0.5 text-[11.5px] leading-snug text-[#8A99A8] dark:text-foreground-muted">
            Keep your account and health information safe.
          </p>
        </div>
      </div>

      {error && !status ? (
        <div className="mt-3 rounded-xl border border-[#F3D6DA] bg-[#FEF7F8] px-3 py-2 text-[11.5px] text-[#8C2F38] dark:border-[#E5484D]/35 dark:bg-[#E5484D]/10 dark:text-[#FFC9D1]">
          {error.message}
          <button
            type="button"
            onClick={() => void refresh()}
            className="ml-2 font-semibold underline underline-offset-2"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="mt-2">
          {/* Password */}
          <Row
            icon={Lock}
            title="Password"
            description={
              status?.hasPassword
                ? "Used to sign in to Medora."
                : "No password set on this account yet."
            }
            trailing={
              <button
                type="button"
                onClick={() => setDialog("password")}
                disabled={loading || !status?.passwordChange.available}
                title={
                  status?.passwordChange.available
                    ? undefined
                    : "This account has no password to change"
                }
                className="h-7 rounded-lg border border-[#DCE8E6] px-2.5 text-[11.5px] font-semibold text-[#0F2D4A] transition hover:bg-[#F6FAFA] disabled:cursor-not-allowed disabled:opacity-55 dark:border-border dark:text-foreground dark:hover:bg-surface-hover"
              >
                Change
              </button>
            }
          />

          {/* Email */}
          <Row
            icon={Mail}
            title="Email address"
            description={status?.email ?? "Not available"}
            trailing={
              <span
                className={cn(
                  "rounded-full px-2 py-[2px] text-[10.5px] font-semibold",
                  status?.emailVerified
                    ? "bg-[#E7FBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#9FE3B8]"
                    : "bg-[#FFF6E5] text-[#C77A0A] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]",
                )}
              >
                {status?.emailVerified ? "Verified" : "Not verified"}
              </span>
            }
          />

          {/* Two-factor */}
          <Row
            icon={ShieldCheck}
            title="Two-factor authentication"
            description="Not available in Medora yet."
            muted
            trailing={
              <span className="rounded-full bg-[#F1F5F9] px-2 py-[2px] text-[10.5px] font-semibold text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary">
                Unavailable
              </span>
            }
          />

          {/* Sessions */}
          <Row
            icon={Monitor}
            title="Active sessions"
            description={
              activeSessions > 0
                ? `${activeSessions} device${activeSessions === 1 ? "" : "s"} signed in`
                : "Loading sessions…"
            }
            trailing={
              <button
                type="button"
                onClick={() => setDialog("sessions")}
                disabled={loading}
                className="h-7 rounded-lg border border-[#DCE8E6] px-2.5 text-[11.5px] font-semibold text-[#0F2D4A] transition hover:bg-[#F6FAFA] disabled:opacity-55 dark:border-border dark:text-foreground dark:hover:bg-surface-hover"
              >
                Manage
              </button>
            }
          />

          {/* Data & privacy */}
          <Row
            icon={Fingerprint}
            title="Data &amp; privacy"
            description="Your clinical record is managed by the clinic. Contact the front desk for data requests."
            muted
            last
          />
        </div>
      )}

      <ChangePasswordDialog
        open={dialog === "password"}
        onClose={() => setDialog(null)}
        onDone={(message) => {
          setDialog(null);
          setToast(message);
          void refresh();
        }}
      />

      <SessionsDialog
        open={dialog === "sessions"}
        onClose={() => setDialog(null)}
        onChanged={() => void refresh()}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="mt-3 flex items-start gap-2 rounded-xl border border-[#CFE9E5] bg-[#F3FDFB] px-3 py-2 text-[11.5px] text-[#0A6F69] dark:border-primary/40 dark:bg-primary/10 dark:text-[#9FE3B8]"
        >
          <Check size={13} aria-hidden className="mt-[1px] shrink-0" />
          {toast}
        </div>
      )}
    </section>
  );
}

function Row({
  icon: Icon,
  title,
  description,
  trailing,
  muted,
  last,
}: {
  icon: typeof Lock;
  title: string;
  description: string;
  trailing?: React.ReactNode;
  muted?: boolean;
  last?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 py-2.5",
        !last && "border-b border-[#EEF4F4] dark:border-border",
      )}
    >
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#F4F8F8] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary">
        <Icon size={14} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "text-[12.5px] font-semibold",
            muted ? "text-[#5B6B7C] dark:text-foreground-secondary" : "text-[#0F2D4A] dark:text-foreground",
          )}
        >
          {title}
        </p>
        <p className="mt-0.5 text-[11px] leading-snug text-[#8A99A8] dark:text-foreground-muted">
          {description}
        </p>
      </div>
      {trailing}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Change password                                                     */
/* ------------------------------------------------------------------ */

function passwordProblem(value: string): string | null {
  if (value.length < 8) return "Use at least 8 characters.";
  if (!/[a-z]/.test(value)) return "Add a lowercase letter.";
  if (!/[A-Z]/.test(value)) return "Add an uppercase letter.";
  if (!/\d/.test(value)) return "Add a number.";
  return null;
}

function ChangePasswordDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [reveal, setReveal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCurrent("");
    setNext("");
    setConfirm("");
    setReveal(false);
    setErrors({});
    setFormError(null);
  }, [open]);

  const strength = useMemo(() => passwordProblem(next), [next]);

  const submit = async () => {
    if (saving) return;
    const nextErrors: Record<string, string | undefined> = {};
    if (!current) nextErrors.current = "Enter your current password.";
    const problem = passwordProblem(next);
    if (problem) nextErrors.next = problem;
    if (confirm !== next) nextErrors.confirm = "Passwords do not match.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSaving(true);
    setFormError(null);
    try {
      const res = await accountSecurityApi.changePassword({
        current_password: current,
        new_password: next,
      });
      onDone(
        res.revokedOtherSessions > 0
          ? "Password updated. Other devices have been signed out."
          : "Password updated.",
      );
    } catch (err) {
      const info = describeApiError(err);
      if (info.code === "invalid_current_password") {
        setErrors({ current: "That is not your current password." });
      } else {
        setFormError(info.message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      labelledBy="change-password-title"
      maxWidth="max-w-[460px]"
    >
      <div className="p-4 sm:p-5">
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#EAFBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]">
            <KeyRound size={16} aria-hidden />
          </span>
          <div>
            <h2
              id="change-password-title"
              className="text-[16px] font-semibold text-[#0F2D4A] dark:text-foreground"
            >
              Change password
            </h2>
            <p className="text-[11.5px] text-[#8A99A8] dark:text-foreground-muted">
              Other devices will be signed out.
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          <PasswordField
            id="pw-current"
            label="Current password"
            value={current}
            onChange={setCurrent}
            reveal={reveal}
            error={errors.current}
            autoComplete="current-password"
          />
          <PasswordField
            id="pw-new"
            label="New password"
            value={next}
            onChange={setNext}
            reveal={reveal}
            error={errors.next}
            hint={next && !strength ? "Looks good." : strength ?? undefined}
            autoComplete="new-password"
          />
          <PasswordField
            id="pw-confirm"
            label="Confirm new password"
            value={confirm}
            onChange={setConfirm}
            reveal={reveal}
            error={errors.confirm}
            autoComplete="new-password"
          />

          <label className="flex items-center gap-2 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
            <input
              type="checkbox"
              checked={reveal}
              onChange={(event) => setReveal(event.target.checked)}
              className="h-3.5 w-3.5 accent-[#0A9189]"
            />
            Show passwords
          </label>

          {formError && (
            <p role="alert" className="text-[11.5px] font-medium text-[#C0353B] dark:text-[#FFC9D1]">
              {formError}
            </p>
          )}
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="h-9 rounded-xl border border-[#DCE8E6] px-3.5 text-[12.5px] font-semibold text-[#0F2D4A] transition hover:bg-[#F6FAFA] disabled:opacity-60 dark:border-border dark:text-foreground dark:hover:bg-surface-hover"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0A9189] px-3.5 text-[12.5px] font-semibold text-white transition hover:bg-[#087F78] disabled:opacity-70 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
          >
            {saving && <Loader2 size={13} className="animate-spin" aria-hidden />}
            {saving ? "Saving…" : "Update password"}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  reveal,
  error,
  hint,
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  reveal: boolean;
  error?: string;
  hint?: string;
  autoComplete: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-[11.5px] font-medium text-[#5B6B7C] dark:text-foreground-secondary">
        {label}
      </label>
      <input
        id={id}
        type={reveal ? "text" : "password"}
        value={value}
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
        className="medora-field mt-1 h-[40px] w-full rounded-xl border border-[#E2ECEA] bg-white px-3 text-[13px] text-[#33475B] outline-none transition dark:border-border dark:bg-surface-muted dark:text-foreground"
      />
      {error ? (
        <p className="mt-1 text-[11px] font-medium text-[#C0353B] dark:text-[#FFC9D1]">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-[11px] text-[#8A99A8] dark:text-foreground-muted">{hint}</p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Sessions                                                            */
/* ------------------------------------------------------------------ */

function SessionsDialog({
  open,
  onClose,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { sessions, loading, refresh } = useAccountSecurity();
  const { logout } = useAuth();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const revoke = async (id: string, current: boolean) => {
    setBusyId(id);
    setError(null);
    try {
      await accountSecurityApi.revokeSession(id);
      if (current) {
        // The session that made the request is gone: follow the logout flow.
        await logout();
        return;
      }
      await refresh();
      onChanged();
    } catch (err) {
      setError(describeApiError(err).message);
    } finally {
      setBusyId(null);
    }
  };

  const revokeAll = async () => {
    setBusyId("all");
    setError(null);
    try {
      await accountSecurityApi.revokeAll();
      // Every session is revoked, including this one.
      await logout();
    } catch (err) {
      setError(describeApiError(err).message);
      setBusyId(null);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      labelledBy="sessions-title"
      maxWidth="max-w-[520px]"
    >
      <div className="p-4 sm:p-5">
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#EAFBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]">
            <Monitor size={16} aria-hidden />
          </span>
          <div>
            <h2 id="sessions-title" className="text-[16px] font-semibold text-[#0F2D4A] dark:text-foreground">
              Active sessions
            </h2>
            <p className="text-[11.5px] text-[#8A99A8] dark:text-foreground-muted">
              Medora records sign-in times only — no device or location data.
            </p>
          </div>
        </div>

        <div className="mt-4 max-h-[280px] space-y-2 overflow-y-auto pr-0.5">
          {loading && sessions.length === 0 && (
            <div className="h-[62px] animate-pulse rounded-xl border border-[#E6EFEE] bg-[#F7FBFA] dark:border-border dark:bg-surface-muted" />
          )}

          {sessions.map((session) => (
            <div
              key={session.id}
              className="flex items-center gap-3 rounded-xl border border-[#EDF3F2] bg-[#F7FBFA] px-3 py-2.5 dark:border-border dark:bg-surface-muted"
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white text-[#5B6B7C] dark:bg-surface dark:text-foreground-secondary">
                <Monitor size={14} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                  {session.current ? "This device" : "Other device"}
                  {session.current && (
                    <span className="rounded-full bg-[#E7FBF8] dark:bg-primary/20 px-1.5 py-[1px] text-[10px] font-semibold text-[#0A9189] dark:bg-primary/20 dark:text-[#9FE3B8]">
                      Current
                    </span>
                  )}
                </p>
                <p className="mt-0.5 text-[10.5px] text-[#8A99A8] dark:text-foreground-muted">
                  Signed in {formatWhen(session.createdAt)} · expires {formatWhen(session.expiresAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void revoke(session.id, session.current)}
                disabled={busyId !== null}
                className="h-7 shrink-0 rounded-lg border border-[#DCE8E6] px-2.5 text-[11.5px] font-semibold text-[#0F2D4A] transition hover:bg-white disabled:opacity-55 dark:border-border dark:text-foreground dark:hover:bg-surface-hover"
              >
                {busyId === session.id ? "Revoking…" : "Revoke"}
              </button>
            </div>
          ))}

          {!loading && sessions.length === 0 && (
            <p className="rounded-xl border border-dashed border-[#DCE8E6] px-3 py-6 text-center text-[12px] text-[#8A99A8] dark:border-border dark:text-foreground-muted">
              No active sessions were found.
            </p>
          )}
        </div>

        {error && (
          <p role="alert" className="mt-3 text-[11.5px] font-medium text-[#C0353B] dark:text-[#FFC9D1]">
            {error}
          </p>
        )}

        <div className="mt-4 rounded-xl border border-[#F3D6DA] bg-[#FEF7F8] p-3 dark:border-[#E5484D]/35 dark:bg-[#E5484D]/10">
          <p className="text-[12px] font-semibold text-[#8C2F38] dark:text-[#FFC9D1]">
            Sign out of all devices
          </p>
          <p className="mt-0.5 text-[11px] leading-snug text-[#A0525A] dark:text-[#FFC9D1]/85">
            Ends every session, including this one. You will need to sign in again.
          </p>

          {confirmAll ? (
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => void revokeAll()}
                disabled={busyId !== null}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#C0353B] px-3 text-[11.5px] font-semibold text-white transition hover:bg-[#A62B31] disabled:opacity-70"
              >
                {busyId === "all" && <Loader2 size={12} className="animate-spin" aria-hidden />}
                Yes, sign out everywhere
              </button>
              <button
                type="button"
                onClick={() => setConfirmAll(false)}
                disabled={busyId !== null}
                className="h-8 rounded-lg border border-[#E9BFC4] px-3 text-[11.5px] font-semibold text-[#8C2F38] dark:border-[#E5484D]/40 dark:text-[#FFC9D1]"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmAll(true)}
              className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#E9BFC4] bg-white px-3 text-[11.5px] font-semibold text-[#8C2F38] transition hover:bg-[#FDECEF] dark:border-[#E5484D]/40 dark:bg-transparent dark:text-[#FFC9D1] dark:hover:bg-[#E5484D]/20"
            >
              <LogOut size={12} aria-hidden />
              Sign out of all devices
            </button>
          )}
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-[#DCE8E6] px-3.5 text-[12.5px] font-semibold text-[#0F2D4A] transition hover:bg-[#F6FAFA] dark:border-border dark:text-foreground dark:hover:bg-surface-hover"
          >
            Close
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

function formatWhen(iso: string | null) {
  if (!iso) return "unknown";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "unknown";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
