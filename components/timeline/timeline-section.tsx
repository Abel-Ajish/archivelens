"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ArchiveSummary, Capture } from "@/lib/wayback/types";
import { describeClientError, fetchApiJson } from "@/lib/wayback/client-fetch";
import { BookmarkButton } from "@/components/ui/bookmark-button";
import { Button } from "@/components/ui/button";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { ShareButton } from "@/components/ui/share-button";
import { StateBlock } from "@/components/ui/state-block";
import { YearStrip, type YearDensity } from "./year-strip";
import { YearGrid } from "./year-grid";
import { ArchivedPathsPanel } from "./archived-paths-panel";
import { CaptureList } from "./capture-list";
import { providers } from "@/lib/wayback/providers";
import {
  exportCaptures,
  formatDate,
  formatYearMonth,
  triggerFileDownload,
} from "@/lib/wayback/utils";

interface TimelineSectionProps {
  url: string;
  showMetadata?: boolean;
  yearFilter?: boolean;
  preview?: boolean;
  onCaptureSelect?: (capture: Capture) => void;
}

type Status =
  | { kind: "loading" }
  | { kind: "error"; errorKind: "invalid" | "unreachable"; message: string }
  | { kind: "empty" }
  | { kind: "ready"; summary: ArchiveSummary; years: YearDensity[] };

type SortOrder = "asc" | "desc";
type MimeFilter = "all" | "html" | "other";
type StatusFilter = "all" | "200" | "3xx" | "4xx5xx";
type TimelineViewMode = "rail" | "grid" | "paths";

const SKELETON_BAR_HEIGHTS = [34, 52, 40, 68, 46, 74, 58, 38, 64, 48, 76, 42];

