"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { ArchivedPathEntry } from "@/app/api/wayback/paths/route";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { formatDate } from "@/lib/wayback/utils";

interface ArchivedPathsPanelProps {
  url: string;
}

export function ArchivedPathsPanel({ url }: ArchivedPathsPanelProps) {
  const [paths, setPaths] = useState<ArchivedPathEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [onlyHtml, setOnlyHtml] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    async function load() {
      try {
        const res = await fetch(
          `/api/wayback/paths?url=${encodeURIComponent(url)}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setError("Couldn't load archived subpages right now.");
          setLoading(false);
          return;
        }
        const data = (await res.json()) as { paths: ArchivedPathEntry[] };
        if (!controller.signal.aborted) {
          setPaths(data.paths);
          setLoading(false);
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setError("Couldn't load archived subpages right now.");
          setLoading(false);
        }
      }
    }

    load();
    return () => controller.abort();
  }, [url, reloadKey]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return paths.filter((item) => {
      if (onlyHtml && !item.mimetype.toLowerCase().includes("html")) {
        return false;
      }
      if (!q) return true;
      return item.path.toLowerCase().includes(q);
    });
  }, [onlyHtml, paths, query]);

  if (loading) {
    return (
      <div className="rounded-xl border border-warmline/60 bg-card px-6 py-10">
        <LoadingIndicator label="Discovering archived pages…" />
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 rounded-xl border border-warmline/60 bg-card px-6 py-10 text-center"
      >
        <p className="text-sm text-ink-muted">{error}</p>
        <button
          type="button"
          onClick={() => setReloadKey((k) => k + 1)}
          className="u-link text-xs text-sienna-deep"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-warmline/60 bg-card p-5 shadow-whisper">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-warmline/40 pb-4">
        <div>
          <h3 className="font-serif text-lg text-ink">
            Discovered pages under {url.split("/")[0]}
          </h3>
          <p className="mt-0.5 text-xs text-ink-faint">
            Select any archived path to explore its own history or open a snapshot.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter path (e.g. /about)…"
            aria-label="Filter archived subpages"
            className="w-52 rounded-lg border border-warmline bg-linen px-3 py-1.5 text-xs text-ink placeholder:text-ink-faint focus:border-sienna focus:outline-none"
          />
          <button
            type="button"
            aria-pressed={onlyHtml}
            onClick={() => setOnlyHtml((v) => !v)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              onlyHtml
                ? "border-sienna bg-sienna-soft/70 text-sienna-deep"
                : "border-warmline bg-transparent text-ink-muted hover:text-ink"
            }`}
          >
            {onlyHtml ? "HTML pages only" : "All file types"}
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="py-10 text-center text-sm text-ink-muted">
          No archived subpages match this filter.
        </p>
      ) : (
        <ul className="warm-scroll max-h-[380px] divide-y divide-warmline/40 overflow-y-auto">
          {filtered.map((item) => (
            <li
              key={item.normalizedTarget}
              className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
            >
              <div className="min-w-0 flex-1">
                <Link
                  href={`/archive/${item.normalizedTarget}`}
                  className="u-link block truncate font-medium text-ink"
                >
                  {item.path}
                </Link>
                <p className="mt-0.5 text-xs text-ink-faint tabular-nums">
                  Sampled {formatDate(item.timestamp)} · {item.mimetype}
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <Link
                  href={`/archive/${item.normalizedTarget}`}
                  className="u-link text-ink-muted hover:text-ink"
                >
                  History →
                </Link>
                <Link
                  href={`/snapshot/${item.normalizedTarget}/${item.timestamp}?provider=wayback`}
                  className="u-link text-sienna-deep"
                >
                  Open snapshot →
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
