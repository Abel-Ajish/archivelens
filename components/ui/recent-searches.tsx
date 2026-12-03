"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { isValidUrl } from "@/lib/wayback/utils";

const STORAGE_KEY = "archivelens-recent";
const RECENT_EVENT = "archivelens-recent-change";
const MAX_RECENT = 6;

function getRecent(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && isValidUrl(item))
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export function addRecentSearch(url: string): void {
  if (typeof window === "undefined" || !isValidUrl(url)) return;
  try {
    const recent = getRecent().filter((u) => u !== url);
    recent.unshift(url);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(recent.slice(0, MAX_RECENT)));
    window.dispatchEvent(new CustomEvent(RECENT_EVENT));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function clearRecentSearches(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new CustomEvent(RECENT_EVENT));
  } catch {
    // Ignore storage errors
  }
}

export function RecentSearchTracker({ url }: { url: string }) {
  useEffect(() => {
    addRecentSearch(url);
  }, [url]);
  return null;
}

export function RecentSearches() {
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => {
    const sync = () => setRecent(getRecent());
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === STORAGE_KEY) {
        sync();
      }
    };
    sync();
    window.addEventListener(RECENT_EVENT, sync);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(RECENT_EVENT, sync);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  if (recent.length === 0) return null;

  return (
    <div className="mt-10 flex flex-col items-center gap-3">
      <div className="flex items-center gap-3">
        <span className="text-sm text-ink-faint">Recent searches</span>
        <span aria-hidden="true" className="text-ink-faint">·</span>
        <button
          type="button"
          onClick={clearRecentSearches}
          className="u-link text-xs text-ink-faint hover:text-ink"
        >
          Clear
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
        {recent.map((url) => (
          <Link
            key={url}
            href={`/archive/${url}`}
            className="u-link text-sm text-ink-muted hover:text-ink"
          >
            {url}
          </Link>
        ))}
      </div>
    </div>
  );
}
