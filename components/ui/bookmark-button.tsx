"use client";

import { useEffect, useState } from "react";
import { showToast } from "./toast";
import {
  BOOKMARKS_EVENT,
  BOOKMARKS_STORAGE_KEY,
  isComparisonSaved,
  isSnapshotSaved,
  tryToggleSaveComparison,
  tryToggleSaveSnapshot,
} from "@/lib/wayback/bookmarks";

type BookmarkButtonProps =
  | {
      kind: "snapshot";
      url: string;
      timestamp: string;
      provider: string;
      variant?: "secondary" | "inline";
    }
  | {
      kind: "compare";
      url: string;
      timestampA: string;
      timestampB: string;
      provider: string;
      variant?: "secondary" | "inline";
    };

export function BookmarkButton(props: BookmarkButtonProps) {
  const [saved, setSaved] = useState(false);

  const kind = props.kind;
  const url = props.url;
  const keyA = props.kind === "snapshot" ? props.timestamp : props.timestampA;
  const keyB = props.kind === "snapshot" ? "" : props.timestampB;

  useEffect(() => {
    function sync() {
      if (kind === "snapshot") {
        setSaved(isSnapshotSaved(url, keyA));
      } else {
        setSaved(isComparisonSaved(url, keyA, keyB));
      }
    }
    function handleStorage(event: StorageEvent) {
      if (event.key === null || event.key === BOOKMARKS_STORAGE_KEY) {
        sync();
      }
    }
    sync();
    window.addEventListener(BOOKMARKS_EVENT, sync);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(BOOKMARKS_EVENT, sync);
      window.removeEventListener("storage", handleStorage);
    };
  }, [kind, url, keyA, keyB]);

  function handleClick() {
    if (props.kind === "snapshot") {
      const res = tryToggleSaveSnapshot({
        url: props.url,
        timestamp: props.timestamp,
        provider: props.provider,
      });
      if (!res.ok && res.error) {
        showToast({ title: "Couldn't save finding", detail: res.error, durationMs: 4000 });
        return;
      }
      setSaved(res.saved);
      if (res.saved) {
        showToast({ title: "Saved to findings", detail: props.url });
      }
    } else {
      const res = tryToggleSaveComparison({
        url: props.url,
        timestampA: props.timestampA,
        timestampB: props.timestampB,
        provider: props.provider,
      });
      if (!res.ok && res.error) {
        showToast({ title: "Couldn't save comparison", detail: res.error, durationMs: 4000 });
        return;
      }
      setSaved(res.saved);
      if (res.saved) {
        showToast({ title: "Saved to findings", detail: props.url });
      }
    }
  }

  const variant = props.variant ?? "secondary";
  const className =
    variant === "inline"
      ? `u-link inline-flex items-center gap-1.5 text-xs whitespace-nowrap ${
          saved ? "font-medium text-sienna-deep" : "text-ink-muted hover:text-ink"
        }`
      : `inline-flex items-center justify-center gap-2 rounded-lg border px-5 py-2.5 text-sm font-medium whitespace-nowrap transition-all duration-150 ${
          saved
            ? "border-sienna bg-sienna-soft/70 text-sienna-deep"
            : "border-warmline bg-transparent text-ink hover:border-ink-faint hover:bg-sand/40"
        }`;

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-pressed={saved}
      className={className}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill={saved ? "currentColor" : "none"}
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M4 2.5h8a.5.5 0 01.5.5v10.5l-4.5-3-4.5 3V3a.5.5 0 01.5-.5z"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
      <span>{saved ? "Saved" : "Save"}</span>
    </button>
  );
}
