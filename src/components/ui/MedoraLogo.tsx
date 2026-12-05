import Image from "next/image";
import { cn } from "@/lib/cn";

/**
 * Approved Medora brand logo (transparent PNG assets).
 *
 * - `variant="primary"` — full horizontal logo (symbol + "Medora Healthcare").
 *   In Light Mode, renders the exact approved PNG asset.
 *   In Dark Mode, keeps the approved teal brand mark alongside a crisp
 *   light wordmark ("Medora" off-white + "HEALTHCARE" teal) with matching
 *   proportions, avoiding CSS invert filters.
 * - `variant="mark"`    — standalone symbol for compact placements.
 */
const ASSETS = {
  primary: {
    src: "/images/branding/medora-primary-logo.png",
    width: 1400,
    height: 424,
  },
  mark: {
    src: "/images/branding/medora-logo-mark.png",
    width: 575,
    height: 537,
  },
} as const;

type Props = {
  variant?: "primary" | "mark";
  /** Display height in px (width follows the asset ratio). */
  height?: number;
  className?: string;
  priority?: boolean;
  alt?: string;
};

export function MedoraLogo({
  variant = "primary",
  height = 32,
  className,
  priority,
  alt,
}: Props) {
  const asset = ASSETS[variant];
  const width = Math.round((height * asset.width) / asset.height);

  if (variant === "mark") {
    return (
      <Image
        src={asset.src}
        alt={alt ?? "Medora"}
        width={asset.width}
        height={asset.height}
        sizes={`${width}px`}
        priority={priority}
        draggable={false}
        className={cn("block select-none", className)}
        style={{ height, width }}
      />
    );
  }

  const markHeight = Math.round(height * 0.94);
  const markWidth = Math.round((markHeight * ASSETS.mark.width) / ASSETS.mark.height);

  return (
    <span data-brand-logo="" className={cn("inline-flex select-none items-center", className)}>
      <Image
        src={asset.src}
        alt={alt ?? "Medora Healthcare"}
        width={asset.width}
        height={asset.height}
        sizes={`${width}px`}
        priority={priority}
        draggable={false}
        className="block select-none dark:hidden"
        style={{ height, width }}
      />
      <span
        aria-label={alt ?? "Medora Healthcare"}
        className="hidden select-none items-center gap-[0.22em] dark:inline-flex"
        style={{ height }}
      >
        <Image
          src={ASSETS.mark.src}
          alt=""
          aria-hidden
          width={ASSETS.mark.width}
          height={ASSETS.mark.height}
          sizes={`${markWidth}px`}
          priority={priority}
          draggable={false}
          className="block shrink-0 select-none"
          style={{ height: markHeight, width: markWidth }}
        />
        <span className="flex flex-col justify-center leading-none">
          <span
            className="font-extrabold tracking-[-0.025em] text-[#F4FAFA]"
            style={{ fontSize: Math.round(height * 0.54), lineHeight: 0.96 }}
          >
            Medora
          </span>
          <span
            className="mt-[2px] font-semibold uppercase text-[#20D4C4] dark:text-[#C9E8B8]"
            style={{
              fontSize: Math.max(7, Math.round(height * 0.21)),
              letterSpacing: "0.24em",
              lineHeight: 1,
            }}
          >
            Healthcare
          </span>
        </span>
      </span>
    </span>
  );
}
