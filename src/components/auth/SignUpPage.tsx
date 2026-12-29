"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  ArrowLeft,
  User,
  Phone,
  Check,
  AlertCircle,
  type LucideIcon,
} from "lucide-react";
import { MedoraLogo } from "@/components/ui/MedoraLogo";
import { TransitionLink } from "@/components/transitions/TransitionLink";
import { LoginWave } from "./LoginWave";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { DateField } from "./DateField";
import { GenderField } from "./GenderField";
import { ASSETS } from "@/lib/constants";
import { cn } from "@/lib/cn";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Staggered CSS reveal — runs on first paint (no hydration gate → no blank). */
const reveal = (i: number) => ({ animationDelay: `${i * 30}ms` });

import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { signInWithGoogle } from "@/lib/firebase/client";

type Errors = Partial<
  Record<
    "firstName" | "lastName" | "email" | "phone" | "password" | "confirm" | "agree",
    string
  >
>;

export function SignUpPage() {
  const router = useRouter();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [agree, setAgree] = useState(false);

  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const { setUser, setCsrfToken } = useAuth();
  const toastTimer = useRef<number | null>(null);

  const showNotice = (msg: string) => {
    setNotice(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setNotice(null), 3500);
  };

  const reqs = [
    { label: "At least 8 characters", met: password.length >= 8 },
    { label: "One lowercase letter", met: /[a-z]/.test(password) },
    { label: "One uppercase letter", met: /[A-Z]/.test(password) },
    { label: "One number", met: /\d/.test(password) },
  ];
  const passwordValid = reqs.every((r) => r.met);

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const next: Errors = {};
    if (!firstName.trim()) next.firstName = "Please enter your first name.";
    if (!lastName.trim()) next.lastName = "Please enter your last name.";
    if (!email.trim()) next.email = "Please enter your email address.";
    else if (!EMAIL_RE.test(email.trim()))
      next.email = "Please enter a valid email address.";
    if (phone.trim() && !/^[+\d][\d\s()-]{5,}$/.test(phone.trim()))
      next.phone = "Please enter a valid phone number.";
    if (!password) next.password = "Please create a password.";
    else if (!passwordValid)
      next.password = "Password does not meet all the requirements.";
    if (!confirm) next.confirm = "Please confirm your password.";
    else if (confirm !== password) next.confirm = "Passwords do not match.";
    if (!agree)
      next.agree = "Please agree to the Terms of Service and Privacy Policy.";

    setErrors(next);
    setServerError(null);

    if (Object.keys(next).length > 0) {
      setNotice(null);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          full_name: `${firstName.trim()} ${lastName.trim()}`,
          email: email.trim(),
          password,
          // Optional demographics: the backend persists them into
          // patient_profiles when present. Omitted values stay unset and are
          // completed later from My Profile.
          ...(phone.trim() ? { phone: phone.trim() } : {}),
          ...(dob ? { date_of_birth: dob } : {}),
          ...(gender ? { gender } : {}),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (res.status === 409) {
          setErrors((p) => ({
            ...p,
            email: "An account with this email address already exists.",
          }));
        }
        const errorMsg =
          data.message || "Failed to create account. Please verify your information.";
        setServerError(errorMsg);
        showNotice(errorMsg);
        return;
      }

      if (data.previewUrl) {
        try {
          window.sessionStorage.setItem("medora_dev_verify_url", data.previewUrl);
        } catch {
          // sessionStorage can be unavailable.
        }
      }
      showNotice(
        data.verificationSent === false
          ? "Account created, but the verification email could not be sent."
          : "Account created. Check your email to verify your address."
      );
      router.push(
        `/verify-email?email=${encodeURIComponent(data.email || email.trim())}${
          data.verificationSent === false ? "&delivery=failed" : ""
        }`
      );
    } catch {
      const fallbackMsg =
        "Unable to connect to authentication server. Please ensure the backend is running.";
      setServerError(fallbackMsg);
      showNotice(fallbackMsg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const clear = (k: keyof Errors) =>
    setErrors((p) => ({ ...p, [k]: undefined }));

  const onGoogle = async () => {
    if (googleLoading || isSubmitting) return;
    setServerError(null);
    setGoogleLoading(true);

    try {
      const google = await signInWithGoogle();
      if (!google.ok) {
        if (!google.cancelled) {
          setServerError(google.message);
          showNotice(google.message);
        }
        return;
      }

      const res = await fetch("/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        credentials: "include",
        body: JSON.stringify({ idToken: google.idToken }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        const message = data?.message || "Google sign-in failed. Please try again.";
        setServerError(message);
        showNotice(message);
        return;
      }

      if (data.verificationRequired) {
        if (data.previewUrl) {
          try {
            window.sessionStorage.setItem("medora_dev_verify_url", data.previewUrl);
          } catch {
            // sessionStorage can be unavailable.
          }
        }
        showNotice(
          data.verificationSent === false
            ? "Account created, but the verification email could not be sent."
            : "Check your email to verify your address."
        );
        router.push(
          `/verify-email?email=${encodeURIComponent(data.email || "")}${
            data.verificationSent === false ? "&delivery=failed" : ""
          }`
        );
        return;
      }

      if (data.user) setUser(data.user);
      if (data.csrfToken) setCsrfToken(data.csrfToken);

      showNotice(data.isNewUser ? "Account created. Let's complete your profile." : "Signed in with Google.");
      router.push(data.profileComplete ? "/patient/dashboard" : "/patient/profile?complete=1");
    } catch {
      const message = "Unable to connect to authentication server. Please ensure the backend is running.";
      setServerError(message);
      showNotice(message);
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    // Phones scroll the page naturally; the fixed viewport shell (and its
    // clipped overflow) only applies from lg up, where the form fits.
    <div className="min-h-[100svh] w-full bg-surface-subtle p-2 dark:bg-transparent sm:p-3 xl:p-4 lg:h-[100svh] lg:overflow-hidden">
      <div className="relative mx-auto w-full max-w-[1440px] overflow-hidden bg-surface shadow-soft dark:border dark:border-border sm:rounded-[24px] lg:h-full lg:rounded-[28px] lg:shadow-pop">
        {/* ---------- Right: clinic image (identical to Login) ---------- */}
        <div className="absolute inset-y-0 right-0 z-0 hidden w-[56%] bg-[linear-gradient(135deg,#eafaf7_0%,#d6f2ee_100%)] dark:bg-[linear-gradient(135deg,#19372E_0%,#25483E_100%)] lg:block">
          <Image
            src={ASSETS.loginBg}
            alt="Modern Medora healthcare clinic interior with daylight, teal seating, plants and reception"
            fill
            priority
            sizes="(max-width: 1280px) 100vw, 56vw"
            quality={100}
            placeholder="blur"
            className="object-cover object-right"
          />
          <div aria-hidden className="pointer-events-none absolute inset-0 hidden bg-[#081814]/35 dark:block" />
        </div>

        {/* ---------- Wave divider (shared with Login) ---------- */}
        <LoginWave className="absolute inset-y-0 left-[36%] z-[1] hidden w-[24%] lg:block" />

        {/* ---------- Left: form ---------- */}
        <div className="relative z-10 mx-auto flex h-full w-full max-w-[1648px]">
          <div className="flex h-full w-full lg:w-[44%]">
            <div className="my-auto w-full px-4 py-3 sm:px-8 sm:py-5 lg:py-4">
              <div className="signup-content mx-auto w-full max-w-[500px]">
                {/* Back to Home + Theme Toggle */}
                <div className="login-reveal flex items-center justify-between gap-2" style={reveal(0)}>
                  <TransitionLink
                    href="/"
                    className="group inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-surface px-3.5 py-1.5 text-[12px] font-semibold text-foreground transition hover:border-primary/60 hover:bg-primary-50"
                  >
                    <span className="grid h-5 w-5 place-items-center rounded-full bg-primary-50 text-primary-dark transition group-hover:bg-primary group-hover:text-primary-foreground">
                      <ArrowLeft size={12} />
                    </span>
                    Back to Home
                  </TransitionLink>
                  <div className="rounded-full border border-border bg-surface-subtle p-0.5">
                    <ThemeToggle size="sm" />
                  </div>
                </div>

                {/* Logo + Sign In */}
                <div
                  className="login-reveal mt-2.5 flex items-center justify-between gap-3 sm:mt-3"
                  style={reveal(1)}
                >
                  <TransitionLink
                    href="/"
                    aria-label="Medora — back to home"
                    className="-m-1 rounded p-1 transition hover:opacity-90"
                  >
                    <MedoraLogo variant="primary" height={26} />
                  </TransitionLink>

                  <div className="flex items-center gap-2.5">
                    <span className="hidden text-[13px] text-ink-muted sm:inline">
                      Already have an account?
                    </span>
                    <TransitionLink
                      href="/login"
                      className="group inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-surface px-4 py-2 text-[13px] font-semibold text-foreground transition hover:border-primary/60 hover:bg-primary-50"
                    >
                      Sign In
                      <span className="grid h-5 w-5 place-items-center rounded-full bg-primary-50 text-primary-dark transition group-hover:bg-primary group-hover:text-primary-foreground">
                        <ArrowRight size={12} />
                      </span>
                    </TransitionLink>
                  </div>
                </div>

                {/* Badge */}
                <div className="login-reveal mt-3 lg:mt-2.5" style={reveal(2)}>
                  <span className="eyebrow">
                    <span className="eyebrow-dot" />
                    Join Medora
                  </span>
                </div>

                {/* Heading */}
                <h1
                  className="login-reveal mt-1.5 text-[24px] font-bold leading-[1.1] tracking-[-0.02em] text-foreground sm:text-[30px] lg:text-[28px] xl:text-[32px]"
                  style={reveal(3)}
                >
                  Create your patient account
                </h1>

                {/* Description */}
                <p
                  className="login-reveal mt-1.5 max-w-[480px] text-[13.5px] leading-relaxed text-ink-secondary sm:text-[14px]"
                  style={reveal(4)}
                >
                  Join Medora to manage your appointments, access approved
                  medical reports, and stay connected to your healthcare journey.
                </p>

                {/* Form */}
                <form
                  onSubmit={onSubmit}
                  noValidate
                  className="login-reveal mt-3"
                  style={reveal(5)}
                >
                  <div className="signup-fields grid grid-cols-2 gap-1.5 sm:gap-2">
                    <AuthField
                      id="su-first"
                      label="First Name"
                      placeholder="First Name"
                      Icon={User}
                      value={firstName}
                      onChange={(v) => {
                        setFirstName(v);
                        clear("firstName");
                      }}
                      error={errors.firstName}
                      autoComplete="given-name"
                    />
                    <AuthField
                      id="su-last"
                      label="Last Name"
                      placeholder="Last Name"
                      Icon={User}
                      value={lastName}
                      onChange={(v) => {
                        setLastName(v);
                        clear("lastName");
                      }}
                      error={errors.lastName}
                      autoComplete="family-name"
                    />
                    <AuthField
                      id="su-email"
                      label="Email Address"
                      placeholder="Email Address"
                      Icon={Mail}
                      type="email"
                      value={email}
                      onChange={(v) => {
                        setEmail(v);
                        clear("email");
                      }}
                      error={errors.email}
                      autoComplete="email"
                    />
                    <AuthField
                      id="su-phone"
                      label="Phone Number (Optional)"
                      placeholder="Phone (optional)"
                      Icon={Phone}
                      type="tel"
                      value={phone}
                      onChange={(v) => {
                        setPhone(v);
                        clear("phone");
                      }}
                      error={errors.phone}
                      autoComplete="tel"
                    />

                    <DateField
                      id="su-dob"
                      label="Date of Birth (Optional)"
                      placeholder="Date of birth"
                      value={dob}
                      onChange={setDob}
                    />
                    <GenderField
                      id="su-gender"
                      label="Gender (Optional)"
                      placeholder="Select gender"
                      value={gender}
                      onChange={setGender}
                    />

                    <AuthField
                      id="su-password"
                      label="Create Password"
                      placeholder="Create Password"
                      Icon={Lock}
                      type={showPw ? "text" : "password"}
                      value={password}
                      onChange={(v) => {
                        setPassword(v);
                        clear("password");
                      }}
                      error={errors.password}
                      autoComplete="new-password"
                      className="signup-field-wide"
                      trailing={
                        <TogglePw shown={showPw} onToggle={() => setShowPw((v) => !v)} />
                      }
                    />
                    <AuthField
                      id="su-confirm"
                      label="Confirm Password"
                      placeholder="Confirm Password"
                      Icon={Lock}
                      type={showConfirm ? "text" : "password"}
                      value={confirm}
                      onChange={(v) => {
                        setConfirm(v);
                        clear("confirm");
                      }}
                      error={errors.confirm}
                      autoComplete="new-password"
                      className="signup-field-wide"
                      trailing={
                        <TogglePw
                          shown={showConfirm}
                          onToggle={() => setShowConfirm((v) => !v)}
                        />
                      }
                    />
                  </div>

                  {/* Password requirements */}
                  <div className="signup-password-rules mt-1.5 rounded-xl bg-primary-50/70 p-2 ring-1 ring-primary-100/60 sm:mt-2 sm:p-2.5">
                    <p className="text-[11.5px] font-semibold text-foreground sm:text-[12.5px]">
                      Password must contain:
                    </p>
                    <ul className="mt-1 grid grid-cols-2 gap-x-2 gap-y-0.5 sm:mt-1.5 sm:gap-x-4 sm:gap-y-1">
                      {reqs.map((r) => (
                        <li
                          key={r.label}
                          className="flex items-center gap-1.5 text-[10.5px] sm:gap-2 sm:text-[12.5px]"
                        >
                          <span
                            aria-hidden
                            className={cn(
                              "grid h-4 w-4 shrink-0 place-items-center rounded-full transition",
                              r.met
                                ? "bg-primary text-primary-foreground"
                                : "bg-surface text-ink-muted ring-1 ring-line",
                            )}
                          >
                            <Check size={10} strokeWidth={3} />
                          </span>
                          <span
                            className={cn(
                              r.met ? "text-ink-secondary" : "text-ink-muted",
                            )}
                          >
                            {r.label}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Terms */}
                  <div className="mt-1.5 sm:mt-2">
                    <label className="flex cursor-pointer items-start gap-1.5 text-[10.5px] leading-snug text-ink-secondary sm:gap-2 sm:text-[12px]">
                      <input
                        type="checkbox"
                        checked={agree}
                        onChange={(e) => {
                          setAgree(e.target.checked);
                          clear("agree");
                        }}
                        className="peer sr-only"
                      />
                      <span
                        aria-hidden
                        className={cn(
                          "mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px] border transition peer-focus-visible:ring-2 peer-focus-visible:ring-primary/30",
                          agree
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-input-border bg-input-background",
                        )}
                      >
                        {agree && <Check size={12} strokeWidth={3} />}
                      </span>
                      <span>
                        I agree to the{" "}
                        <button
                          type="button"
                          onClick={() =>
                            showNotice("Terms of Service are coming soon.")
                          }
                          className="font-medium text-[#0A9189] underline underline-offset-2 transition hover:text-[#087F78] dark:text-[#B9DFFF] dark:hover:text-white"
                        >
                          Terms of Service
                        </button>{" "}
                        and{" "}
                        <button
                          type="button"
                          onClick={() =>
                            showNotice("Privacy Policy is coming soon.")
                          }
                          className="font-medium text-[#0A9189] underline underline-offset-2 transition hover:text-[#087F78] dark:text-[#B9DFFF] dark:hover:text-white"
                        >
                          Privacy Policy
                        </button>
                        .
                      </span>
                    </label>
                    {errors.agree && (
                      <p className="mt-1 pl-7 text-[12.5px] font-medium text-red-500">
                        {errors.agree}
                      </p>
                    )}
                  </div>

                  {/* Server Error Alert */}
                  {serverError && (
                    <div
                      role="alert"
                      className="mt-2 flex items-start gap-2.5 rounded-xl border border-[#F3C6CB] bg-[#FFF5F6] px-3.5 py-3 text-left dark:border-[#7F2A35] dark:bg-[#3A1D22]"
                    >
                      <AlertCircle
                        size={16}
                        aria-hidden
                        className="mt-[1px] shrink-0 text-[#C0353B] dark:text-[#FF9AA5]"
                      />
                      <p className="text-[12.5px] font-medium leading-snug text-[#A11D27] dark:text-[#FFD5DA]">
                        {serverError}
                      </p>
                    </div>
                  )}

                  {/* Create Account */}
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="group mt-2 inline-flex h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[linear-gradient(90deg,#005e59_0%,#008d81_65%,#0bb2a2_100%)] px-5 text-[14px] font-semibold text-white shadow-tealGlow transition hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-70 dark:bg-none dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover sm:mt-2.5 sm:h-[48px] sm:text-[15px]"
                  >
                    {isSubmitting ? "Creating Account..." : "Create Account"}
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-white/20 transition-transform group-hover:translate-x-0.5">
                      <ArrowRight size={15} />
                    </span>
                  </button>

                  {/* OR */}
                  <div className="flex items-center gap-3 py-0.5">
                    <span className="h-px flex-1 bg-line" />
                    <span className="text-[12px] font-medium uppercase tracking-[0.12em] text-ink-muted">
                      Or
                    </span>
                    <span className="h-px flex-1 bg-line" />
                  </div>

                  {/* Google */}
                  <button
                    type="button"
                    onClick={() => void onGoogle()}
                    disabled={googleLoading || isSubmitting}
                    aria-busy={googleLoading}
                    className="inline-flex h-[40px] w-full items-center justify-center gap-3 rounded-full border border-line bg-surface-elevated text-[12px] font-semibold text-foreground transition hover:border-primary/30 hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 sm:h-[44px] sm:text-[14px]"
                  >
                    <GoogleIcon />
                    {googleLoading ? "Connecting to Google..." : "Continue with Google"}
                  </button>
                  <p className="text-center text-[10.5px] leading-snug text-ink-muted">
                    Google sign-up is for patients. You will complete the rest of your profile next.
                  </p>
                </form>
              </div>
            </div>
          </div>

          {/* spacer over the image on desktop */}
          <div className="hidden lg:block lg:w-[56%]" aria-hidden />
        </div>
      </div>

      {/* Toast for unavailable actions */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-5 z-[60] flex justify-center px-4"
      >
        <div
          className={cn(
            "max-w-md rounded-xl bg-navy px-4 py-2.5 text-center text-[13px] font-medium text-white shadow-pop transition-all duration-300 dark:border dark:border-border-strong dark:text-foreground",
            notice ? "translate-y-0 opacity-100" : "-translate-y-3 opacity-0",
          )}
          role="status"
        >
          {notice ?? ""}
        </div>
      </div>
    </div>
  );
}

/* ---------- Toggle password visibility ---------- */
function TogglePw({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={shown ? "Hide password" : "Show password"}
      className="grid h-8 w-8 place-items-center rounded-full text-ink-muted transition hover:bg-primary-50 hover:text-primary-dark"
    >
      {shown ? <EyeOff size={17} /> : <Eye size={17} />}
    </button>
  );
}

/* ---------- Standard input ---------- */
function AuthField({
  id,
  label,
  placeholder,
  Icon,
  type = "text",
  value,
  onChange,
  error,
  autoComplete,
  trailing,
  className,
}: {
  id: string;
  label: string;
  placeholder: string;
  Icon: LucideIcon;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  autoComplete?: string;
  trailing?: React.ReactNode;
  /** Extra classes on the field wrapper (used for the narrow-screen span). */
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="relative">
        <span
          aria-hidden
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted"
        >
          <Icon size={17} />
        </span>
        <input
          id={id}
          type={type}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={cn(
            "medora-field h-[50px] w-full rounded-[14px] border bg-input-background pl-10 text-[13.5px] text-foreground outline-none transition-all placeholder:text-input-placeholder",
            trailing ? "pr-11" : "pr-3.5",
            error
              ? "border-red-300 dark:border-[#FB7185]/60"
              : "border-input-border hover:border-primary/40",
          )}
        />
        {trailing && (
          <div className="absolute right-1.5 top-1/2 -translate-y-1/2">
            {trailing}
          </div>
        )}
      </div>
      {error && (
        <p
          id={`${id}-error`}
          className="mt-1 pl-1 text-[12.5px] font-medium text-red-500"
        >
          {error}
        </p>
      )}
    </div>
  );
}

/* ---------- Google G ---------- */
function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}
