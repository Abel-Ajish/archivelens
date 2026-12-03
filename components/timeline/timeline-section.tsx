"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ArchiveSummary, Capture } from "@/lib/wayback/types";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { StateBlock } from "@/components/ui/state-block";
import { Button } from "@/components/ui/button";
import { YearStrip, type YearDensity } from "./year-strip";
import { CaptureList } from "./capture-list";
import { providers } from "@/lib/wayback/providers";
import { exportCaptures, formatDate, formatYearMonth } from "@/lib/wayback/utils";

interface TimelineSectionProps {
  url: string;
  showMetadata?: boolean;
  yearFilter?: boolean;
  preview?: boolean;
  onCaptureSelect?: (capture: Capture) => void;
}

type Status =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "empty" }
  | { kind: "ready"; summary: ArchiveSummary; years: YearDensity[] };

const SKELETON_BAR_HEIGHTS = [34, 52, 40, 68, 46, 74, 58, 38, 64, 48, 76, 42];

export function TimelineSection({
  url,
  showMetadata = true,
  yearFilter = false,
  preview = false,
  onCaptureSelect,
}: TimelineSectionProps) {
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [selectedMonth, setSelectedMonth] = useState<string | undefined>();
  const [captures, setCaptures] = useState<Capture[]>([]);
  const [selectedCapture, setSelectedCapture] = useState<Capture | null>(null);
  const [capturesLoading, setCapturesLoading] = useState(false);
  const [capturesError, setCapturesError] = useState<string | null>(null);
  const [filterYear, setFilterYear] = useState<string>("all");
  const [reloadKey, setReloadKey] = useState(0);

  const capturesAbortRef = useRef<AbortController | null>(null);
  const captureSectionRef = useRef<HTMLElement>(null);
  const shouldScrollToCapturesRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    setStatus({ kind: "loading" });
    setSelectedMonth(undefined);
    setCaptures([]);
    setSelectedCapture(null);
    setCapturesError(null);
    setFilterYear("all");

    async function load() {
      try {
        const [summaryRes, timelineRes] = await Promise.all([
          fetch(`/api/wayback/summary?url=${encodeURIComponent(url)}`, {
            signal: controller.signal,
          }),
          fetch(`/api/wayback/timeline?url=${encodeURIComponent(url)}`, {
            signal: controller.signal,
          }),
        ]);
        if (controller.signal.aborted) return;

        if (summaryRes.status === 400 || timelineRes.status === 400) {
          setStatus({
            kind: "error",
            message: "That doesn't look like a valid website address.",
          });
          return;
        }
        if (summaryRes.status === 404 || timelineRes.status === 404) {
          setStatus({ kind: "empty" });
          return;
        }
        if (!summaryRes.ok || !timelineRes.ok) {
          setStatus({ kind: "error", message: "unreachable" });
          return;
        }

        const summary = (await summaryRes.json()) as ArchiveSummary;
        const timeline = (await timelineRes.json()) as { months: string[] };

        const byYear = new Map<number, string[]>();
        for (const month of timeline.months) {
          const year = Number(month.slice(0, 4));
          const list = byYear.get(year) ?? [];
          list.push(month);
          byYear.set(year, list);
        }
        const years: YearDensity[] = [...byYear.entries()]
          .map(([year, months]) => ({ year, months }))
          .sort((a, b) => a.year - b.year);

        setStatus({ kind: "ready", summary, years });
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setStatus({ kind: "error", message: "unreachable" });
        }
      }
    }

    load();
    return () => {
      controller.abort();
      capturesAbortRef.current?.abort();
    };
  }, [url, reloadKey]);

  const loadCaptures = useCallback(
    async (month: string, targetSelection?: "first" | "last" | string) => {
      capturesAbortRef.current?.abort();
      const controller = new AbortController();
      capturesAbortRef.current = controller;

      setCapturesLoading(true);
      setCapturesError(null);
      setSelectedMonth(month);
      try {
        const res = await fetch(
          `/api/wayback/captures?url=${encodeURIComponent(url)}&from=${month}&to=${month}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;

        if (res.ok) {
          const data = (await res.json()) as { captures: Capture[] };
          setCaptures(data.captures);
          if (data.captures.length > 0) {
            let chosen: Capture;
            if (targetSelection === "last") {
              chosen = data.captures[data.captures.length - 1];
            } else if (
              typeof targetSelection === "string" &&
              targetSelection !== "first"
            ) {
              chosen =
                data.captures.find((c) => c.timestamp === targetSelection) ??
                data.captures[0];
            } else {
              chosen = data.captures[0];
            }
            setSelectedCapture(chosen);
            onCaptureSelect?.(chosen);
          } else {
            setSelectedCapture(null);
          }
        } else {
          setCaptures([]);
          setSelectedCapture(null);
          setCapturesError("Couldn't load captures for this period.");
        }
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        setCaptures([]);
        setSelectedCapture(null);
        setCapturesError("Couldn't load captures for this period.");
      } finally {
        if (!controller.signal.aborted) {
          setCapturesLoading(false);
        }
      }
    },
    [url, onCaptureSelect],
  );

  const visibleYears = useMemo(() => {
    if (status.kind !== "ready" || filterYear === "all") {
      return status.kind === "ready" ? status.years : [];
    }
    return status.years.filter((y) => String(y.year) === filterYear);
  }, [status, filterYear]);

  const allVisibleMonths = useMemo(
    () => visibleYears.flatMap((y) => y.months),
    [visibleYears],
  );

  const navigateSnapshot = useCallback(
    (direction: "prev" | "next") => {
      if (status.kind !== "ready" || allVisibleMonths.length === 0) return;

      if (!selectedMonth || !allVisibleMonths.includes(selectedMonth)) {
        const targetMonth =
          direction === "next"
            ? allVisibleMonths[0]
            : allVisibleMonths[allVisibleMonths.length - 1];
        loadCaptures(targetMonth, direction === "next" ? "first" : "last");
        return;
      }

      if (captures.length > 0 && selectedCapture) {
        const currentIndex = captures.findIndex(
          (c) => c.timestamp === selectedCapture.timestamp,
        );

        if (direction === "next") {
          if (currentIndex !== -1 && currentIndex < captures.length - 1) {
            const next = captures[currentIndex + 1];
            setSelectedCapture(next);
            onCaptureSelect?.(next);
            return;
          }
          const monthIndex = allVisibleMonths.indexOf(selectedMonth);
          if (monthIndex !== -1 && monthIndex < allVisibleMonths.length - 1) {
            loadCaptures(allVisibleMonths[monthIndex + 1], "first");
          }
        } else {
          if (currentIndex > 0) {
            const prev = captures[currentIndex - 1];
            setSelectedCapture(prev);
            onCaptureSelect?.(prev);
            return;
          }
          const monthIndex = allVisibleMonths.indexOf(selectedMonth);
          if (monthIndex > 0) {
            loadCaptures(allVisibleMonths[monthIndex - 1], "last");
          }
        }
      } else if (!capturesLoading) {
        const monthIndex = allVisibleMonths.indexOf(selectedMonth);
        if (direction === "next" && monthIndex !== -1 && monthIndex < allVisibleMonths.length - 1) {
          loadCaptures(allVisibleMonths[monthIndex + 1], "first");
        } else if (direction === "prev" && monthIndex > 0) {
          loadCaptures(allVisibleMonths[monthIndex - 1], "last");
        }
      }
    },
    [
      status,
      allVisibleMonths,
      selectedMonth,
      captures,
      selectedCapture,
      capturesLoading,
      loadCaptures,
      onCaptureSelect,
    ],
  );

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

      if (event.key === "ArrowRight") {
        event.preventDefault();
        navigateSnapshot("next");
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        navigateSnapshot("prev");
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [navigateSnapshot]);

  const canGoPrev = useMemo(() => {
    if (status.kind !== "ready" || allVisibleMonths.length === 0 || capturesLoading) {
      return false;
    }
    if (!selectedMonth || !allVisibleMonths.includes(selectedMonth)) return true;
    const monthIndex = allVisibleMonths.indexOf(selectedMonth);
    if (monthIndex > 0) return true;
    if (captures.length > 0 && selectedCapture) {
      const idx = captures.findIndex((c) => c.timestamp === selectedCapture.timestamp);
      return idx > 0;
    }
    return false;
  }, [status, allVisibleMonths, capturesLoading, selectedMonth, captures, selectedCapture]);

  const canGoNext = useMemo(() => {
    if (status.kind !== "ready" || allVisibleMonths.length === 0 || capturesLoading) {
      return false;
    }
    if (!selectedMonth || !allVisibleMonths.includes(selectedMonth)) return true;
    const monthIndex = allVisibleMonths.indexOf(selectedMonth);
    if (monthIndex !== -1 && monthIndex < allVisibleMonths.length - 1) return true;
    if (captures.length > 0 && selectedCapture) {
      const idx = captures.findIndex((c) => c.timestamp === selectedCapture.timestamp);
      return idx !== -1 && idx < captures.length - 1;
    }
    return false;
  }, [status, allVisibleMonths, capturesLoading, selectedMonth, captures, selectedCapture]);

  const jumpToToday = useCallback(() => {
    if (status.kind !== "ready") return;
    const { summary, years } = status;
    const latestTimestamp = summary.lastCapture;
    if (!latestTimestamp && years.length === 0) return;

    const latestMonth = latestTimestamp
      ? latestTimestamp.slice(0, 6)
      : years[years.length - 1].months[years[years.length - 1].months.length - 1];

    const latestYear = latestMonth.slice(0, 4);

    if (filterYear !== "all" && filterYear !== latestYear) {
      setFilterYear("all");
    }

    shouldScrollToCapturesRef.current = true;
    loadCaptures(latestMonth, latestTimestamp || "last");

    setTimeout(() => {
      captureSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 100);
  }, [status, filterYear, loadCaptures]);

  useEffect(() => {
    if (shouldScrollToCapturesRef.current && !capturesLoading && selectedCapture) {
      shouldScrollToCapturesRef.current = false;
      captureSectionRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }, [capturesLoading, selectedCapture]);

  const handleFilterYearChange = (nextYear: string) => {
    setFilterYear(nextYear);
    if (
      nextYear !== "all" &&
      selectedMonth &&
      !selectedMonth.startsWith(nextYear)
    ) {
      capturesAbortRef.current?.abort();
      setSelectedMonth(undefined);
      setCaptures([]);
      setSelectedCapture(null);
      setCapturesError(null);
      setCapturesLoading(false);
    }
  };

  if (status.kind === "loading") {
    return (
      <div className="flex flex-col gap-10" aria-busy="true" aria-label="Loading archive data">
        <div className="flex flex-wrap gap-x-12 gap-y-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col gap-2">
              <div className="h-3 w-16 animate-pulse rounded bg-sand" />
              <div className="h-4 w-20 animate-pulse rounded bg-sand" />
            </div>
          ))}
        </div>
        <div className="flex h-24 items-end gap-1">
          {SKELETON_BAR_HEIGHTS.map((barHeight, i) => (
            <div
              key={i}
              className="flex h-full flex-1 flex-col items-center justify-end gap-1"
            >
              <div
                className="w-full animate-pulse rounded-t bg-sand"
                style={{ height: `${barHeight}px` }}
              />
              <div className="h-2 w-6 animate-pulse rounded bg-sand" />
            </div>
          ))}
        </div>
        <div className="flex flex-col items-center gap-4 py-8">
          <LoadingIndicator label="Searching the archive…" />
          <p className="text-sm text-ink-faint">Looking through historical captures</p>
        </div>
      </div>
    );
  }

  if (status.kind === "error") {
    const invalid = status.message !== "unreachable";
    return (
      <StateBlock
        title={
          invalid
            ? "That doesn't look like a valid website address."
            : "The archive couldn't be reached."
        }
        actionLabel={invalid ? "Try again" : "Retry"}
        actionHref={invalid ? "/" : undefined}
        onAction={invalid ? undefined : () => setReloadKey((k) => k + 1)}
      >
        {invalid
          ? "Check the address and try again."
          : "Please try again in a moment."}
      </StateBlock>
    );
  }

  if (status.kind === "empty") {
    return (
      <StateBlock
        title="No archived captures found."
        actionLabel="Search another website"
        actionHref="/"
      >
        The Internet Archive doesn&apos;t appear to have a snapshot for this
        address.
      </StateBlock>
    );
  }

  const { summary, years } = status;
  const maxYearCount = Math.max(
    1,
    ...years.map((yy) => summary.yearCounts[String(yy.year)] ?? 0),
  );

  return (
    <div className="flex flex-col gap-10">
      {showMetadata && (
        <dl className="flex flex-wrap gap-x-12 gap-y-4">
          <div>
            <dt className="text-xs tracking-wide text-ink-faint uppercase">First captured</dt>
            <dd className="mt-1 text-sm text-ink">
              {summary.firstCapture ? formatDate(summary.firstCapture) : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs tracking-wide text-ink-faint uppercase">Last captured</dt>
            <dd className="mt-1 text-sm text-ink">
              {summary.lastCapture ? formatDate(summary.lastCapture) : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs tracking-wide text-ink-faint uppercase">Total captures</dt>
            <dd className="mt-1 text-sm text-ink tabular-nums">
              {summary.totalCaptures !== null
                ? `~${summary.totalCaptures.toLocaleString()}`
                : "—"}
            </dd>
          </div>
          {summary.providers.length > 0 && (
            <div>
              <dt className="text-xs tracking-wide text-ink-faint uppercase">Sources</dt>
              <dd className="mt-1 text-sm text-ink">
                {summary.providers
                  .map((id) => providers.find((p) => p.id === id)?.name ?? id)
                  .join(", ")}
              </dd>
            </div>
          )}
        </dl>
      )}

      {showMetadata && summary.yearCounts && years.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="text-xs tracking-wide text-ink-faint uppercase">
            Captures per year
          </h3>
          <div className="warm-scroll overflow-x-auto pb-1">
            <div
              className="flex min-w-full items-end gap-1"
              aria-label="Captures per year"
            >
              {years.map((y) => {
                const count = summary.yearCounts[String(y.year)] ?? 0;
                const heightPct = (count / maxYearCount) * 100;
                return (
                  <div
                    key={y.year}
                    className="flex min-w-[14px] flex-1 flex-col items-center gap-1"
                    title={`${y.year}: ${count} captures`}
                  >
                    <div className="flex h-20 w-full items-end">
                      <div
                        className="w-full rounded-t bg-sienna/60 transition-all hover:bg-sienna"
                        style={{
                          height: `${Math.max(heightPct, 5)}%`,
                          minHeight: 4,
                        }}
                      />
                    </div>
                    <span className="text-[10px] text-ink-faint tabular-nums">
                      {String(y.year).slice(2)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        {yearFilter && years.length > 0 ? (
          <div className="flex items-center gap-3">
            <label htmlFor="year-filter" className="text-sm text-ink-muted">
              Filter by year
            </label>
            <select
              id="year-filter"
              value={filterYear}
              onChange={(e) => handleFilterYearChange(e.target.value)}
              className="rounded-lg border border-warmline bg-card px-3 py-2 text-sm text-ink shadow-whisper focus:border-sienna focus:outline-none"
            >
              <option value="all">All years</option>
              {years.map((y) => (
                <option key={y.year} value={String(y.year)}>
                  {y.year}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div />
        )}

        {summary.lastCapture && (
          <button
            type="button"
            onClick={jumpToToday}
            className="flex items-center gap-2 rounded-lg border border-sienna/50 bg-card px-3.5 py-1.5 text-xs font-semibold text-sienna-deep shadow-whisper transition hover:border-sienna hover:bg-sienna-soft/50 focus:outline-none"
            aria-label={`Jump to most recent capture from ${formatDate(summary.lastCapture)}`}
          >
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sienna opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-sienna" />
            </span>
            <span>Jump to Today</span>
            <span className="text-[11px] font-normal text-ink-faint tabular-nums">
              · {formatDate(summary.lastCapture)}
            </span>
          </button>
        )}
      </div>

      {years.length > 0 ? (
        <YearStrip
          years={visibleYears}
          selectedMonth={selectedMonth}
          onSelect={(month) => loadCaptures(month, "first")}
        />
      ) : (
        <p className="py-8 text-center text-sm text-ink-muted">
          No capture data available.
        </p>
      )}

      {selectedMonth && (
        <section
          ref={captureSectionRef}
          aria-label={`Captures for ${formatYearMonth(selectedMonth)}`}
          className="scroll-mt-6 rounded-xl border border-warmline/60 bg-card p-2 shadow-whisper"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-warmline/40 px-4 pt-3 pb-2.5">
            <div className="flex flex-wrap items-baseline gap-3">
              <h3 className="font-serif text-lg text-ink">
                {formatYearMonth(selectedMonth)}
              </h3>
              {captures.length > 0 && selectedCapture && (
                <span className="text-xs text-ink-muted">
                  Snapshot{" "}
                  <span className="font-semibold text-ink tabular-nums">
                    {captures.findIndex((c) => c.timestamp === selectedCapture.timestamp) + 1}
                  </span>{" "}
                  of{" "}
                  <span className="font-semibold text-ink tabular-nums">
                    {captures.length}
                  </span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div
                className="flex items-center gap-1 rounded-lg border border-warmline/70 bg-linen/60 p-1 shadow-whisper"
                role="toolbar"
                aria-label="Snapshot arrow navigation"
              >
                <button
                  type="button"
                  onClick={() => navigateSnapshot("prev")}
                  disabled={!canGoPrev}
                  aria-label="Previous snapshot (Left Arrow)"
                  title="Previous snapshot (← Left Arrow)"
                  className="flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium text-ink transition hover:bg-card disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <kbd className="rounded border border-warmline/70 bg-card px-1 py-0.2 text-[10px] font-mono text-ink-muted shadow-xs">
                    ←
                  </kbd>
                  <span>Older</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigateSnapshot("next")}
                  disabled={!canGoNext}
                  aria-label="Next snapshot (Right Arrow)"
                  title="Next snapshot (→ Right Arrow)"
                  className="flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium text-ink transition hover:bg-card disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <span>Newer</span>
                  <kbd className="rounded border border-warmline/70 bg-card px-1 py-0.2 text-[10px] font-mono text-ink-muted shadow-xs">
                    →
                  </kbd>
                </button>
              </div>

              {summary.lastCapture &&
                selectedCapture?.timestamp !== summary.lastCapture && (
                  <button
                    type="button"
                    onClick={jumpToToday}
                    className="u-link text-xs text-sienna-deep"
                    title="Jump to the most recent capture in history"
                  >
                    Jump to Today →
                  </button>
                )}

              {captures.length > 0 && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => exportCaptures(captures, "json")}
                    className="u-link text-xs text-sienna-deep"
                  >
                    Export JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => exportCaptures(captures, "csv")}
                    className="u-link text-xs text-sienna-deep"
                  >
                    Export CSV
                  </button>
                </div>
              )}
            </div>
          </div>
          {capturesLoading ? (
            <div className="px-4 py-6">
              <LoadingIndicator label="Loading captures…" />
            </div>
          ) : capturesError ? (
            <div className="flex flex-col items-center gap-3 px-4 py-8 text-center" role="alert">
              <p className="text-sm text-ink-muted">{capturesError}</p>
              <Button
                variant="secondary"
                onClick={() => loadCaptures(selectedMonth, "first")}
              >
                Retry
              </Button>
            </div>
          ) : (
            <CaptureList
              url={url}
              captures={captures}
              selectedTimestamp={selectedCapture?.timestamp}
              onSelect={(c) => {
                setSelectedCapture(c);
                onCaptureSelect?.(c);
              }}
              preview={preview}
            />
          )}
        </section>
      )}

      {years.length > 0 && !selectedMonth && (
        <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
          <p className="text-sm text-ink-muted">
            Select a point on the timeline to view its captures.
          </p>
          <div className="flex items-center gap-2 text-xs text-ink-faint">
            <span>Use</span>
            <kbd className="rounded border border-warmline bg-card px-1.5 py-0.5 font-mono text-[11px] text-ink shadow-xs">
              ←
            </kbd>
            <kbd className="rounded border border-warmline bg-card px-1.5 py-0.5 font-mono text-[11px] text-ink shadow-xs">
              →
            </kbd>
            <span>arrow keys to navigate between snapshots</span>
          </div>
        </div>
      )}
    </div>
  );
}
