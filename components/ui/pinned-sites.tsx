"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  getPinnedSites,
  PINNED_EVENT,
  PINNED_KEY,
  togglePinSite,
} from "@/lib/wayback/history";

export function PinnedSites() {
  const [sites, setSites] = useState<string[]>([]);

  useEffect(() => {
    const sync = () => setSites(getPinnedSites());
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
  }, []);

  if (sites.length === 0) return null;

  return (
    <section
      aria-labelledby="pinned-sites-heading"
      className="border-t border-warmline/60 py-14"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-[0.2em] text-ink-faint uppercase">
            Watchlist
          </p>
          <h2 id="pinned-sites-heading" className="mt-2 font-serif text-3xl text-ink">
            Pinned websites
          </h2>
        </div>
        <Link href="/saved" className="u-link text-sm text-sienna-deep">
          View saved findings →
        </Link>
      </div>

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {sites.map((site) => (
          <div
            key={site}
            className="flex flex-col justify-between gap-4 rounded-xl border border-warmline/70 bg-card p-5 shadow-whisper"
          >
            <div>
              <Link
                href={`/archive/${site}`}
                className="u-link font-serif text-xl text-ink"
              >
                {site}
              </Link>
            </div>
            <div className="flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3">
                <Link
                  href={`/timeline/${site}`}
                  className="u-link text-ink-muted hover:text-ink"
                >
                  Timeline
                </Link>
                <Link
                  href={`/compare?url=${encodeURIComponent(site)}`}
                  className="u-link text-sienna-deep"
                >
                  Compare
                </Link>
              </div>
              <button
                type="button"
                onClick={() => togglePinSite(site)}
                className="u-link text-ink-faint hover:text-rose"
                aria-label={`Unpin ${site}`}
              >
                Unpin
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
