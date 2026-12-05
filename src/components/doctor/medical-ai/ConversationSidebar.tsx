"use client";

import { useMemo, useState } from "react";
import { MessageSquare, MoreVertical, Plus, Search } from "lucide-react";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import { conversationGroups, formatMessageTime } from "@/lib/medical-ai/mock-data";
import type { Conversation } from "@/lib/medical-ai/types";
import { cn } from "@/lib/cn";

const GROUP_LABEL = {
  today: "Today",
  week: "This Week",
  earlier: "Earlier",
} as const;

export function ConversationSidebar({
  conversations,
  activeId,
  disabled,
  onSelect,
  onNew,
  onRename,
  onDelete,
  onCloseDrawer,
}: {
  conversations: Conversation[];
  activeId: string | null;
  disabled: boolean;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onCloseDrawer?: () => void;
}) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [menuId, setMenuId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<Conversation | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleting, setDeleting] = useState<Conversation | null>(null);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return conversations.filter((conversation) => !term || conversation.title.toLowerCase().includes(term));
  }, [conversations, search]);
  const groups = conversationGroups(filtered);

  return (
    <aside className="flex h-full min-h-0 flex-col rounded-2xl border border-[#E6EFEE] bg-white p-2.5 shadow-[0_10px_30px_-26px_rgba(15,45,74,0.35)] dark:border-border dark:bg-surface">
      <button
        type="button"
        onClick={onNew}
        disabled={disabled}
        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(100deg,#087F78_0%,#00645F_100%)] text-[13px] font-semibold text-white shadow-[0_12px_22px_-14px_rgba(10,145,137,0.8)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-none dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
      >
        <Plus size={15} aria-hidden />
        New Conversation
      </button>

      <div className="mt-3 flex items-center justify-between px-0.5">
        <h2 className="text-[12.5px] font-bold text-[#0F2D4A] dark:text-foreground">Conversation History</h2>
        <button
          type="button"
          onClick={() => setSearchOpen((open) => !open)}
          aria-label="Search conversations"
          aria-expanded={searchOpen}
          className="grid h-7 w-7 place-items-center rounded-full text-[#5B6B7C] transition hover:bg-[#F1F8F7] dark:text-foreground-secondary dark:hover:bg-surface-hover"
        >
          <Search size={14} aria-hidden />
        </button>
      </div>

      {searchOpen ? (
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search conversations..."
          aria-label="Search conversations"
          className="mt-2 h-8 w-full rounded-lg border border-[#E1EBEA] bg-white px-2.5 text-[12px] text-[#0F2D4A] outline-none focus:border-[#087F78] dark:border-border dark:bg-input-background dark:text-foreground"
        />
      ) : null}

      <div className="mt-2 min-h-0 flex-1 overflow-y-auto pr-0.5">
        {filtered.length === 0 ? (
          <p className="px-2 py-6 text-center text-[11.5px] text-[#5B6B7C] dark:text-foreground-muted">
            {disabled ? "Select a patient to see conversations." : "No conversations yet."}
          </p>
        ) : (
          (Object.keys(groups) as (keyof typeof groups)[]).map((key) =>
            groups[key].length === 0 ? null : (
              <div key={key} className="mb-2.5">
                <p className="px-1.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#5B6B7C] dark:text-foreground-muted">
                  {GROUP_LABEL[key]}
                </p>
                <ul className="space-y-1">
                  {groups[key].map((conversation) => {
                    const active = conversation.id === activeId;
                    return (
                      <li key={conversation.id} className="relative">
                        <div
                          className={cn(
                            "flex items-center gap-2 rounded-xl px-2 py-2 transition",
                            active
                              ? "bg-[#E7FBF8] dark:bg-primary/20"
                              : "hover:bg-[#F5FAFA] dark:hover:bg-surface-hover",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelect(conversation.id);
                              onCloseDrawer?.();
                            }}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            <span
                              className={cn(
                                "grid h-7 w-7 shrink-0 place-items-center rounded-lg",
                                active
                                  ? "bg-white text-[#087F78] dark:bg-primary/25 dark:text-primary-dark"
                                  : "bg-[#F1F8F7] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary",
                              )}
                            >
                              <MessageSquare size={13} aria-hidden />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span
                                className={cn(
                                  "block truncate text-[12.5px]",
                                  active
                                    ? "font-semibold text-[#087F78] dark:text-primary-dark"
                                    : "font-medium text-[#0F2D4A] dark:text-foreground",
                                )}
                              >
                                {conversation.title}
                              </span>
                              <span className="mt-0.5 block text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">
                                {formatMessageTime(conversation.updatedAt)}
                              </span>
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Actions for ${conversation.title}`}
                            onClick={() => setMenuId(menuId === conversation.id ? null : conversation.id)}
                            className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[#5B6B7C] transition hover:bg-white/70 dark:text-foreground-muted dark:hover:bg-surface-hover"
                          >
                            <MoreVertical size={13} aria-hidden />
                          </button>
                        </div>

                        {menuId === conversation.id ? (
                          <div className="absolute right-1 top-9 z-20 w-36 overflow-hidden rounded-lg border border-border bg-white py-1 shadow-pop dark:bg-surface-elevated">
                            <button
                              type="button"
                              onClick={() => {
                                setRenaming(conversation);
                                setRenameValue(conversation.title);
                                setMenuId(null);
                              }}
                              className="block w-full px-3 py-1.5 text-left text-[11.5px] text-[#33475B] hover:bg-[#F5FAFA] dark:text-foreground dark:hover:bg-surface-hover"
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeleting(conversation);
                                setMenuId(null);
                              }}
                              className="block w-full px-3 py-1.5 text-left text-[11.5px] text-[#E5484D] hover:bg-[#FDECEF] dark:text-[#FFC9D1] dark:hover:bg-[#E5484D]/20"
                            >
                              Delete
                            </button>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ),
          )
        )}
      </div>

      <DoctorOverlay
        open={Boolean(renaming)}
        onClose={() => setRenaming(null)}
        title="Rename conversation"
        variant="dialog"
      >
        <div className="space-y-3">
          <input
            value={renameValue}
            onChange={(event) => setRenameValue(event.target.value)}
            aria-label="Conversation title"
            className="h-10 w-full rounded-xl border border-border bg-white px-3 text-[13px] text-[#0F2D4A] outline-none focus:border-[#087F78] dark:bg-input-background dark:text-foreground"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRenaming(null)} className="rounded-full border border-border px-3 py-1.5 text-[11.5px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                if (renaming && renameValue.trim()) onRename(renaming.id, renameValue.trim());
                setRenaming(null);
              }}
              className="rounded-full bg-[#087F78] px-3 py-1.5 text-[11.5px] font-semibold text-white dark:bg-primary dark:text-primary-foreground"
            >
              Save
            </button>
          </div>
        </div>
      </DoctorOverlay>

      <DoctorOverlay
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete conversation"
        description="This removes the conversation from this demo session only."
        variant="dialog"
      >
        <p className="text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
          No patient record or indexed medical document is affected.
        </p>
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={() => setDeleting(null)} className="rounded-full border border-border px-3 py-1.5 text-[11.5px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              if (deleting) onDelete(deleting.id);
              setDeleting(null);
            }}
            className="rounded-full bg-[#D92B33] px-3 py-1.5 text-[11.5px] font-semibold text-white"
          >
            Delete
          </button>
        </div>
      </DoctorOverlay>
    </aside>
  );
}
