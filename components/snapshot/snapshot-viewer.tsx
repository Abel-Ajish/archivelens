"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { Capture } from "@/lib/wayback/types";
import { Button } from "@/components/ui/button";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { getProvider } from "@/lib/wayback/providers";
import {
  formatDate,
  formatTime,
  monthOf,
} from "@/lib/wayback/utils";

function shiftMonth(month: string, delta: number): string {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(4, 6));
  const date = new Date(year, m - 1 + delta, 1);
  const y = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}${mm}`;
}

interface SnapshotViewerProps {
  url: string;
  timestamp: string;
  provider: string;
}

export function SnapshotViewer({ url, timestamp, provider }: SnapshotViewerProps) {
  const [neighbors, setNeighbors] = useState<{
    prev?: Capture;
    next?: Capture;
  }>({});
  const [loading, setLoading] = useState(true);
  const [neighborsError, setNeighborsError] = useState(false);
  const router = useRouter();

  const loadNeighbors = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setNeighborsError(false);
      const month = monthOf(timestamp);
      try {
        const res = await fetch(
          `/api/wayback/captures?url=${encodeURIComponent(url)}&from=${month}&to=${month}`,
          { signal },
        );
        if (signal?.aborted) return;
        if (!res.ok) {
          setNeighborsError(true);
          return;
        }
        const data = (await res.json()) as { captures: Capture[] };
        const index = data.captures.findIndex((c) => c.timestamp === timestamp);
        const result: { prev?: Capture; next?: Capture } = {};
        if (index > 0) {
          result.prev = data.captures[index - 1];
        } else {
          const prevMonth = shiftMonth(month, -1);
          const prevRes = await fetch(
            `/api/wayback/captures?url=${encodeURIComponent(url)}&from=${prevMonth}&to=${prevMonth}`,
            { signal },
          );
          if (prevRes.ok) {
            const prevData = (await prevRes.json()) as { captures: Capture[] };
            result.prev = prevData.captures[prevData.captures.length - 1];
          }
        }
        if (index >= 0 && index < data.captures.length - 1) {
          result.next = data.captures[index + 1];
        } else {
          const nextMonth = shiftMonth(month, 1);
          const nextRes = await fetch(
            `/api/wayback/captures?url=${encodeURIComponent(url)}&from=${nextMonth}&to=${nextMonth}`,
            { signal },
          );
          if (nextRes.ok) {
            const nextData = (await nextRes.json()) as { captures: Capture[] };
            result.next = nextData.captures[0];
          }
        }
        if (!signal?.aborted) {
          setNeighbors(result);
        }
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        if (!signal?.aborted) {
          setNeighborsError(true);
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [url, timestamp],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadNeighbors(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadNeighbors]);

  useEffect(() => {
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.key === "ArrowLeft" && neighbors.prev) {
        event.preventDefault();
        router.push(
          `/snapshot/${url}/${neighbors.prev.timestamp}?provider=${neighbors.prev.provider}`,
        );
      } else if (event.key === "ArrowRight" && neighbors.next) {
        event.preventDefault();
        router.push(
          `/snapshot/${url}/${neighbors.next.timestamp}?provider=${neighbors.next.provider}`,
        );
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [neighbors, router, url]);

  const currentProvider = getProvider(provider);
  const snapshotUrl = currentProvider.replayUrl(timestamp, url);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        {neighbors.prev ? (
          <Button
            variant="secondary"
            href={`/snapshot/${url}/${neighbors.prev.timestamp}?provider=${neighbors.prev.provider}`}
            ariaLabel="Previous snapshot"
          >
            ← Older
          </Button>
        ) : (
          <Button variant="secondary" disabled ariaLabel="Previous snapshot">
            ← Older
          </Button>
        )}
        {neighbors.next ? (
          <Button
            variant="secondary"
            href={`/snapshot/${url}/${neighbors.next.timestamp}?provider=${neighbors.next.provider}`}
            ariaLabel="Next snapshot"
          >
            Newer →
          </Button>
        ) : (
          <Button variant="secondary" disabled ariaLabel="Next snapshot">
            Newer →
          </Button>
        )}
        <Button
          variant="secondary"
          href={`/compare?url=${encodeURIComponent(url)}&a=${timestamp}&b=${neighbors.next?.timestamp ?? ""}&provider=${currentProvider.id}`}
          disabled={!neighbors.next}
        >
          Compare
        </Button>
        <a
          href={snapshotUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="u-link ml-auto text-sm text-sienna-deep"
        >
          Open archived page ↗
        </a>
      </div>

      {loading && (
        <div className="px-1 py-2">
          <LoadingIndicator label="Locating neighbouring captures…" />
        </div>
      )}

      {!loading && neighborsError && (
        <p className="text-xs text-ink-faint">
          Neighbouring captures couldn&apos;t be loaded right now.
        </p>
      )}

      <div className="snapshot-frame overflow-hidden rounded-xl border border-warmline/60">
        {currentProvider.supportsPreview ? (
          <iframe
            src={snapshotUrl}
            title={`Archived snapshot of ${url} from ${formatDate(timestamp)}`}
            className="h-[70vh] w-full border-0 bg-card"
            sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
          />
        ) : (
          <div className="flex flex-col items-center gap-4 px-6 py-20 text-center">
            <p className="font-serif text-xl text-ink">
              Embedded preview isn&apos;t available for {currentProvider.name}.
            </p>
            <p className="max-w-md text-sm text-ink-muted">
              This archive indexes capture timestamps without serving an
              embeddable snapshot page.
            </p>
            <a
              href={`https://web.archive.org/web/${timestamp}/${url}`}
              target="_blank"
              rel="noopener noreferrer"
              className="u-link text-sm text-sienna-deep"
            >
              Check Internet Archive for this timestamp ↗
            </a>
          </div>
        )}
      </div>

      {currentProvider.supportsPreview && (
        <p className="text-xs text-ink-faint">
          If the archived page appears blank or restricted inside the frame, use{" "}
          <a
            href={snapshotUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="u-link text-sienna-deep"
          >
            Open archived page ↗
          </a>{" "}
          to view it directly.
        </p>
      )}

      <dl className="grid gap-x-12 gap-y-4 sm:grid-cols-2">
        <div>
          <dt className="text-xs tracking-wide text-ink-faint uppercase">Original URL</dt>
          <dd className="mt-1 text-sm text-ink">{url}</dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-ink-faint uppercase">Captured</dt>
          <dd className="mt-1 text-sm text-ink">
            {formatDate(timestamp)} · {formatTime(timestamp).replace(" UTC", "")} UTC
          </dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-ink-faint uppercase">Archive timestamp</dt>
          <dd className="mt-1 text-sm text-ink tabular-nums">{timestamp}</dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-ink-faint uppercase">Source</dt>
          <dd className="mt-1 text-sm text-ink">{currentProvider.name}</dd>
        </div>
      </dl>
    </div>
  );
}