function exportYearSummaryCsv(
  url: string,
  years: YearDensity[],
  yearCounts: Record<string, number>,
) {
  if (years.length === 0) return;
  const header = "year,months_archived,captures_count";
  const rows = years.map(
    (y) => `${y.year},${y.months.length},${yearCounts[String(y.year)] ?? 0}`,
  );
  triggerFileDownload(
    [header, ...rows].join("\n"),
    "text/csv;charset=utf-8",
    `${url.replace(/[^a-z0-9.-]/gi, "_")}-yearly-summary.csv`,
  );
}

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
  const [filterDecade, setFilterDecade] = useState<string>("all");
  const [sortOrder, setSortOrder] = useState<SortOrder>("asc");
  const [providerFilter, setProviderFilter] = useState<string>("all");
  const [mimeFilter, setMimeFilter] = useState<MimeFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [captureSearch, setCaptureSearch] = useState("");
  const [timelineView, setTimelineView] = useState<TimelineViewMode>("rail");
  const [compareQueue, setCompareQueue] = useState<Capture[]>([]);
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
    setFilterDecade("all");
    setProviderFilter("all");
    setMimeFilter("all");
    setStatusFilter("all");
    setCaptureSearch("");
    setCompareQueue([]);

    async function load() {
      try {
        const [summary, timeline] = await Promise.all([
          fetchApiJson<ArchiveSummary>(
            `/api/wayback/summary?url=${encodeURIComponent(url)}`,
            { signal: controller.signal },
          ),
          fetchApiJson<{ months: string[] }>(
            `/api/wayback/timeline?url=${encodeURIComponent(url)}`,
            { signal: controller.signal },
          ),
        ]);
        if (controller.signal.aborted) return;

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
          const info = describeClientError(
            error,
            "The archive couldn't be reached.",
          );
          if (info.kind === "empty") {
            setStatus({ kind: "empty" });
          } else if (info.kind === "invalid") {
            setStatus({
              kind: "error",
              errorKind: "invalid",
              message: info.message,
            });
          } else {
            setStatus({
              kind: "error",
              errorKind: "unreachable",
              message: info.message,
            });
          }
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
      setProviderFilter("all");
      setCaptureSearch("");
      try {
        const data = await fetchApiJson<{ captures: Capture[] }>(
          `/api/wayback/captures?url=${encodeURIComponent(url)}&from=${month}&to=${month}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;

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
          shouldScrollToCapturesRef.current = false;
          setSelectedCapture(null);
        }
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        shouldScrollToCapturesRef.current = false;
        setCaptures([]);
        setSelectedCapture(null);
        setCapturesError(
          describeClientError(error, "Couldn't load captures for this period.")
            .message,
        );
      } finally {
        if (!controller.signal.aborted) {
          setCapturesLoading(false);
        }
      }
    },
    [url, onCaptureSelect],
  );

  const availableCaptureProviders = useMemo(() => {
    return [...new Set(captures.map((c) => c.provider))];
  }, [captures]);

  const filteredCaptures = useMemo(() => {
    const q = captureSearch.trim().toLowerCase();
    const list = captures.filter((c) => {
      if (providerFilter !== "all" && c.provider !== providerFilter) {
        return false;
      }
      if (mimeFilter === "html" && !c.mimetype.toLowerCase().includes("html")) {
        return false;
      }
      if (mimeFilter === "other" && c.mimetype.toLowerCase().includes("html")) {
        return false;
      }
      if (statusFilter === "200" && c.statuscode !== "200") {
        return false;
      }
      if (statusFilter === "3xx" && !c.statuscode.startsWith("3")) {
        return false;
      }
      if (
        statusFilter === "4xx5xx" &&
        !c.statuscode.startsWith("4") &&
        !c.statuscode.startsWith("5")
      ) {
        return false;
      }
      if (q) {
        const providerName =
          providers.find((p) => p.id === c.provider)?.name.toLowerCase() ??
          c.provider.toLowerCase();
        const dayStr = formatDate(c.timestamp).toLowerCase();
        if (
          !c.timestamp.includes(q) &&
          !dayStr.includes(q) &&
          !c.mimetype.toLowerCase().includes(q) &&
          !c.statuscode.includes(q) &&
          !providerName.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
    return sortOrder === "desc" ? [...list].reverse() : list;
  }, [
    captures,
    providerFilter,
    mimeFilter,
    statusFilter,
    captureSearch,
    sortOrder,
  ]);

  const decades = useMemo(() => {
    if (status.kind !== "ready") return [];
    const set = new Set(status.years.map((y) => `${Math.floor(y.year / 10) * 10}s`));
    return [...set];
  }, [status]);

  const visibleYears = useMemo(() => {
    if (status.kind !== "ready") return [];
    let list = status.years;
    if (filterDecade !== "all") {
      const decadeBase = Number(filterDecade.slice(0, 4));
      list = list.filter((y) => y.year >= decadeBase && y.year < decadeBase + 10);
    }
    if (filterYear !== "all") {
      list = list.filter((y) => String(y.year) === filterYear);
    }
    return list;
  }, [status, filterDecade, filterYear]);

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

      if (filteredCaptures.length > 0 && selectedCapture) {
        const currentIndex = filteredCaptures.findIndex(
          (c) => c.timestamp === selectedCapture.timestamp,
        );

        if (direction === "next") {
          if (currentIndex !== -1 && currentIndex < filteredCaptures.length - 1) {
            const next = filteredCaptures[currentIndex + 1];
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
            const prev = filteredCaptures[currentIndex - 1];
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
      filteredCaptures,
      selectedCapture,
      capturesLoading,
      loadCaptures,
      onCaptureSelect,
    ],
  );

  useEffect(() => {
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (document.body.dataset.modalOpen === "true") return;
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
      } else if (
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        event.key.toLowerCase() === "g"
      ) {
        event.preventDefault();
        setTimelineView((prev) => (prev === "grid" ? "rail" : "grid"));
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
    if (filteredCaptures.length > 0 && selectedCapture) {
      const idx = filteredCaptures.findIndex((c) => c.timestamp === selectedCapture.timestamp);
      return idx > 0;
    }
    return false;
  }, [status, allVisibleMonths, capturesLoading, selectedMonth, filteredCaptures, selectedCapture]);

  const canGoNext = useMemo(() => {
    if (status.kind !== "ready" || allVisibleMonths.length === 0 || capturesLoading) {
      return false;
    }
    if (!selectedMonth || !allVisibleMonths.includes(selectedMonth)) return true;
    const monthIndex = allVisibleMonths.indexOf(selectedMonth);
    if (monthIndex !== -1 && monthIndex < allVisibleMonths.length - 1) return true;
    if (filteredCaptures.length > 0 && selectedCapture) {
      const idx = filteredCaptures.findIndex((c) => c.timestamp === selectedCapture.timestamp);
      return idx !== -1 && idx < filteredCaptures.length - 1;
    }
    return false;
  }, [status, allVisibleMonths, capturesLoading, selectedMonth, filteredCaptures, selectedCapture]);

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

  const jumpToFirst = useCallback(() => {
    if (status.kind !== "ready") return;
    const { summary, years } = status;
    const firstTimestamp = summary.firstCapture;
    if (!firstTimestamp && years.length === 0) return;

    const firstMonth = firstTimestamp
      ? firstTimestamp.slice(0, 6)
      : years[0].months[0];
    if (!firstMonth) return;

    if (filterDecade !== "all") setFilterDecade("all");
    if (filterYear !== "all" && filterYear !== firstMonth.slice(0, 4)) {
      setFilterYear("all");
    }

    shouldScrollToCapturesRef.current = true;
    loadCaptures(firstMonth, firstTimestamp || "first");
  }, [status, filterDecade, filterYear, loadCaptures]);

  const jumpToThisMonthInHistory = useCallback(() => {
    if (status.kind !== "ready") return;
    const nowMonth = String(new Date().getMonth() + 1).padStart(2, "0");
    const matchingMonths = status.years
      .flatMap((y) => y.months)
      .filter((m) => m.slice(4, 6) === nowMonth);
    if (matchingMonths.length === 0) return;

    const currentIdx = selectedMonth ? matchingMonths.indexOf(selectedMonth) : -1;
    const targetMonth =
      currentIdx !== -1 && currentIdx < matchingMonths.length - 1
        ? matchingMonths[currentIdx + 1]
        : matchingMonths[0];

    if (filterDecade !== "all") setFilterDecade("all");
    if (filterYear !== "all" && filterYear !== targetMonth.slice(0, 4)) {
      setFilterYear("all");
    }

    shouldScrollToCapturesRef.current = true;
    loadCaptures(targetMonth, "first");
  }, [status, selectedMonth, filterDecade, filterYear, loadCaptures]);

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

  const handleFilterDecadeChange = (nextDecade: string) => {
    setFilterDecade(nextDecade);
    setFilterYear("all");
    if (nextDecade !== "all" && selectedMonth) {
      const base = Number(nextDecade.slice(0, 4));
      const selectedYearNum = Number(selectedMonth.slice(0, 4));
      if (selectedYearNum < base || selectedYearNum >= base + 10) {
        capturesAbortRef.current?.abort();
        setSelectedMonth(undefined);
        setCaptures([]);
        setSelectedCapture(null);
        setCapturesError(null);
        setCapturesLoading(false);
      }
    }
  };

  const handlePickForCompare = useCallback((capture: Capture) => {
    setCompareQueue((prev) => {
      if (prev.some((c) => c.timestamp === capture.timestamp)) {
        return prev.filter((c) => c.timestamp !== capture.timestamp);
      }
      if (prev.length >= 2) {
        return [prev[1], capture];
      }
      return [...prev, capture].sort((a, b) =>
        a.timestamp.localeCompare(b.timestamp),
      );
    });
  }, []);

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
    const invalid = status.errorKind === "invalid";
    return (
      <StateBlock
        title={
          invalid
            ? "That doesn't look like a valid website address."
            : status.message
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
        No connected web archive appears to have a snapshot for this
        address.
      </StateBlock>
    );
  }

  const { summary, years } = status;
  const maxYearCount = Math.max(
    1,
    ...years.map((yy) => summary.yearCounts[String(yy.year)] ?? 0),
  );
  const activeYearStr = selectedMonth?.slice(0, 4);
  const totalArchivedMonths = years.reduce((sum, y) => sum + y.months.length, 0);
  const peakYearEntry = Object.entries(summary.yearCounts).sort(
    (a, b) => b[1] - a[1],
  )[0];
  const currentCalMonth = String(new Date().getMonth() + 1).padStart(2, "0");
  const hasThisMonthInHistory = years.some((y) =>
    y.months.some((m) => m.slice(4, 6) === currentCalMonth),
  );

  return (
    <div className="flex flex-col gap-10">
      {showMetadata && (
        <dl className="flex flex-wrap gap-x-10 gap-y-4">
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
          <div>
            <dt className="text-xs tracking-wide text-ink-faint uppercase">Archived months</dt>
            <dd className="mt-1 text-sm text-ink tabular-nums">
              {totalArchivedMonths.toLocaleString()}
            </dd>
          </div>
          {peakYearEntry && peakYearEntry[1] > 0 && (
            <div>
              <dt className="text-xs tracking-wide text-ink-faint uppercase">Peak year</dt>
              <dd className="mt-1 text-sm text-ink tabular-nums">
                {peakYearEntry[0]} ({peakYearEntry[1].toLocaleString()})
              </dd>
            </div>
          )}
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
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-xs tracking-wide text-ink-faint uppercase">
              Captures per year
            </h3>
            <div className="flex items-center gap-4 text-xs text-ink-faint">
              <span>Click a bar to jump</span>
              <button
                type="button"
                onClick={() =>
                  exportYearSummaryCsv(url, years, summary.yearCounts)
                }
                className="u-link text-sienna-deep"
              >
                Export yearly CSV
              </button>
            </div>
          </div>
          <div className="warm-scroll overflow-x-auto pb-1">
            <div
              className="flex min-w-full items-end gap-1"
              aria-label="Captures per year"
            >
              {years.map((y) => {
                const count = summary.yearCounts[String(y.year)] ?? 0;
                const heightPct = (count / maxYearCount) * 100;
                const isActiveYear = activeYearStr === String(y.year);
                return (
                  <button
                    key={y.year}
                    type="button"
                    onClick={() => {
                      const firstMonth = y.months[0];
                      if (firstMonth) loadCaptures(firstMonth, "first");
                    }}
                    className="group flex min-w-[16px] flex-1 flex-col items-center gap-1 text-left focus:outline-none"
                    title={`Jump to ${y.year} (${count} daily captures)`}
                    aria-label={`Jump to ${y.year}, ${count} captures`}
                  >
                    <div className="flex h-20 w-full items-end">
                      <div
                        className={`w-full rounded-t transition-colors ${
                          isActiveYear
                            ? "bg-sienna"
                            : "bg-sienna/55 group-hover:bg-sienna/85"
                        }`}
                        style={{
                          height: `${Math.max(heightPct, 5)}%`,
                          minHeight: 4,
                        }}
                      />
                    </div>
                    <span
                      className={`text-[10px] tabular-nums ${
                        isActiveYear ? "font-semibold text-ink" : "text-ink-faint"
                      }`}
                    >
                      {String(y.year).slice(2)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {decades.length > 1 && (
            <div
              className="inline-flex items-center gap-1 rounded-lg border border-warmline bg-parchment p-1"
              role="group"
              aria-label="Filter by decade"
            >
              <button
                type="button"
                aria-pressed={filterDecade === "all"}
                onClick={() => handleFilterDecadeChange("all")}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  filterDecade === "all"
                    ? "bg-card text-ink shadow-whisper"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                All eras
              </button>
              {decades.map((dec) => (
                <button
                  key={dec}
                  type="button"
                  aria-pressed={filterDecade === dec}
                  onClick={() => handleFilterDecadeChange(dec)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors tabular-nums ${
                    filterDecade === dec
                      ? "bg-card text-ink shadow-whisper"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {dec}
                </button>
              ))}
            </div>
          )}

          {yearFilter && years.length > 0 && (
            <div className="flex items-center gap-2.5">
              <label htmlFor="year-filter" className="text-sm text-ink-muted">
                Year
              </label>
              <select
                id="year-filter"
                value={filterYear}
                onChange={(e) => handleFilterYearChange(e.target.value)}
                className="rounded-lg border border-warmline bg-card px-3 py-1.5 text-sm text-ink shadow-whisper focus:border-sienna focus:outline-none"
              >
                <option value="all">All years</option>
                {years.map((y) => (
                  <option key={y.year} value={String(y.year)}>
                    {y.year}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {years.length > 1 && (
            <Link
              href={`/compare?url=${encodeURIComponent(url)}`}
              className="u-link mr-2 text-xs whitespace-nowrap text-ink-muted hover:text-ink"
            >
              Compare eras (C) →
            </Link>
          )}
          <Link
            href={`/coverage/${url}`}
            className="u-link mr-2 text-xs whitespace-nowrap text-ink-muted hover:text-ink"
          >
            Coverage &amp; live check (V) →
          </Link>
          {summary.firstCapture && (
            <button
              type="button"
              onClick={jumpToFirst}
              className="rounded-lg border border-warmline bg-card px-3 py-1.5 text-xs font-medium whitespace-nowrap text-ink-muted shadow-whisper transition hover:border-ink-faint hover:text-ink"
              title={`Jump to earliest capture (${formatDate(summary.firstCapture)})`}
            >
              First capture
            </button>
          )}
          {hasThisMonthInHistory && (
            <button
              type="button"
              onClick={jumpToThisMonthInHistory}
              className="rounded-lg border border-warmline bg-card px-3 py-1.5 text-xs font-medium whitespace-nowrap text-ink-muted shadow-whisper transition hover:border-ink-faint hover:text-ink"
              title="Browse snapshots captured during this calendar month in past years"
            >
              This month in history
            </button>
          )}
          {summary.lastCapture && (
            <button
              type="button"
              onClick={jumpToToday}
              className="flex items-center gap-2 rounded-lg border border-sienna/50 bg-card px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap text-sienna-deep shadow-whisper transition hover:border-sienna hover:bg-sienna-soft/50 focus:outline-none"
              aria-label={`Jump to most recent capture from ${formatDate(summary.lastCapture)}`}
            >
              <span>Jump to Today</span>
              <span className="text-[11px] font-normal text-ink-faint tabular-nums">
                · {formatDate(summary.lastCapture)}
              </span>
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex items-center gap-1 rounded-lg border border-warmline bg-parchment p-1"
          role="tablist"
          aria-label="Timeline view mode"
        >
          {(
            [
              { id: "rail", label: "Timeline rail" },
              { id: "grid", label: "Year × Month grid" },
              { id: "paths", label: "Archived pages" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={timelineView === item.id}
              onClick={() => setTimelineView(item.id)}
              className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                timelineView === item.id
                  ? "bg-card text-ink shadow-whisper"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="hidden text-xs text-ink-faint sm:inline">
          Press <kbd className="rounded border border-warmline bg-card px-1.5 py-0.5 font-mono text-[10px] text-ink">G</kbd> to switch rail & grid
        </span>
      </div>

      {timelineView === "paths" ? (
        <ArchivedPathsPanel url={url} />
      ) : years.length > 0 ? (
        timelineView === "grid" ? (
          <YearGrid
            years={visibleYears}
            selectedMonth={selectedMonth}
            onSelect={(month) => loadCaptures(month, "first")}
          />
        ) : (
          <YearStrip
            years={visibleYears}
            selectedMonth={selectedMonth}
            onSelect={(month) => loadCaptures(month, "first")}
          />
        )
      ) : (
        <p className="py-8 text-center text-sm text-ink-muted">
          No capture data available.
        </p>
      )}

      {compareQueue.length > 0 && (
        <div
          className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-warmline bg-parchment px-5 py-3.5"
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center gap-3 text-sm text-ink-muted">
            <span className="font-medium text-ink">Compare queue:</span>
            <span className="tabular-nums">
              A: {formatDate(compareQueue[0].timestamp)}
            </span>
            {compareQueue[1] ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  B: {formatDate(compareQueue[1].timestamp)}
                </span>
              </>
            ) : (
              <span className="text-xs text-ink-faint">
                Select one more capture to compare side by side
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            {compareQueue.length === 2 && (
              <Button
                href={`/compare?url=${encodeURIComponent(url)}&a=${compareQueue[0].timestamp}&b=${compareQueue[1].timestamp}&pa=${encodeURIComponent(compareQueue[0].provider)}&pb=${encodeURIComponent(compareQueue[1].provider)}&provider=${encodeURIComponent(compareQueue[0].provider)}`}
              >
                Compare side by side →
              </Button>
            )}
            <button
              type="button"
              onClick={() => setCompareQueue([])}
              className="u-link text-xs text-ink-faint hover:text-ink"
            >
              Clear
            </button>
          </div>
        </div>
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
              {filteredCaptures.length > 0 && selectedCapture && (
                <span className="text-xs text-ink-muted">
                  Snapshot{" "}
                  <span className="font-semibold text-ink tabular-nums">
                    {Math.max(
                      1,
                      filteredCaptures.findIndex(
                        (c) => c.timestamp === selectedCapture.timestamp,
                      ) + 1,
                    )}
                  </span>{" "}
                  of{" "}
                  <span className="font-semibold text-ink tabular-nums">
                    {filteredCaptures.length}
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
                  className="flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap text-ink transition hover:bg-card disabled:cursor-not-allowed disabled:opacity-35"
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
                  className="flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap text-ink transition hover:bg-card disabled:cursor-not-allowed disabled:opacity-35"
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
                    className="u-link text-xs whitespace-nowrap text-sienna-deep"
                    title="Jump to the most recent capture in history"
                  >
                    Jump to Today →
                  </button>
                )}

              {selectedCapture && (
                <>
                  <BookmarkButton
                    kind="snapshot"
                    url={url}
                    timestamp={selectedCapture.timestamp}
                    provider={selectedCapture.provider}
                    variant="inline"
                  />
                  <ShareButton
                    path={`/snapshot/${url}/${selectedCapture.timestamp}?provider=${encodeURIComponent(selectedCapture.provider)}`}
                    label="Share snapshot"
                    description={`Direct link to ${url} captured on ${formatDate(selectedCapture.timestamp)}.`}
                    variant="inline"
                    align="right"
                  />
                </>
              )}

              {filteredCaptures.length > 0 && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => exportCaptures(filteredCaptures, "json")}
                    className="u-link text-xs whitespace-nowrap text-sienna-deep"
                  >
                    Export JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => exportCaptures(filteredCaptures, "csv")}
                    className="u-link text-xs whitespace-nowrap text-sienna-deep"
                  >
                    Export CSV
                  </button>
                </div>
              )}
            </div>
          </div>

          {!capturesLoading && !capturesError && captures.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 border-b border-warmline/40 px-4 py-2 text-xs">
              <div className="flex items-center gap-1.5">
                <label htmlFor="sort-captures" className="text-ink-faint">
                  Order
                </label>
                <select
                  id="sort-captures"
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                  className="rounded border border-warmline bg-linen px-2 py-1 text-xs text-ink focus:border-sienna focus:outline-none"
                >
                  <option value="asc">Oldest first</option>
                  <option value="desc">Newest first</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <label htmlFor="mime-filter" className="text-ink-faint">
                  Type
                </label>
                <select
                  id="mime-filter"
                  value={mimeFilter}
                  onChange={(e) => setMimeFilter(e.target.value as MimeFilter)}
                  className="rounded border border-warmline bg-linen px-2 py-1 text-xs text-ink focus:border-sienna focus:outline-none"
                >
                  <option value="all">All types</option>
                  <option value="html">HTML pages</option>
                  <option value="other">Other</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <label htmlFor="status-filter" className="text-ink-faint">
                  Status
                </label>
                <select
                  id="status-filter"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                  className="rounded border border-warmline bg-linen px-2 py-1 text-xs text-ink focus:border-sienna focus:outline-none"
                >
                  <option value="all">All codes</option>
                  <option value="200">200 OK</option>
                  <option value="3xx">3xx Redirect</option>
                  <option value="4xx5xx">4xx / 5xx</option>
                </select>
              </div>

              {availableCaptureProviders.length > 1 && (
                <div className="flex items-center gap-1.5">
                  <label htmlFor="provider-filter" className="text-ink-faint">
                    Source
                  </label>
                  <select
                    id="provider-filter"
                    value={providerFilter}
                    onChange={(e) => setProviderFilter(e.target.value)}
                    className="rounded border border-warmline bg-linen px-2 py-1 text-xs text-ink focus:border-sienna focus:outline-none"
                  >
                    <option value="all">All sources</option>
                    {availableCaptureProviders.map((id) => (
                      <option key={id} value={id}>
                        {providers.find((p) => p.id === id)?.name ?? id}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="ml-auto flex items-center gap-1.5">
                <label htmlFor="capture-filter" className="sr-only">
                  Filter captures in month
                </label>
                <input
                  id="capture-filter"
                  type="search"
                  value={captureSearch}
                  onChange={(e) => setCaptureSearch(e.target.value)}
                  placeholder="Filter date, source, code…"
                  className="w-44 rounded border border-warmline bg-linen px-2.5 py-1 text-xs text-ink placeholder:text-ink-faint focus:border-sienna focus:outline-none"
                />
              </div>
            </div>
          )}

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
              captures={filteredCaptures}
              selectedTimestamp={selectedCapture?.timestamp}
              onSelect={(c) => {
                setSelectedCapture(c);
                onCaptureSelect?.(c);
              }}
              onPickCompare={handlePickForCompare}
              compareTimestamps={compareQueue.map((c) => c.timestamp)}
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
