import { cn } from "@/lib/cn";

/**
 * Organic, layered vertical wave divider between the login form and the clinic
 * image. Built entirely from SVG (no raster separator, no straight border).
 *
 * Theme-aware: fills the form side with `var(--surface)` (`#ffffff` in Light Mode,
 * `#1F4238` in Dark Mode) and adapts the translucent mint ribbons to deep emerald.
 */
export function LoginWave({ className }: { className?: string }) {
  // A soft vertical S-curve running the full height.
  const curve =
    "M176,0 C104,150 96,330 146,492 C196,654 112,824 160,1000";

  return (
    <div aria-hidden className={cn("pointer-events-none", className)}>
      <svg
        className="h-full w-full"
        viewBox="0 0 300 1000"
        preserveAspectRatio="none"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <filter
            id="loginWaveBlur"
            x="-60%"
            y="-60%"
            width="220%"
            height="220%"
          >
            <feGaussianBlur stdDeviation="28" />
          </filter>
          <linearGradient id="loginWaveMint" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#e6faf6" />
            <stop offset="1" stopColor="#c7efe9" />
          </linearGradient>
          <linearGradient id="loginWaveDarkTeal" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#19372E" />
            <stop offset="1" stopColor="#25483E" />
          </linearGradient>
        </defs>

        {/* Layer 5 — soft teal glow near the lower boundary */}
        <ellipse
          cx="235"
          cy="860"
          rx="140"
          ry="210"
          fill="#0bb2a2"
          opacity="0.16"
          filter="url(#loginWaveBlur)"
        />

        {/* Layer 2 — wide pale-mint ribbon (Light) / deep-teal ribbon (Dark) */}
        <path
          d={curve}
          stroke="url(#loginWaveMint)"
          strokeWidth="96"
          strokeOpacity="0.55"
          strokeLinecap="round"
          className="dark:hidden"
        />
        <path
          d={curve}
          stroke="url(#loginWaveDarkTeal)"
          strokeWidth="96"
          strokeOpacity="0.65"
          strokeLinecap="round"
          className="hidden dark:block"
        />
        <path
          d={curve}
          stroke="#e0f7f4"
          strokeWidth="44"
          strokeOpacity="0.7"
          strokeLinecap="round"
          className="dark:stroke-[#2E5B4D]"
        />

        {/* Layer 1 — primary surface boundary (fills the form side) */}
        <path d={`${curve} L0,1000 L0,0 Z`} fill="var(--surface)" />

        {/* Layer 3 — thin teal accent stroke */}
        <path
          d={curve}
          stroke="#12b7aa"
          strokeWidth="2"
          strokeOpacity="0.55"
        />

        {/* Layer 4 — dotted accents on the form side */}
        <g fill="#12b7aa" opacity="0.32">
          <circle cx="62" cy="520" r="2.4" />
          <circle cx="86" cy="520" r="2.4" />
          <circle cx="110" cy="520" r="2.4" />
          <circle cx="74" cy="544" r="2.4" />
          <circle cx="98" cy="544" r="2.4" />
          <circle cx="122" cy="544" r="2.4" />
          <circle cx="86" cy="568" r="2.4" />
          <circle cx="110" cy="568" r="2.4" />
          <circle cx="62" cy="592" r="2.4" />
          <circle cx="86" cy="592" r="2.4" />
          <circle cx="110" cy="592" r="2.4" />
        </g>
      </svg>
    </div>
  );
}
