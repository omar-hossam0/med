"use client";

/**
 * Profile-picture dialog for roles that have no profile page.
 *
 * The doctor and admin dashboards have no `/profile` route — their account menu
 * still says "coming soon" — but every account must be able to set its picture.
 * Rather than inventing two new pages and sidebar entries, this dialog carries
 * the one thing the profile would have offered for the picture.
 *
 * It is intentionally not a general "profile" replacement: name, email and
 * settings are out of scope and are not faked here.
 */

import { useEffect } from "react";
import { X } from "lucide-react";
import { AvatarUploader } from "./AvatarUploader";

export function ProfilePictureDialog({
  open,
  onClose,
  name,
}: {
  open: boolean;
  onClose: () => void;
  name: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[130] grid place-items-center px-4">
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-[#0B1F2A]/45 backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-picture-title"
        className="relative w-full max-w-[420px] rounded-2xl border border-[#E6EFEE] bg-white p-4 shadow-[0_28px_60px_-30px_rgba(15,45,74,0.55)] dark:border-border dark:bg-surface"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="profile-picture-title"
              className="text-[14px] font-bold text-[#0F2D4A] dark:text-foreground"
            >
              Profile picture
            </h2>
            <p className="mt-0.5 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
              Shown wherever your avatar appears.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[#5B6B7C] transition hover:bg-[#F1F5F4] dark:text-foreground-muted dark:hover:bg-surface-hover"
          >
            <X size={14} aria-hidden />
          </button>
        </div>

        <div className="mt-3">
          <AvatarUploader name={name} />
        </div>
      </div>
    </div>
  );
}
