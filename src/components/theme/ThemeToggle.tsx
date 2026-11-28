"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { cn } from "@/lib/cn";

/**
 * ThemeToggle — compact icon button to switch between Light and Dark Mode.
 *
 * Shows Moon in Light Mode (click → Dark Mode) and Sun in Dark Mode
 * (click → Light Mode). Synchronized across all instances via the global
 * ThemeProvider, so clicking any toggle updates the whole application.
 */
export function ThemeToggle({
  size = "md",
  className,
}: {
  size?: "sm" | "md";
  className?: string;
}) {
  const { theme, toggle, mounted } = useTheme();

  const isDark = theme === "dark";
  const Icon = isDark ? Sun : Moon;
  const label = isDark ? "Switch to Light Mode" : "Switch to Dark Mode";

  const sizes = {
    sm: "h-8 w-8 text-[12px]",
    md: "h-9 w-9 text-[13px]",
  } as const;

  const iconSize = size === "sm" ? 16 : 18;

  if (!mounted) {
    return (
      <button
        type="button"
        disabled
        aria-label="Theme toggle"
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-full border border-transparent bg-transparent text-foreground-muted transition",
          sizes[size],
          className,
        )}
        aria-disabled="true"
      >
        <Moon size={iconSize} aria-hidden className="opacity-40" />
        <span className="sr-only">Loading theme…</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full border border-transparent bg-transparent text-foreground-secondary transition-colors duration-200 hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/40 active:scale-95",
        sizes[size],
        className,
      )}
    >
      <Icon size={iconSize} aria-hidden />
      <span className="sr-only">{label}</span>
    </button>
  );
}
