"use client";

/**
 * Profile-picture upload card.
 *
 * One component for every role: the endpoint is session-scoped, so a patient, a
 * doctor, a receptionist and an administrator all use the same call and the same
 * validation. Client-side checks are for feedback only — the backend re-derives
 * the type from the file signature and re-checks the size.
 */

import { useRef, useState } from "react";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { ApiError } from "@/lib/api/admin";
import { announceAvatarChange, avatarApi } from "@/lib/api/avatar";
import { useOwnAvatar } from "@/lib/useOwnAvatar";
import { Avatar } from "@/components/patient/ui";
import { cn } from "@/lib/cn";

const MAX_BYTES = 2 * 1024 * 1024;
const ACCEPT = "image/jpeg,image/png,image/webp";

function describe(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "file_too_large") return "The image must be 2 MB or smaller.";
    if (error.code === "unsupported_media_type") return "Choose a JPEG, PNG or WebP image.";
    if (error.status === 401) return "Your session has expired. Please sign in again.";
    return error.message;
  }
  return "The picture could not be uploaded. Please try again.";
}

export function AvatarUploader({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [src, refresh] = useOwnAvatar();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async (file: File | undefined) => {
    if (!file || busy) return;
    setError(null);

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Choose a JPEG, PNG or WebP image.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("The image must be 2 MB or smaller.");
      return;
    }

    setBusy(true);
    try {
      await avatarApi.upload(file);
      // The event refreshes every listener, including this hook.
      announceAvatarChange();
      refresh();
    } catch (caught) {
      setError(describe(caught));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await avatarApi.remove();
      announceAvatarChange();
      refresh();
    } catch (caught) {
      setError(describe(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn("flex items-center gap-3", className)}>
      <div className="relative">
        <Avatar name={name} size={64} src={src} />
        <span className="absolute -bottom-1 -right-1 grid h-6 w-6 place-items-center rounded-full bg-[#0A9189] text-white ring-2 ring-white dark:bg-primary dark:text-primary-foreground dark:ring-surface">
          <Camera size={11} aria-hidden />
        </span>
      </div>

      <div className="min-w-0">
        <p className="text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">Profile picture</p>
        <p className="text-[11px] text-[#5B6B7C] dark:text-foreground-muted">
          JPEG, PNG or WebP · up to 2 MB
        </p>

        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#0A9189] px-3 text-[11.5px] font-semibold text-white transition hover:bg-[#088077] disabled:opacity-60 dark:bg-primary dark:text-primary-foreground"
          >
            {busy ? <Loader2 size={12} className="animate-spin" aria-hidden /> : <Camera size={12} aria-hidden />}
            {busy ? "Uploading…" : src ? "Change photo" : "Upload photo"}
          </button>

          {src ? (
            <button
              type="button"
              onClick={() => void remove()}
              disabled={busy}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-[#E1EBEA] px-3 text-[11.5px] font-semibold text-[#5B6B7C] transition hover:bg-[#FDECEF] dark:hover:bg-[#E5484D]/15 hover:text-[#9B2C3A] disabled:opacity-60 dark:border-border dark:text-foreground-secondary"
            >
              <Trash2 size={11} aria-hidden /> Remove
            </button>
          ) : null}
        </div>

        {error ? (
          <p role="alert" className="mt-1 text-[11px] font-medium text-[#D33A4A] dark:text-[#FDA4AF]">
            {error}
          </p>
        ) : null}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        onChange={(event) => void pick(event.target.files?.[0])}
      />
    </div>
  );
}
