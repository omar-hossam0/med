"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { trendCeiling } from "@/lib/admin/overview";
import { useAdminOverviewData } from "./AdminOverviewProvider";
import { useComingSoon } from "./ComingSoon";

/* ---------------- Line chart helpers ---------------- */
const W = 560;
const H = 200;
const PAD_L = 30;
const PAD_R = 8;
const PAD_T = 12;
const PAD_B = 22;
const PLOT_W = W - PAD_L - PAD_R;
const PLOT_H = H - PAD_T - PAD_B;

const xFor = (i: number, n: number) =>
  n > 1 ? PAD_L + (i / (n - 1)) * PLOT_W : PAD_L + PLOT_W / 2;

function smooth(pts: { x: number; y: number }[]) {
  if (pts.length < 2) return "";
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

export function AppointmentsTrendCard() {
  const comingSoon = useComingSoon();
  const { trendDays, trendSeries } = useAdminOverviewData();
  const [active, setActive] = useState(() =>
    Math.max(0, Math.min(3, trendDays.length - 1)),
  );
  const n = trendDays.length;
  const maxY = trendCeiling(trendSeries);
  const yFor = (value: number) => PAD_T + PLOT_H - (value / maxY) * PLOT_H;
  const yTicks = Array.from({ length: 5 }, (_, index) => Math.round((maxY / 4) * index));

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const idx = Math.round(((x - PAD_L) / PLOT_W) * (n - 1));
    setActive(Math.max(0, Math.min(n - 1, idx)));
  };

  const defaultIndex = Math.max(0, Math.min(3, n - 1));
  const safeActive = Math.max(0, Math.min(active, n - 1));
  const leftPct = (xFor(safeActive, n) / W) * 100;

  return (
    <div className="min-w-0 rounded-2xl border border-line bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">Appointments Overview</h3>
          <p className="mt-0.5 text-[12.5px] text-[#7A8B9C] dark:text-foreground-muted">
            Track appointment trends and clinic activity over time.
          </p>
        </div>
        <button
          type="button"
          onClick={() => comingSoon("Date range")}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line px-2 py-1 text-[12px] text-[#5B6B7C] dark:text-foreground-secondary transition hover:bg-surface-hover dark:text-foreground-secondary"
        >
          Last 7 Days <ChevronDown size={11} />
        </button>
      </div>

      <div className="relative mt-3">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full"
          role="img"
          aria-label="Appointments overview line chart for the last 7 days"
          onMouseMove={handleMove}
          onMouseLeave={() => setActive(defaultIndex)}
        >
          {/* grid + y labels */}
          {yTicks.map((t) => (
            <g key={t}>
              <line
                x1={PAD_L}
                x2={W - PAD_R}
                y1={yFor(t)}
                y2={yFor(t)}
                className="stroke-[#EDF2F4] dark:stroke-[#2E5B4D]"
                strokeWidth="1"
              />
              <text
                x={PAD_L - 6}
                y={yFor(t) + 3}
                textAnchor="end"
                className="fill-[#9AA9B8] dark:fill-[#BFD0C7]"
                style={{ fontSize: 8 }}
              >
                {t}
              </text>
            </g>
          ))}

          {/* x labels */}
          {trendDays.map((d, i) => (
            <text
              key={d}
              x={xFor(i, n)}
              y={H - 6}
              textAnchor="middle"
              className="fill-[#9AA9B8] dark:fill-[#BFD0C7]"
              style={{ fontSize: 8 }}
            >
              {d}
            </text>
          ))}

          {/* active guideline */}
          <line
            x1={xFor(safeActive, n)}
            x2={xFor(safeActive, n)}
            y1={PAD_T}
            y2={PAD_T + PLOT_H}
            className="stroke-[#CBD5E1] dark:stroke-[#467063]"
            strokeWidth="1"
            strokeDasharray="3 3"
          />

          {/* series */}
          {trendSeries.map((s) => {
            const pts = s.data.map((v, i) => ({ x: xFor(i, n), y: yFor(v) }));
            return (
              <g key={s.key}>
                <path d={smooth(pts)} fill="none" stroke={s.color} strokeWidth="2" strokeLinecap="round" />
                {pts.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x}
                    cy={p.y}
                    r={i === safeActive ? 3.4 : 2.2}
                    className="fill-white dark:fill-[#1F4238]"
                    stroke={s.color}
                    strokeWidth="1.8"
                  />
                ))}
              </g>
            );
          })}
        </svg>

        {/* tooltip */}
        <div
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-line bg-surface-elevated px-2.5 py-1.5 shadow-pop"
          style={{ left: `${Math.min(84, Math.max(16, leftPct))}%` }}
        >
          <p className="text-[11.5px] font-semibold text-[#0F2D4A] dark:text-foreground">{trendDays[safeActive]}</p>
          <div className="mt-1 space-y-0.5">
            {trendSeries.map((s) => (
              <div key={s.key} className="flex items-center gap-1 text-[10px] text-[#5B6B7C] dark:text-foreground-secondary">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.color }} />
                {s.label}
                <span className="ml-auto font-semibold text-[#0F2D4A] dark:text-foreground">{s.data[safeActive]}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* legend */}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        {trendSeries.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5 text-[12px] text-[#5B6B7C] dark:text-foreground-secondary">
            <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Donut ---------------- */
const SIZE = 150;
const R = 56;
const CIRC = 2 * Math.PI * R;

export function DepartmentDonutCard() {
  const comingSoon = useComingSoon();
  const { departments, departmentTotal } = useAdminOverviewData();
  let acc = 0;
  const segments = departments.map((d) => {
    const len = (d.percent / 100) * CIRC;
    const seg = { ...d, len, offset: acc };
    acc += len;
    return seg;
  });

  return (
    <div className="min-w-0 rounded-2xl border border-line bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">Appointments by Department</h3>
          <p className="mt-0.5 text-[12.5px] text-[#7A8B9C] dark:text-foreground-muted">Distribution of today&apos;s appointments.</p>
        </div>
        <button
          type="button"
          onClick={() => comingSoon("Department filter")}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line px-2 py-1 text-[12px] text-[#5B6B7C] dark:text-foreground-secondary transition hover:bg-surface-hover dark:text-foreground-secondary"
        >
          Today <ChevronDown size={11} />
        </button>
      </div>

      {departments.length === 0 ? (
        <div className="mt-3 grid place-items-center rounded-xl border border-dashed border-line px-4 py-10 text-center">
          <p className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
            No appointments today
          </p>
          <p className="mt-0.5 text-[12px] text-[#7A8B9C] dark:text-foreground-muted">
            The distribution appears once appointments are booked.
          </p>
        </div>
      ) : (
        <div className="mt-3 flex items-center gap-3">
          <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }}>
            <svg
              width={SIZE}
              height={SIZE}
              viewBox={`0 0 ${SIZE} ${SIZE}`}
              role="img"
              aria-label="Appointments by department donut chart"
            >
              <g transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}>
                {segments.map((s) => (
                  <circle
                    key={s.label}
                    cx={SIZE / 2}
                    cy={SIZE / 2}
                    r={R}
                    fill="none"
                    stroke={s.color}
                    strokeWidth="20"
                    strokeDasharray={`${Math.max(0, s.len - 1.5)} ${CIRC - Math.max(0, s.len - 1.5)}`}
                    strokeDashoffset={-s.offset}
                  />
                ))}
              </g>
            </svg>
            <div className="absolute inset-0 grid place-content-center text-center">
              <span className="text-[19px] font-bold leading-none text-[#0F2D4A] dark:text-foreground">
                {departmentTotal}
              </span>
              <span className="mt-0.5 text-[11.5px] text-[#7A8B9C] dark:text-foreground-muted">Total</span>
            </div>
          </div>

          <ul className="min-w-0 flex-1 space-y-1">
            {departments.map((d) => (
              <li key={d.label} className="flex items-center gap-1.5 text-[12px]">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: d.color }} />
                <span className="truncate text-[#5B6B7C] dark:text-foreground-secondary">{d.label}</span>
                <span className="ml-auto font-semibold text-[#0F2D4A] dark:text-foreground">{d.percent}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
