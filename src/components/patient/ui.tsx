import { cn } from "@/lib/cn";
import { AvatarImage } from "@/components/ui/AvatarImage";

/* ---------------- Avatar (initials placeholder) ---------------- */
const GRADIENTS = [
  "linear-gradient(135deg,#0A9189,#16B8AA)",
  "linear-gradient(135deg,#2563EB,#38BDF8)",
  "linear-gradient(135deg,#7C3AED,#A78BFA)",
  "linear-gradient(135deg,#0F2D4A,#1E4E6E)",
  "linear-gradient(135deg,#DB2777,#F472B6)",
];

function hash(str: string) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function Avatar({
  name,
  size = 40,
  className,
  roundedClassName = "rounded-full",
  src = null,
}: {
  name: string;
  size?: number;
  className?: string;
  /** Corner treatment for non-circular fallbacks (e.g. doctor card portraits). */
  roundedClassName?: string;
  /**
   * The account's uploaded picture (`/api/avatars/<id>`). When absent the
   * initials below are shown, which is the honest "no picture yet" state.
   */
  src?: string | null;
}) {
  if (src) {
    return (
      <AvatarImage
        src={src}
        name={name}
        size={size}
        roundedClassName={roundedClassName}
        className={className}
      />
    );
  }

  const initials = name
    .replace(/^Dr\.\s*/i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  const bg = GRADIENTS[hash(name) % GRADIENTS.length];
  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid shrink-0 place-items-center font-semibold text-white ring-2 ring-white",
        roundedClassName,
        className,
      )}
      style={{
        width: size,
        height: size,
        background: bg,
        fontSize: Math.round(size * 0.36),
      }}
    >
      {initials}
    </span>
  );
}

/* ---------------- Status badge ---------------- */
const STATUS_STYLES: Record<string, string> = {
  Upcoming: "bg-[#E6FAF7] dark:bg-primary/20 text-[#0A9189] dark:text-[#F4F8F5] dark:bg-primary dark:bg-primary/20 dark:text-[#9FE3B8]",
  Completed: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#3B6EF6] dark:text-[#BFDBFE] dark:bg-[#3B6EF6]/20 dark:text-[#CFFAFE]",
  Cancelled: "bg-[#FDECEF] dark:bg-[#E5484D]/20 text-[#E5484D] dark:text-[#FFC9D1] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]",
  Pending: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D] dark:bg-[#C77A0A]/20 dark:text-[#FCD34D]",
  Normal: "bg-[#E9F9EF] dark:bg-[#9FE3B8]/15 text-[#1E9E56] dark:text-[#9FE3B8] dark:bg-[#9FE3B8]/15 dark:text-[#9FE3B8]",
  "Slightly High": "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D] dark:bg-[#C77A0A]/20 dark:text-[#FCD34D]",
  High: "bg-[#FDECEF] dark:bg-[#E5484D]/20 text-[#E5484D] dark:text-[#FFC9D1] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]",
  Abnormal: "bg-[#FDECEF] dark:bg-[#E5484D]/20 text-[#C0353B] dark:text-[#FFC9D1]",
  // Precise appointment lifecycle labels returned by the API.
  "Awaiting confirmation": "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D]",
  Confirmed: "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-[#9FE3B8]",
  "Checked in": "bg-[#F3EEFF] dark:bg-[#8B5CF6]/20 text-[#7C4DD6] dark:text-[#DDD6FE]",
  "In progress": "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#3B6EF6] dark:text-[#BFDBFE]",
  "Did not attend": "bg-[#FDECEF] dark:bg-[#E5484D]/20 text-[#C0353B] dark:text-[#FFC9D1]",
  Rescheduled: "bg-[#F1F5F9] dark:bg-surface-muted text-[#64748B] dark:text-foreground-secondary",
};

export function StatusBadge({
  status,
  size = "sm",
}: {
  status: string;
  size?: "sm" | "md";
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full font-semibold",
        size === "md" ? "px-2.5 py-1 text-[12.5px]" : "px-2 py-0.5 text-[12px]",
        STATUS_STYLES[status] ?? "bg-surface-muted text-foreground-secondary",
      )}
    >
      {status}
    </span>
  );
}

/* ---------------- Sparkline ---------------- */
export function Sparkline({
  points,
  color,
  width = 96,
  height = 26,
}: {
  points: number[];
  color: string;
  width?: number;
  height?: number;
}) {
  if (!points.length) return null;
  const max = Math.max(...points);
  const min = Math.min(...points);
  const span = max - min || 1;
  const step = width / (points.length - 1);
  const coords = points.map((p, i) => {
    const x = i * step;
    const y = height - 3 - ((p - min) / span) * (height - 6);
    return [x, y] as const;
  });
  const d = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none" aria-hidden>
      <path d={d} stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
