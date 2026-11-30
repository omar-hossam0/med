"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Check, type LucideIcon } from "lucide-react";
import { Popover } from "@/components/ui/Popover";
import { cn } from "@/lib/cn";

export type SelectOption = { value: string; label: string; disabled?: boolean };

type Props = {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  options: SelectOption[];
  icon?: LucideIcon;
  iconClassName?: string;
  /** Trigger height in px (defaults to 50 to match the auth fields). */
  height?: number;
  /** Trigger corner radius utility. Auth fields use 14px, dashboards 12px. */
  radiusClassName?: string;
  /** Extra trigger classes (spacing tweaks per surface). */
  triggerClassName?: string;
  iconSize?: number;
};

/**
 * The single animated Select used across Medora.
 *
 * Visual + motion reference: the Sign Up page's original Gender Select
 * (rounded trigger, chevron rotation, 160ms panel fade/rise via `Popover`).
 * That component's *interaction* was right; its colours were not. Two things
 * are corrected here for both themes:
 *
 *  1. The option list is a fully opaque `menu-surface`. Previously the panel
 *     inherited a translucent elevated surface, so the page behind it showed
 *     through and the labels looked washed out.
 *  2. The selected row keeps the same light foreground as the rest of the
 *     list. It used to be `bg-primary-50 text-primary-dark`, which in Dark
 *     Mode is emerald text on a dark emerald row — unreadable.
 *
 * The listbox is focused programmatically and is excluded from the global
 * focus outline (see `globals.css`), which removes the extra rectangular
 * frame that appeared around the panel.
 */
export function SelectField({
  id,
  label,
  placeholder,
  value,
  onChange,
  error,
  options,
  icon: Icon,
  iconClassName = "text-ink-muted",
  height = 50,
  radiusClassName = "rounded-xl",
  triggerClassName,
  iconSize = 14,
}: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selectedLabel = selectedIndex >= 0 ? options[selectedIndex].label : "";

  useEffect(() => {
    if (open) {
      setActive(selectedIndex >= 0 ? selectedIndex : 0);
      requestAnimationFrame(() => listRef.current?.focus());
    }
  }, [open, selectedIndex]);

  const choose = (option: SelectOption) => {
    if (option.disabled) return;
    onChange(option.value);
    setOpen(false);
    anchorRef.current?.focus();
  };

  const move = (from: number, step: 1 | -1) => {
    let next = from;
    for (let i = 0; i < options.length; i += 1) {
      next = (next + step + options.length) % options.length;
      if (!options[next]?.disabled) return next;
    }
    return from;
  };

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => move(a, 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => move(a, -1));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(move(-1, 1));
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(move(options.length, -1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const option = options[active];
      if (option) choose(option);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div>
      <button
        id={id}
        ref={anchorRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen(true);
          }
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        style={{ height }}
        className={cn(
          "relative flex w-full items-center border bg-input-background text-left text-[13.5px] transition-[border-color,box-shadow,background-color] duration-150",
          Icon ? "pl-9 pr-9" : "pl-3 pr-8",
          radiusClassName,
          error
            ? "border-[#E5484D]/50 hover:border-[#E5484D]/70"
            : "border-input-border hover:border-primary/40",
          open && !error && "border-primary/60",
          triggerClassName,
        )}
      >
        {Icon && (
          <Icon
            size={iconSize}
            aria-hidden
            className={cn("pointer-events-none absolute left-3 top-1/2 -translate-y-1/2", iconClassName)}
          />
        )}
        <span className={cn("truncate", value ? "text-foreground" : "text-input-placeholder")}>
          {value ? selectedLabel : placeholder}
        </span>
        <ChevronDown
          size={iconSize + 2}
          aria-hidden
          className={cn(
            "pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-foreground-muted transition-transform duration-200 ease-out",
            open && "rotate-180",
          )}
        />
      </button>
      {error && (
        <p id={`${id}-error`} className="mt-1 text-[12px] font-medium text-[#E5484D] dark:text-[#FDA4AF]">
          {error}
        </p>
      )}

      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchorRef}
        matchWidth
        estimatedHeight={options.length * 40 + 16}
        className="p-1.5"
      >
        <div
          ref={listRef}
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          aria-activedescendant={open && options[active] ? `${id}-opt-${active}` : undefined}
          onKeyDown={onListKey}
          className="max-h-[260px] overflow-y-auto outline-none"
        >
          {options.map((o, i) => {
            const isSel = o.value === value;
            return (
              <button
                key={o.value}
                id={`${id}-opt-${i}`}
                type="button"
                role="option"
                aria-selected={isSel}
                aria-disabled={o.disabled || undefined}
                disabled={o.disabled}
                tabIndex={-1}
                data-active={i === active}
                onClick={() => choose(o)}
                onMouseEnter={() => !o.disabled && setActive(i)}
                className={cn(
                  "select-option h-10",
                  o.disabled && "cursor-not-allowed opacity-45",
                )}
              >
                <span className="truncate">{o.label}</span>
                {isSel && (
                  <Check size={15} aria-hidden className="accent-fg shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </Popover>
    </div>
  );
}
