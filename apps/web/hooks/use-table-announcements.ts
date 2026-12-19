"use client";

// Screen-reader announcements for the Live tables board. Mirrors
// hooks/use-kds-announcements.ts: one persistent, always-mounted polite
// region receives short, deduplicated messages for real changes only, never
// for the initial load and never once per poll.
import { useEffect, useRef, useState } from "react";
import type { Translate } from "@/lib/i18n/context";
import {
  attentionChanges,
  formatAttentionAnnouncement,
  type AttentionRow,
} from "@/lib/table-announcements";

export function useTableAnnouncements(
  rows: readonly AttentionRow[] | undefined,
  t: Translate,
): string {
  const [message, setMessage] = useState("");
  // Last state we saw per table, so a refetch never repeats an announcement.
  const seen = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    if (!rows) return;
    const { changes, next } = attentionChanges(seen.current, rows);
    seen.current = next;
    if (!changes.length) return;
    const last = changes[changes.length - 1];
    setMessage(formatAttentionAnnouncement(last, t));
  }, [rows, t]);

  return message;
}
