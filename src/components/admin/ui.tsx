import { cn } from "@/lib/cn";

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

export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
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
      className="inline-grid shrink-0 place-items-center rounded-full font-semibold text-white ring-2 ring-white"
      style={{ width: size, height: size, background: bg, fontSize: Math.round(size * 0.38) }}
    >
      {initials}
    </span>
  );
}

const STATUS_STYLES: Record<string, string> = {
  Completed: "bg-[#E9F9EF] dark:bg-[#9FE3B8]/15 text-[#1E9E56] dark:text-[#9FE3B8]",
  "In Progress": "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#3B6EF6] dark:text-[#BFDBFE]",
  Upcoming: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D]",
  Cancelled: "bg-[#FDECEF] dark:bg-[#E5484D]/20 text-[#E5484D] dark:text-[#FFC9D1]",
  Active: "bg-[#E9F9EF] dark:bg-[#9FE3B8]/15 text-[#1E9E56] dark:text-[#9FE3B8]",
  Pending: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D]",
};

export function StatusPill({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold",
        STATUS_STYLES[status] ?? "bg-surface-subtle text-ink-secondary",
      )}
    >
      {status}
    </span>
  );
}

export function Sparkline({
  points,
  color,
  width = 54,
  height = 18,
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
  const d = points
    .map((p, i) => {
      const x = i * step;
      const y = height - 2 - ((p - min) / span) * (height - 4);
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none" aria-hidden>
      <path d={d} stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
