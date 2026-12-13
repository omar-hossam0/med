"use client";

/**
 * `next/image` is disabled for this file on purpose: the source is a same-origin
 * authenticated endpoint (`/api/avatars/:id`), which the image optimiser cannot
 * fetch without a custom loader, and the asset is a ≤ 2 MB profile picture
 * rather than page content. A plain <img> is the correct tool here.
 */
/* eslint-disable @next/next/no-img-element */

import { useState } from "react";

/**
 * The picture inside an avatar.
 *
 * Split into its own client component so `Avatar` stays free of hooks and can
 * still be used from a server component. It also owns the failure fallback: if
 * the image 404s (the account removed it in another tab) the parent's initials
 * take over, because a broken-image glyph reads as a bug rather than as
 * "no picture yet".
 */
export function AvatarImage({
  src,
  name,
  size,
  roundedClassName,
  className,
}: {
  src: string;
  name: string;
  size: number;
  roundedClassName: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  const initials = name
    .replace(/^Dr\.\s*/i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

  if (failed) {
    return (
      <span
        aria-hidden
        className={`inline-grid shrink-0 place-items-center font-semibold text-white ring-2 ring-white ${roundedClassName} ${className ?? ""}`}
        style={{
          width: size,
          height: size,
          background: "linear-gradient(135deg,#0A9189,#16B8AA)",
          fontSize: Math.round(size * 0.36),
        }}
      >
        {initials}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt=""
      aria-hidden
      width={size}
      height={size}
      onError={() => setFailed(true)}
      className={`shrink-0 object-cover ring-2 ring-white ${roundedClassName} ${className ?? ""}`}
      style={{ width: size, height: size }}
    />
  );
}
