"use client";

import { useEffect, useState } from "react";
import {
  isSitePinned,
  PINNED_EVENT,
  PINNED_KEY,
  togglePinSite,
} from "@/lib/wayback/history";

export function PinSiteButton({ url }: { url: string }) {
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    const sync = () => setPinned(isSitePinned(url));
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === PINNED_KEY) {
        sync();
      }
    };
    sync();
    window.addEventListener(PINNED_EVENT, sync);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(PINNED_EVENT, sync);
      window.removeEventListener("storage", handleStorage);
    };
  }, [url]);

  return (
    <button
      type="button"
      onClick={() => setPinned(togglePinSite(url))}
      aria-pressed={pinned}
      className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
        pinned
          ? "border-sienna bg-sienna-soft/70 text-sienna-deep"
          : "border-warmline bg-card text-ink-muted hover:border-ink-faint hover:text-ink"
      }`}
    >
      <svg
        width="13"
        height="13"
        viewBox="0 0 16 16"
        fill={pinned ? "currentColor" : "none"}
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M8 2.2l1.8 3.7 4 .6-2.9 2.8.7 4-3.6-1.9-3.6 1.9.7-4L2.2 6.5l4-.6L8 2.2z"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
      </svg>
      <span>{pinned ? "Pinned" : "Pin site"}</span>
    </button>
  );
}
