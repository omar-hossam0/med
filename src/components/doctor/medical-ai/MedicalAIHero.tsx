import { Brain, CheckCircle2, Database, FileSearch, Layers, Sparkles } from "lucide-react";

const CAPABILITIES = [
  { label: "Powered by RAG Technology", icon: Sparkles },
  { label: "Patient Records Only", icon: Database },
  { label: "Evidence-Based", icon: CheckCircle2 },
  { label: "Context-Aware", icon: Layers },
  { label: "Structured Answers", icon: FileSearch },
] as const;

export function MedicalAIHero() {
  return (
    <section className="relative overflow-hidden rounded-2xl border border-[#DCEEEA] bg-[linear-gradient(100deg,#FFFFFF_0%,#F4FCFA_52%,#E4F7F2_100%)] p-3.5 shadow-shadow dark:border-border dark:bg-[linear-gradient(100deg,#1F4238_0%,#25483E_55%,#2E5B4D_100%)] sm:p-4">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-10 -top-16 h-52 w-52 rounded-full bg-[#BFF0E5]/40 blur-2xl dark:bg-primary/15"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-20 right-24 h-44 w-44 rounded-full bg-[#D9F4FF]/50 blur-2xl dark:bg-[#3B6EF6]/10"
      />

      <div className="relative flex items-start gap-4">
        <span className="grid h-[68px] w-[68px] shrink-0 place-items-center rounded-[22px] bg-[linear-gradient(145deg,#087F78_0%,#0C6F6C_100%)] text-white shadow-[0_18px_30px_-16px_rgba(10,145,137,0.75)] dark:bg-[linear-gradient(145deg,#2F6B4F_0%,#1F4D3A_100%)] sm:h-[76px] sm:w-[76px]">
          <Brain size={34} strokeWidth={1.7} aria-hidden />
        </span>

        <div className="min-w-0 flex-1">
          <h1 className="text-[25px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[29px]">
            Medical AI Assistant
          </h1>
          <p className="mt-0.5 max-w-[560px] text-[13px] leading-relaxed text-[#4E6875] dark:text-foreground-secondary sm:text-[13.5px]">
            Explore a patient&apos;s records with evidence-backed answers and concise summaries.
          </p>

          <ul className="mt-2.5 flex flex-wrap gap-1.5">
            {CAPABILITIES.map((capability) => {
              const Icon = capability.icon;
              return (
                <li
                  key={capability.label}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#D9EDE9] bg-white/90 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#2F5A5E] dark:border-border dark:bg-surface/70 dark:text-foreground-secondary"
                >
                  <Icon size={11} className="text-[#087F78] dark:text-primary-dark" aria-hidden />
                  {capability.label}
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <MedicalAIIllustration />
    </section>
  );
}

function MedicalAIIllustration() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 220 150"
      className="pointer-events-none absolute -right-2 bottom-0 hidden h-[132px] w-[200px] lg:block"
      fill="none"
    >
      <defs>
        <linearGradient id="maiSheet" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.98" />
          <stop offset="1" stopColor="#E4F7F3" stopOpacity="0.9" />
        </linearGradient>
        <linearGradient id="maiGlass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0A9189" stopOpacity="0.35" />
          <stop offset="1" stopColor="#0A9189" stopOpacity="0.08" />
        </linearGradient>
        <linearGradient id="maiLine" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#0A9189" stopOpacity="0.55" />
          <stop offset="1" stopColor="#0A9189" stopOpacity="0.15" />
        </linearGradient>
      </defs>

      <g transform="rotate(-8 110 80)">
        <rect x="46" y="34" width="86" height="104" rx="10" fill="url(#maiSheet)" stroke="#BFE3DD" />
        <rect x="60" y="50" width="58" height="6" rx="3" fill="url(#maiLine)" />
        <rect x="60" y="64" width="44" height="5" rx="2.5" fill="#0A9189" opacity="0.25" />
        <rect x="60" y="76" width="52" height="5" rx="2.5" fill="#0A9189" opacity="0.2" />
        <rect x="60" y="88" width="38" height="5" rx="2.5" fill="#0A9189" opacity="0.18" />
        <rect x="60" y="104" width="26" height="16" rx="4" fill="#0A9189" opacity="0.18" />
      </g>

      <g transform="rotate(6 140 70)">
        <rect x="104" y="20" width="78" height="98" rx="9" fill="url(#maiSheet)" stroke="#BFE3DD" />
        <rect x="116" y="34" width="54" height="6" rx="3" fill="url(#maiLine)" />
        <rect x="116" y="48" width="40" height="5" rx="2.5" fill="#0A9189" opacity="0.22" />
        <rect x="116" y="60" width="48" height="5" rx="2.5" fill="#0A9189" opacity="0.18" />
      </g>

      <circle cx="158" cy="88" r="30" fill="url(#maiGlass)" stroke="#0A9189" strokeWidth="5" opacity="0.95" />
      <circle cx="158" cy="88" r="22" fill="#FFFFFF" opacity="0.25" />
      <path d="M180 110 L198 128" stroke="#0A9189" strokeWidth="9" strokeLinecap="round" />
      <path d="M150 88 h16 M158 80 v16" stroke="#0A9189" strokeWidth="3.5" strokeLinecap="round" opacity="0.55" />
    </svg>
  );
}
