/**
 * Profile-picture API.
 *
 * Session-scoped by design: every call acts on the signed-in account, so the
 * client never sends a user id and cannot target someone else's picture.
 */
import { request, requestForm } from "./admin";

export type AvatarResponse = { avatar: string | null };

export const avatarApi = {
  /** The caller's own picture URL, or null. */
  me: () => request<AvatarResponse>("/api/avatars/me"),

  /** Replace the caller's picture. Multipart, so the browser sets the boundary. */
  upload: (file: File) => {
    const form = new FormData();
    form.append("file", file, file.name);
    return requestForm<AvatarResponse>("/api/avatars/me", form);
  },

  /** Remove the caller's picture. Idempotent. */
  remove: () => request<AvatarResponse>("/api/avatars/me", { method: "DELETE" }),
};

/** Broadcast so the account menu refreshes without a page reload. */
export const AVATAR_UPDATED_EVENT = "medora:avatar-updated";

export function announceAvatarChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AVATAR_UPDATED_EVENT));
  }
}
