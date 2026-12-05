"use client";

import { Bookmark, BriefcaseMedical, Heart, MapPin, Star } from "lucide-react";
import { DoctorPortrait } from "../DoctorPortrait";
import type { Doctor } from "@/lib/mock/doctors";
import { cn } from "@/lib/cn";

/**
 * Discovery card from the approved My Doctors reference: portrait, public
 * professional information, patient rating and the two actions (save + view).
 */
export function DoctorCard({
  doctor,
  favorite,
  onToggleFavorite,
  onView,
}: {
  doctor: Doctor;
  favorite: boolean;
  onToggleFavorite: () => void;
  onView: () => void;
}) {
  return (
    <article className="group flex flex-col rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-3.5 shadow-[0_10px_30px_-26px_rgba(15,45,74,0.35)] transition-shadow duration-200 hover:border-[#CFE9E5] dark:hover:border-primary/50 dark:border-border hover:shadow-[0_16px_36px_-26px_rgba(15,45,74,0.4)] motion-safe:transition-transform motion-safe:hover:-translate-y-0.5">
      <div className="flex items-start justify-between gap-2">
        <DoctorPortrait
          name={doctor.name}
          photoUrl={doctor.photoUrl}
          size={118}
          shape="rounded"
          className="bg-[#EFF7F7] dark:bg-surface-muted"
        />

        <button
          type="button"
          onClick={onToggleFavorite}
          aria-pressed={favorite}
          aria-label={
            favorite
              ? `Remove ${doctor.name} from saved doctors`
              : `Save ${doctor.name} to your doctors`
          }
          className={cn(
            "grid h-8 w-8 shrink-0 place-items-center rounded-full transition",
            favorite
              ? "bg-[#FFF0F2] dark:bg-[#E5484D]/20 text-[#E5486B] dark:text-[#FFC9D1]"
              : "text-[#9AA9B8] dark:text-foreground-muted hover:bg-[#FFF5F6] dark:hover:bg-[#E5484D]/25 dark:bg-[#E5484D]/20 hover:text-[#E5486B] dark:text-[#FFC9D1]",
          )}
        >
          <Heart size={16} fill={favorite ? "currentColor" : "none"} />
        </button>
      </div>

      <div className="mt-3 min-w-0">
        <h3 className="truncate text-[14px] font-bold tracking-[-0.01em] text-[#0F2D4A] dark:text-foreground">
          {doctor.name}
        </h3>
        <p className="mt-0.5 truncate text-[12.5px] font-medium text-[#3FA3C4] dark:text-[#93C5FD]">
          {doctor.specialty}
        </p>

        {/* Ratings and review counts only render when real reviews exist.
            There is no review table yet, so the block is omitted entirely
            rather than printing a fabricated "0.0 (0 reviews)". */}
        {doctor.reviews > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
            <span className="inline-flex items-center gap-1">
              <Star size={12} className="fill-[#F5A623] text-[#F5A623]" />
              <span className="font-semibold text-[#0F2D4A] dark:text-foreground">{doctor.rating.toFixed(1)}</span>
              <span className="text-[#8A99A8] dark:text-foreground-muted">({doctor.reviews} reviews)</span>
            </span>
          </div>
        )}

        {doctor.years > 0 && (
          <p className="mt-1.5 flex items-center gap-1.5 text-[12px] text-[#5B6B7C] dark:text-foreground-secondary">
            <BriefcaseMedical size={12} className="shrink-0 text-[#9AA9B8] dark:text-foreground-muted" />
            {doctor.years}+ years experience
          </p>
        )}

        <p className="mt-1.5 flex items-start gap-1.5 text-[12px] leading-snug text-[#5B6B7C] dark:text-foreground-secondary">
          <MapPin size={12} className="mt-[1px] shrink-0 text-[#9AA9B8] dark:text-foreground-muted" />
          <span className="min-w-0">
            <span className="block truncate">{doctor.clinic}</span>
            <span className="block text-[#8A99A8] dark:text-foreground-muted">{doctor.city}, Egypt</span>
          </span>
        </p>
      </div>

      <div className="mt-3 flex items-center gap-2 border-t border-[#EDF3F3] dark:border-border pt-3">
        <button
          type="button"
          onClick={onView}
          className="inline-flex h-9 flex-1 items-center justify-center rounded-lg bg-[#E6F9F6] dark:bg-primary/10 px-3 text-[12px] font-semibold text-[#0A9189] dark:text-[#F4F8F5] transition hover:bg-[#D7F4EF] dark:hover:bg-primary/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A9189]"
        >
          View Details
        </button>
        <button
          type="button"
          onClick={onToggleFavorite}
          aria-pressed={favorite}
          aria-label={favorite ? "Remove from saved doctors" : "Save this doctor"}
          className={cn(
            "grid h-9 w-9 shrink-0 place-items-center rounded-lg border transition",
            favorite
              ? "border-[#F8D6DC] bg-[#FFF5F6] dark:bg-[#E5484D]/20 text-[#E5486B] dark:text-[#FFC9D1]"
              : "border-[#E6EFEE] dark:border-border bg-white dark:bg-surface text-[#9AA9B8] dark:text-foreground-muted hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:text-[#0A9189] dark:hover:text-primary-light",
          )}
        >
          <Bookmark size={14} fill={favorite ? "currentColor" : "none"} />
        </button>
      </div>
    </article>
  );
}
