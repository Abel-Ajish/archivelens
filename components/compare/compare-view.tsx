"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ArchiveSummary, Capture } from "@/lib/wayback/types";
import { Button } from "@/components/ui/button";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { getProvider } from "@/lib/wayback/providers";
import { formatDate, formatYearMonth } from "@/lib/wayback/utils";

interface CompareViewProps {
  url: string;
  initialYearA?: string;
  initialYearB?: string;
  initialProvider?: string;
}

function resolveParamYear(
  raw: string | undefined,
  years: number[],
  fallbackYear: number | undefined,
): string | undefined {
  if (!raw) {
    return fallbackYear !== undefined ? String(fallbackYear) : undefined;
  }
  const yearPart = raw.slice(0, 4);
  if (/^\d{4}$/.test(yearPart) && years.includes(Number(yearPart))) {
    return yearPart;
  }
  return fallbackYear !== undefined ? String(fallbackYear) : undefined;
}

function pickCapture(
  captures: Capture[],
  rawParam: string | undefined,
  preferLast: boolean,
): Capture | null {
  if (captures.length === 0) return null;
  if (rawParam && /^\d{14}$/.test(rawParam)) {
    const exact = captures.find((c) => c.timestamp === rawParam);
    if (exact) return exact;
    const sameMonth = captures.find(
      (c) => c.timestamp.slice(0, 6) === rawParam.slice(0, 6),
    );
    if (sameMonth) return sameMonth;
  }
  return preferLast ? captures[captures.length - 1] : captures[0];
}

