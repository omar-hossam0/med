"use client";

import { useCallback, useEffect, useState } from "react";
import { AVATAR_UPDATED_EVENT, avatarApi } from "@/lib/api/avatar";

/**
 * The signed-in account's picture URL, shared by every surface that renders it.
 *
 * One hook rather than one fetch per component: the account menu, a profile
 * header and the uploader all show the same picture, and all of them must update
 * together when it changes. The `?v=` suffix is a cache-buster — the URL is
 * stable per account, so without it the browser keeps showing the old image.
 */
export function useOwnAvatar(): [string | null, () => void] {
  const [avatar, setAvatar] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await avatarApi.me();
      setAvatar(result.avatar ? `${result.avatar}?v=${Date.now()}` : null);
    } catch {
      // Initials are the fallback; a failed read is not worth an error banner.
    }
  }, []);

  useEffect(() => {
    void load();
    const onChange = () => void load();
    window.addEventListener(AVATAR_UPDATED_EVENT, onChange);
    return () => window.removeEventListener(AVATAR_UPDATED_EVENT, onChange);
  }, [load]);

  return [avatar, () => void load()];
}