export function CompareView({
  url,
  initialYearA,
  initialYearB,
  initialProvider,
}: CompareViewProps) {
  const [summary, setSummary] = useState<ArchiveSummary | null>(null);
  const [captureA, setCaptureA] = useState<Capture | null>(null);
  const [captureB, setCaptureB] = useState<Capture | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [capturesLoading, setCapturesLoading] = useState(false);
  const [error, setError] = useState<"invalid" | "empty" | "unreachable" | null>(
    null,
  );
  const [capturesError, setCapturesError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [dividerPos, setDividerPos] = useState(50);
  const containerRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const router = useRouter();

  const years = useMemo(() => summary?.years ?? [], [summary]);
  const yearA = resolveParamYear(initialYearA, years, years[0]);
  const yearB = resolveParamYear(
    initialYearB,
    years,
    years.length > 1 ? years[years.length - 1] : years[0],
  );

  // Step 1: Load archive summary for the URL
  useEffect(() => {
    const controller = new AbortController();
    setSummaryLoading(true);
    setError(null);
    setSummary(null);
    setCaptureA(null);
    setCaptureB(null);
    setCapturesError(null);

    async function loadSummary() {
      try {
        const res = await fetch(
          `/api/wayback/summary?url=${encodeURIComponent(url)}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        if (res.status === 400) {
          setError("invalid");
          setSummaryLoading(false);
          return;
        }
        if (res.status === 404) {
          setError("empty");
          setSummaryLoading(false);
          return;
        }
        if (!res.ok) {
          setError("unreachable");
          setSummaryLoading(false);
          return;
        }
        const data = (await res.json()) as ArchiveSummary;
        if (!controller.signal.aborted) {
          if (!data.years || data.years.length === 0) {
            setError("empty");
          } else {
            setSummary(data);
          }
          setSummaryLoading(false);
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setError("unreachable");
          setSummaryLoading(false);
        }
      }
    }

    loadSummary();
    return () => {
      controller.abort();
    };
  }, [url, reloadKey]);

  // Step 2: Load captures for resolved yearA and yearB
  useEffect(() => {
    if (!summary || !yearA || !yearB) return;

    const controller = new AbortController();
    setCapturesLoading(true);
    setCapturesError(null);

    async function loadPair() {
      try {
        const rangeA =
          initialYearA && /^\d{14}$/.test(initialYearA) && initialYearA.startsWith(yearA!)
            ? initialYearA.slice(0, 6)
            : yearA!;
        const rangeB =
          initialYearB && /^\d{14}$/.test(initialYearB) && initialYearB.startsWith(yearB!)
            ? initialYearB.slice(0, 6)
            : yearB!;

        const [resA, resB] = await Promise.all([
          fetch(
            `/api/wayback/captures?url=${encodeURIComponent(url)}&from=${rangeA}&to=${rangeA}`,
            { signal: controller.signal },
          ),
          rangeB === rangeA
            ? Promise.resolve(null)
            : fetch(
                `/api/wayback/captures?url=${encodeURIComponent(url)}&from=${rangeB}&to=${rangeB}`,
                { signal: controller.signal },
              ),
        ]);
        if (controller.signal.aborted) return;

        if (!resA.ok || (resB && !resB.ok)) {
          setCapturesError("Couldn't load one or both snapshots for comparison.");
          setCapturesLoading(false);
          return;
        }

        const dataA = (await resA.json()) as { captures: Capture[] };
        const dataB = resB
          ? ((await resB.json()) as { captures: Capture[] })
          : dataA;

        if (!controller.signal.aborted) {
          const sameRange = rangeA === rangeB;
          setCaptureA(pickCapture(dataA.captures, initialYearA, false));
          setCaptureB(
            pickCapture(dataB.captures, initialYearB, sameRange && !initialYearB),
          );
          setCapturesLoading(false);
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setCapturesError("Couldn't load one or both snapshots for comparison.");
          setCapturesLoading(false);
        }
      }
    }

    loadPair();
    return () => {
      controller.abort();
    };
  }, [url, summary, yearA, yearB, initialYearA, initialYearB, reloadKey]);

  const updateDivider = useCallback((clientX: number) => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pos = ((clientX - rect.left) / rect.width) * 100;
    setDividerPos(Math.max(15, Math.min(85, pos)));
  }, []);

  function handlePointerDown(event: React.PointerEvent) {
    draggingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateDivider(event.clientX);
  }

  function handlePointerMove(event: React.PointerEvent) {
    if (!draggingRef.current) return;
    updateDivider(event.clientX);
  }

  function handlePointerUp() {
    draggingRef.current = false;
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setDividerPos((p) => Math.max(15, p - 4));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setDividerPos((p) => Math.min(85, p + 4));
    }
  }

  function navigateCompare(nextA: string, nextB: string) {
    router.push(
      `/compare?url=${encodeURIComponent(url)}&a=${nextA}&b=${nextB}&provider=${initialProvider ?? "wayback"}`,
    );
  }

  function stepYearB(delta: number) {
    if (!yearA || !yearB) return;
    const index = years.indexOf(Number(yearB));
    const next = years[index + delta];
    if (next !== undefined) {
      navigateCompare(yearA, String(next));
    }
  }

  if (summaryLoading || capturesLoading) {
    return (
      <div className="flex flex-col items-center gap-4 py-20">
        <LoadingIndicator label="Preparing comparison…" />
        <p className="text-sm text-ink-faint">Loading both snapshots</p>
      </div>
    );
  }

  if (error === "invalid") {
    return (
      <div className="py-16 text-center">
        <h2 className="font-serif text-2xl text-ink">
          That doesn&apos;t look like a valid website address.
        </h2>
        <p className="mt-3 text-sm text-ink-muted">
          Check the address and try again.
        </p>
        <div className="mt-6">
          <Button variant="secondary" href="/">
            Search another website
          </Button>
        </div>
      </div>
    );
  }

  if (error === "empty") {
    return (
      <div className="py-16 text-center">
        <h2 className="font-serif text-2xl text-ink">
          No archived captures found.
        </h2>
        <p className="mt-3 text-sm text-ink-muted">
          The Internet Archive doesn&apos;t appear to have a snapshot for this
          address.
        </p>
        <div className="mt-6">
          <Button variant="secondary" href="/">
            Search another website
          </Button>
        </div>
      </div>
    );
  }

  if (error === "unreachable" || capturesError) {
    return (
      <div className="py-16 text-center" role="alert">
        <h2 className="font-serif text-2xl text-ink">
          {capturesError ?? "The archive couldn't be reached."}
        </h2>
        <p className="mt-3 text-sm text-ink-muted">
          Please try again in a moment.
        </p>
        <div className="mt-6">
          <Button
            variant="secondary"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const providerA = getProvider(captureA?.provider ?? initialProvider ?? "wayback");
  const providerB = getProvider(captureB?.provider ?? initialProvider ?? "wayback");
  const urlA = captureA ? providerA.replayUrl(captureA.timestamp, url) : "#";
  const urlB = captureB ? providerB.replayUrl(captureB.timestamp, url) : "#";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        {years.length > 1 && yearA && yearB && (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="compare-year-a" className="text-xs text-ink-faint uppercase">
              A
            </label>
            <select
              id="compare-year-a"
              value={yearA}
              onChange={(e) => navigateCompare(e.target.value, yearB)}
              className="rounded-lg border border-warmline bg-card px-2.5 py-1.5 text-sm text-ink shadow-whisper focus:border-sienna focus:outline-none"
            >
              {years.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
            <label htmlFor="compare-year-b" className="ml-1 text-xs text-ink-faint uppercase">
              B
            </label>
            <select
              id="compare-year-b"
              value={yearB}
              onChange={(e) => navigateCompare(yearA, e.target.value)}
              className="rounded-lg border border-warmline bg-card px-2.5 py-1.5 text-sm text-ink shadow-whisper focus:border-sienna focus:outline-none"
            >
              {years.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        )}

        <Button
          variant="secondary"
          onClick={() => stepYearB(-1)}
          disabled={!yearB || years.indexOf(Number(yearB)) <= 0}
        >
          ← Older
        </Button>
        <Button
          variant="secondary"
          onClick={() => stepYearB(1)}
          disabled={
            !yearB || years.indexOf(Number(yearB)) >= years.length - 1
          }
        >
          Newer →
        </Button>
        {captureA && (
          <Link
            href={`/snapshot/${url}/${captureA.timestamp}?provider=${captureA.provider}`}
            className="u-link ml-auto text-sm text-sienna-deep"
          >
            Open snapshot A ↗
          </Link>
        )}
        {captureB && (
          <Link
            href={`/snapshot/${url}/${captureB.timestamp}?provider=${captureB.provider}`}
            className="u-link text-sm text-sienna-deep"
          >
            Open snapshot B ↗
          </Link>
        )}
      </div>

      <div
        ref={containerRef}
        className="relative overflow-hidden rounded-xl border border-warmline/60 shadow-whisper"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div
          className="grid gap-0 sm:[grid-template-columns:var(--compare-split)_1fr]"
          style={
            {
              "--compare-split": `${dividerPos}%`,
            } as React.CSSProperties
          }
        >
          <div className="flex min-w-0 flex-col border-b border-warmline/60 sm:border-r sm:border-b-0">
            <div className="flex items-center justify-between px-5 py-3">
              <span className="text-xs font-medium tracking-[0.15em] text-ink-faint uppercase">
                Snapshot A
              </span>
              <span className="text-sm text-ink tabular-nums">
                {captureA ? formatDate(captureA.timestamp) : yearA}
              </span>
            </div>
            {captureA ? (
              providerA.supportsPreview ? (
                <iframe
                  src={urlA}
                  title={`Snapshot A — ${url} ${formatDate(captureA.timestamp)}`}
                  className="h-[50vh] w-full border-0 bg-card sm:h-[60vh]"
                  style={{ pointerEvents: "none" }}
                  tabIndex={-1}
                  aria-hidden="true"
                />
              ) : (
                <div className="flex h-[50vh] items-center justify-center bg-card px-4 text-center text-sm text-ink-muted sm:h-[60vh]">
                  Preview unavailable for {providerA.name}.
                </div>
              )
            ) : (
              <div className="flex h-[50vh] items-center justify-center bg-card px-4 text-center text-sm text-ink-muted sm:h-[60vh]">
                No capture found for {yearA}.
              </div>
            )}
          </div>
          <div className="flex min-w-0 flex-col">
            <div className="flex items-center justify-between px-5 py-3">
              <span className="text-xs font-medium tracking-[0.15em] text-ink-faint uppercase">
                Snapshot B
              </span>
              <span className="text-sm text-ink tabular-nums">
                {captureB ? formatDate(captureB.timestamp) : yearB}
              </span>
            </div>
            {captureB ? (
              providerB.supportsPreview ? (
                <iframe
                  src={urlB}
                  title={`Snapshot B — ${url} ${formatDate(captureB.timestamp)}`}
                  className="h-[50vh] w-full border-0 bg-card sm:h-[60vh]"
                  style={{ pointerEvents: "none" }}
                  tabIndex={-1}
                  aria-hidden="true"
                />
              ) : (
                <div className="flex h-[50vh] items-center justify-center bg-card px-4 text-center text-sm text-ink-muted sm:h-[60vh]">
                  Preview unavailable for {providerB.name}.
                </div>
              )
            ) : (
              <div className="flex h-[50vh] items-center justify-center bg-card px-4 text-center text-sm text-ink-muted sm:h-[60vh]">
                No capture found for {yearB}.
              </div>
            )}
          </div>
        </div>

        <div
          className="compare-divider absolute inset-y-0 z-10 hidden w-0.5 bg-sienna sm:block"
          style={{ left: `${dividerPos}%` }}
          role="separator"
          aria-orientation="vertical"
          aria-label="Comparison divider"
          aria-valuenow={Math.round(dividerPos)}
          aria-valuemin={15}
          aria-valuemax={85}
          tabIndex={0}
          onKeyDown={handleKeyDown}
        >
          <span
            aria-hidden="true"
            className="absolute top-1/2 left-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-sienna text-card shadow-lift"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path
                d="M4.5 2L1.5 7l3 5M9.5 2l3 5-3 5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        </div>
      </div>

      <div className="flex flex-wrap gap-x-10 gap-y-2 text-sm text-ink-muted">
        {captureA && (
          <span>
            A — {formatDate(captureA.timestamp)} ·{" "}
            {formatYearMonth(captureA.timestamp.slice(0, 6))} · {providerA.name}
          </span>
        )}
        {captureB && (
          <span>
            B — {formatDate(captureB.timestamp)} ·{" "}
            {formatYearMonth(captureB.timestamp.slice(0, 6))} · {providerB.name}
          </span>
        )}
      </div>
    </div>
  );
}
