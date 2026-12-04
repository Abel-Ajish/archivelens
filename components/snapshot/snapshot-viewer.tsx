"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Capture } from "@/lib/wayback/types";
import type { SnapshotInspection } from "@/lib/wayback/inspect";
import type { AuditedLinkResult } from "@/lib/wayback/live-guard";
import { describeClientError, fetchApiJson } from "@/lib/wayback/client-fetch";
import {
  analyzeReadingMetrics,
  formatSnapshotCitation,
  type CitationStyle,
} from "@/lib/wayback/citations";
import { exportLinkAuditCsv } from "@/lib/wayback/reports";
import { recordSnapshotVisit } from "@/lib/wayback/history";
import { copyTextToClipboard } from "@/lib/wayback/clipboard";
import { Button } from "@/components/ui/button";
import { BookmarkButton } from "@/components/ui/bookmark-button";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { ShareButton } from "@/components/ui/share-button";
import { showToast } from "@/components/ui/toast";
import { getProvider } from "@/lib/wayback/providers";
import {
  formatDate,
  formatTime,
  isValidUrl,
  monthOf,
  normalizeUrl,
} from "@/lib/wayback/utils";

type ViewportMode = "desktop" | "tablet" | "mobile";
type ViewerTab = "visual" | "reader";
type ZoomScale = 1 | 0.75 | 0.5;

const VIEWPORT_WIDTHS: Record<ViewportMode, string> = {
  desktop: "w-full",
  tablet: "w-full max-w-[768px] mx-auto border-x border-warmline/60",
  mobile: "w-full max-w-[390px] mx-auto border-x border-warmline/60",
};

const CITATION_STYLES: CitationStyle[] = ["APA", "MLA", "Chicago", "BibTeX"];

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
  const [neighborsError, setNeighborsError] = useState<string | null>(null);
  const [viewerTab, setViewerTab] = useState<ViewerTab>("visual");
  const [viewport, setViewport] = useState<ViewportMode>("desktop");
  const [zoom, setZoom] = useState<ZoomScale>(1);
  const [expanded, setExpanded] = useState(false);
  const [replayCopyState, setReplayCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [neighborsReloadKey, setNeighborsReloadKey] = useState(0);
  const [frameKey, setFrameKey] = useState(0);
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [frameSlow, setFrameSlow] = useState(false);

  const [citeOpen, setCiteOpen] = useState(false);
  const [citeStyle, setCiteStyle] = useState<CitationStyle>("APA");

  const [inspection, setInspection] = useState<SnapshotInspection | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspectReloadKey, setInspectReloadKey] = useState(0);
  const [readerQuery, setReaderQuery] = useState("");

  const [linkAuditLoading, setLinkAuditLoading] = useState(false);
  const [linkAuditError, setLinkAuditError] = useState<string | null>(null);
  const [linkAuditMap, setLinkAuditMap] = useState<Record<string, AuditedLinkResult>>({});

  const openOriginalRef = useRef<HTMLAnchorElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const router = useRouter();

  const currentProvider = getProvider(provider);
  const snapshotUrl = currentProvider.replayUrl(timestamp, url);

  useEffect(() => {
    recordSnapshotVisit({ url, timestamp, provider: currentProvider.id });
  }, [url, timestamp, currentProvider.id]);

  useEffect(() => {
    if (!currentProvider.supportsPreview || viewerTab !== "visual") return;
    setFrameLoaded(false);
    setFrameSlow(false);
    const timer = setTimeout(() => {
      setFrameSlow(true);
    }, 9000);
    return () => clearTimeout(timer);
  }, [currentProvider.supportsPreview, viewerTab, frameKey, snapshotUrl]);

  const loadNeighbors = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setNeighborsError(null);
      const month = monthOf(timestamp);
      try {
        const data = await fetchApiJson<{ captures: Capture[] }>(
          `/api/wayback/captures?url=${encodeURIComponent(url)}&from=${month}&to=${month}`,
          { signal },
        );
        if (signal?.aborted) return;

        const index = data.captures.findIndex((c) => c.timestamp === timestamp);
        const result: { prev?: Capture; next?: Capture } = {};
        if (index > 0) {
          result.prev = data.captures[index - 1];
        } else {
          const prevMonth = shiftMonth(month, -1);
          const prevData = await fetchApiJson<{ captures: Capture[] }>(
            `/api/wayback/captures?url=${encodeURIComponent(url)}&from=${prevMonth}&to=${prevMonth}`,
            { signal },
          ).catch(() => null);
          if (prevData) {
            result.prev = prevData.captures[prevData.captures.length - 1];
          }
        }
        if (index >= 0 && index < data.captures.length - 1) {
          result.next = data.captures[index + 1];
        } else {
          const nextMonth = shiftMonth(month, 1);
          const nextData = await fetchApiJson<{ captures: Capture[] }>(
            `/api/wayback/captures?url=${encodeURIComponent(url)}&from=${nextMonth}&to=${nextMonth}`,
            { signal },
          ).catch(() => null);
          if (nextData) {
            result.next = nextData.captures[0];
          }
        }
        if (!signal?.aborted) {
          setNeighbors(result);
        }
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        if (!signal?.aborted) {
          setNeighborsError(
            describeClientError(
              error,
              "Neighbouring captures couldn't be loaded right now.",
            ).message,
          );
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
  }, [loadNeighbors, neighborsReloadKey]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setInspection(null);
    setInspectError(null);
    setReaderQuery("");
    setLinkAuditMap({});
    setLinkAuditError(null);
  }, [url, timestamp, currentProvider.id]);

  useEffect(() => {
    if (viewerTab !== "reader" || !currentProvider.supportsPreview) return;
    if (inspection && inspectReloadKey === 0) return;

    const controller = new AbortController();
    setInspectLoading(true);
    setInspectError(null);

    async function loadInspection() {
      try {
        const data = await fetchApiJson<SnapshotInspection>(
          `/api/wayback/inspect?url=${encodeURIComponent(url)}&timestamp=${timestamp}&provider=${encodeURIComponent(currentProvider.id)}`,
          { signal: controller.signal, timeoutMs: 25_000 },
        );
        if (!controller.signal.aborted) {
          setInspection(data);
          setInspectLoading(false);
        }
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setInspectError(
            describeClientError(
              error,
              "Couldn't extract text from this snapshot.",
            ).message,
          );
          setInspectLoading(false);
        }
      }
    }

    loadInspection();
    return () => controller.abort();
  }, [
    viewerTab,
    currentProvider.supportsPreview,
    currentProvider.id,
    url,
    timestamp,
    inspection,
    inspectReloadKey,
  ]);

  useEffect(() => {
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (document.body.dataset.modalOpen === "true") return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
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
      } else if (event.key === "1") {
        setViewport("desktop");
      } else if (event.key === "2") {
        setViewport("tablet");
      } else if (event.key === "3") {
        setViewport("mobile");
      } else if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        setExpanded((prev) => !prev);
      } else if (event.key.toLowerCase() === "i") {
        event.preventDefault();
        setViewerTab((prev) => (prev === "visual" ? "reader" : "visual"));
      } else if (event.key.toLowerCase() === "o") {
        event.preventDefault();
        openOriginalRef.current?.click();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [neighbors, router, url]);

  const readingMetrics = useMemo(
    () => (inspection ? analyzeReadingMetrics(inspection) : null),
    [inspection],
  );

  const normalizedReaderQuery = readerQuery.trim().toLowerCase();

  const filteredParagraphs = useMemo(() => {
    if (!inspection) return [];
    if (!normalizedReaderQuery) return inspection.paragraphs;
    return inspection.paragraphs.filter((p) =>
      p.toLowerCase().includes(normalizedReaderQuery),
    );
  }, [inspection, normalizedReaderQuery]);

  const filteredHeadings = useMemo(() => {
    if (!inspection) return [];
    if (!normalizedReaderQuery) return inspection.headings;
    return inspection.headings.filter((h) =>
      h.text.toLowerCase().includes(normalizedReaderQuery),
    );
  }, [inspection, normalizedReaderQuery]);

  const filteredLinks = useMemo(() => {
    if (!inspection) return [];
    if (!normalizedReaderQuery) return inspection.links;
    return inspection.links.filter(
      (l) =>
        l.text.toLowerCase().includes(normalizedReaderQuery) ||
        l.href.toLowerCase().includes(normalizedReaderQuery),
    );
  }, [inspection, normalizedReaderQuery]);

  const citationText = useMemo(
    () =>
      formatSnapshotCitation(
        {
          url,
          timestamp,
          providerId: currentProvider.id,
          pageTitle: inspection?.title,
        },
        citeStyle,
      ),
    [url, timestamp, currentProvider.id, inspection?.title, citeStyle],
  );

  async function copyReplayUrl() {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    const ok = await copyTextToClipboard(snapshotUrl);
    setReplayCopyState(ok ? "copied" : "failed");
    if (ok) {
      showToast({ title: "Copied!", detail: snapshotUrl });
    }
    copyTimerRef.current = setTimeout(() => setReplayCopyState("idle"), 2400);
  }

  async function copyCitation() {
    const ok = await copyTextToClipboard(citationText);
    if (ok) {
      showToast({
        title: "Copied!",
        detail: `${citeStyle} citation copied to clipboard.`,
      });
    } else {
      showToast({
        title: "Clipboard unavailable",
        detail: "Select and copy the citation text manually.",
      });
    }
  }

  async function runLinkAudit() {
    if (!inspection || filteredLinks.length === 0 || linkAuditLoading) return;
    const targets = filteredLinks.slice(0, 12).map((l) => l.href);
    setLinkAuditLoading(true);
    setLinkAuditError(null);
    try {
      const data = await fetchApiJson<{ results: AuditedLinkResult[] }>(
        "/api/wayback/link-audit",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ urls: targets }),
          timeoutMs: 28_000,
        },
      );
      setLinkAuditMap((prev) => {
        const next = { ...prev };
        for (const item of data.results) {
          next[item.href] = item;
        }
        return next;
      });
      const brokenCount = data.results.filter(
        (r) => r.status === "broken" || r.status === "unreachable",
      ).length;
      showToast({
        title: `Audited ${data.results.length} outbound links`,
        detail:
          brokenCount > 0
            ? `${brokenCount} broken or unreachable — archive fallbacks checked`
            : "All checked destinations responded cleanly",
      });
    } catch (error) {
      setLinkAuditError(
        describeClientError(
          error,
          "Couldn't check live link health right now.",
        ).message,
      );
    } finally {
      setLinkAuditLoading(false);
    }
  }

  const auditedResults = Object.values(linkAuditMap);
  const frameHeightClass = expanded ? "h-[86vh]" : "h-[70vh]";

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
          href={`/compare?url=${encodeURIComponent(url)}&a=${timestamp}&b=${neighbors.next?.timestamp ?? ""}&pa=${encodeURIComponent(currentProvider.id)}&pb=${encodeURIComponent(neighbors.next?.provider ?? currentProvider.id)}&provider=${encodeURIComponent(currentProvider.id)}`}
          disabled={!neighbors.next}
        >
          Compare next
        </Button>
        <Button
          variant="secondary"
          href={`/compare?url=${encodeURIComponent(url)}&a=${timestamp}&pa=${encodeURIComponent(currentProvider.id)}&provider=${encodeURIComponent(currentProvider.id)}`}
        >
          Compare with latest
        </Button>
        <BookmarkButton
          kind="snapshot"
          url={url}
          timestamp={timestamp}
          provider={currentProvider.id}
        />
        <ShareButton
          path={`/snapshot/${url}/${timestamp}?provider=${encodeURIComponent(currentProvider.id)}`}
          description={`Direct link to ${url} captured on ${formatDate(timestamp)}.`}
        />
        <button
          type="button"
          aria-expanded={citeOpen}
          onClick={() => setCiteOpen((v) => !v)}
          className={`rounded-lg border px-4 py-2 text-sm font-medium whitespace-nowrap transition-colors shrink-0 ${
            citeOpen
              ? "border-sienna bg-sienna-soft/70 text-sienna-deep"
              : "border-warmline bg-transparent text-ink hover:border-ink-faint hover:bg-sand/40"
          }`}
        >
          Cite
        </button>
        <a
          ref={openOriginalRef}
          href={snapshotUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="u-link ml-auto text-sm whitespace-nowrap text-sienna-deep"
          title="Open archived page in a new tab (O)"
        >
          Open archived page ↗
        </a>
      </div>

      {citeOpen && (
        <section
          aria-label="Academic citation generator"
          className="rounded-xl border border-warmline/80 bg-card p-5 shadow-whisper"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-medium tracking-[0.12em] text-ink-faint uppercase">
                Cite snapshot
              </span>
              <div
                className="inline-flex items-center gap-1 rounded-lg border border-warmline bg-parchment p-1"
                role="tablist"
                aria-label="Citation format"
              >
                {CITATION_STYLES.map((style) => (
                  <button
                    key={style}
                    type="button"
                    role="tab"
                    aria-selected={citeStyle === style}
                    onClick={() => setCiteStyle(style)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                      citeStyle === style
                        ? "bg-card text-ink shadow-whisper"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {style}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={copyCitation}
              className="u-link text-xs font-medium whitespace-nowrap text-sienna-deep"
            >
              Copy {citeStyle} citation
            </button>
          </div>
          <pre className="mt-3 overflow-x-auto rounded-lg border border-warmline/60 bg-linen px-4 py-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-ink select-all">
            {citationText}
          </pre>
        </section>
      )}

      {currentProvider.supportsPreview && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div
              className="inline-flex items-center gap-1 rounded-lg border border-warmline bg-parchment p-1"
              role="tablist"
              aria-label="Snapshot view mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewerTab === "visual"}
                onClick={() => setViewerTab("visual")}
                className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  viewerTab === "visual"
                    ? "bg-card text-ink shadow-whisper"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Visual frame
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewerTab === "reader"}
                onClick={() => setViewerTab("reader")}
                title="Inspect extracted text, outline, and links (I)"
                className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  viewerTab === "reader"
                    ? "bg-card text-ink shadow-whisper"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Reader &amp; outline
              </button>
            </div>

            {viewerTab === "visual" && (
              <>
                <div
                  className="inline-flex items-center gap-1 rounded-lg border border-warmline bg-parchment p-1"
                  role="group"
                  aria-label="Preview viewport size"
                >
                  {(
                    [
                      { id: "desktop", label: "Desktop", shortcut: "1" },
                      { id: "tablet", label: "Tablet", shortcut: "2" },
                      { id: "mobile", label: "Mobile", shortcut: "3" },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      aria-pressed={viewport === mode.id}
                      title={`${mode.label} (${mode.shortcut})`}
                      onClick={() => setViewport(mode.id)}
                      className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                        viewport === mode.id
                          ? "bg-card text-ink shadow-whisper"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                <div
                  className="inline-flex items-center gap-1 rounded-lg border border-warmline bg-parchment p-1"
                  role="group"
                  aria-label="Preview zoom scale"
                >
                  {([1, 0.75, 0.5] as const).map((scale) => (
                    <button
                      key={scale}
                      type="button"
                      aria-pressed={zoom === scale}
                      onClick={() => setZoom(scale)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap tabular-nums transition-colors ${
                        zoom === scale
                          ? "bg-card text-ink shadow-whisper"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      {Math.round(scale * 100)}%
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-ink-faint">
            <span className="hidden lg:inline">
              Use{" "}
              <kbd className="rounded border border-warmline bg-card px-1.5 py-0.5 font-mono text-[10px] text-ink">
                ←
              </kbd>{" "}
              <kbd className="rounded border border-warmline bg-card px-1.5 py-0.5 font-mono text-[10px] text-ink">
                →
              </kbd>{" "}
              to step captures
            </span>
            {viewerTab === "visual" && (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                aria-pressed={expanded}
                className="u-link text-xs text-ink-muted hover:text-ink"
                title="Toggle expanded frame height (F)"
              >
                {expanded ? "Standard height" : "Expand frame"}
              </button>
            )}
            <button
              type="button"
              onClick={copyReplayUrl}
              aria-live="polite"
              className="u-link text-xs text-ink-muted hover:text-ink"
            >
              {replayCopyState === "copied"
                ? "Copied replay URL"
                : replayCopyState === "failed"
                  ? "Clipboard unavailable"
                  : "Copy replay URL"}
            </button>
            {viewerTab === "visual" && (
              <button
                type="button"
                onClick={() => setFrameKey((k) => k + 1)}
                className="u-link text-xs text-ink-muted hover:text-ink"
              >
                Reload preview
              </button>
            )}
          </div>
        </div>
      )}

      {loading && (
        <div className="px-1 py-2">
          <LoadingIndicator label="Locating neighbouring captures…" />
        </div>
      )}

      {!loading && neighborsError && (
        <div role="status" className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
          <span>{neighborsError}</span>
          <button
            type="button"
            onClick={() => setNeighborsReloadKey((k) => k + 1)}
            className="u-link text-sienna-deep"
          >
            Retry
          </button>
        </div>
      )}

      {!currentProvider.supportsPreview ? (
        <div className="snapshot-frame overflow-hidden rounded-xl border border-warmline/60 bg-parchment/60">
          <div className="flex flex-col items-center gap-4 px-6 py-20 text-center">
            <p className="font-serif text-xl text-ink">
              Embedded preview isn&apos;t available for {currentProvider.name}.
            </p>
            <p className="max-w-md text-sm text-ink-muted">
              This archive either blocks embedded framing or indexes metadata
              without inline playback.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-5">
              {currentProvider.id !== "commoncrawl" && (
                <a
                  href={snapshotUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="u-link text-sm font-medium text-sienna-deep"
                >
                  Open in {currentProvider.name} ↗
                </a>
              )}
              <a
                href={`https://web.archive.org/web/${timestamp}/${url}`}
                target="_blank"
                rel="noopener noreferrer"
                className="u-link text-sm text-sienna-deep"
              >
                Check Internet Archive for this timestamp ↗
              </a>
            </div>
          </div>
        </div>
      ) : viewerTab === "visual" ? (
        <div className="snapshot-frame overflow-hidden rounded-xl border border-warmline/60 bg-parchment/60">
          {frameSlow && !frameLoaded && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 border-b border-warmline/60 bg-parchment px-4 py-2.5 text-xs text-ink-muted"
            >
              <span>
                The archive frame is taking longer than usual or blocking embedded display.
              </span>
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => setFrameKey((k) => k + 1)}
                  className="u-link text-ink hover:text-sienna-deep"
                >
                  Reload frame
                </button>
                <button
                  type="button"
                  onClick={() => setViewerTab("reader")}
                  className="u-link font-medium text-sienna-deep"
                >
                  Switch to Reader &amp; outline
                </button>
                <a
                  href={snapshotUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="u-link text-sienna-deep"
                >
                  Open archived page ↗
                </a>
              </div>
            </div>
          )}
          <div className={`transition-all duration-200 ${VIEWPORT_WIDTHS[viewport]}`}>
            <div className={`relative w-full overflow-hidden bg-white ${frameHeightClass}`}>
              <iframe
                key={frameKey}
                src={snapshotUrl}
                onLoad={() => {
                  setFrameLoaded(true);
                  setFrameSlow(false);
                }}
                title={`Archived snapshot of ${url} from ${formatDate(timestamp)}`}
                className="border-0 bg-white"
                style={{
                  width: `${100 / zoom}%`,
                  height: `${100 / zoom}%`,
                  transform: zoom === 1 ? undefined : `scale(${zoom})`,
                  transformOrigin: "top left",
                }}
                sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-warmline/70 bg-card p-6 shadow-whisper sm:p-8">
          {inspectLoading ? (
            <div className="py-12">
              <LoadingIndicator label="Extracting archived page text and structure…" />
            </div>
          ) : inspectError ? (
            <div role="alert" className="flex flex-col items-center gap-3 py-12 text-center">
              <p className="font-serif text-xl text-ink">{inspectError}</p>
              <button
                type="button"
                onClick={() => setInspectReloadKey((k) => k + 1)}
                className="u-link text-sm text-sienna-deep"
              >
                Retry extraction
              </button>
            </div>
          ) : inspection ? (
            <div className="flex flex-col gap-8">
              <div className="border-b border-warmline/60 pb-6">
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-faint">
                  <span>Extracted reader view</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {inspection.wordCount.toLocaleString()} words
                  </span>
                  {readingMetrics && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {readingMetrics.readingMinutes} min read
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {readingMetrics.internalLinkCount} internal /{" "}
                        {readingMetrics.externalLinkCount} external links
                      </span>
                    </>
                  )}
                  {inspection.lang && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Language: {inspection.lang}</span>
                    </>
                  )}
                </div>
                <h2 className="mt-2 font-serif text-2xl text-ink sm:text-3xl">
                  {inspection.title}
                </h2>
                {inspection.description && (
                  <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-muted">
                    {inspection.description}
                  </p>
                )}

                <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label htmlFor="reader-search" className="sr-only">
                      Search extracted page text
                    </label>
                    <input
                      id="reader-search"
                      type="search"
                      value={readerQuery}
                      onChange={(e) => setReaderQuery(e.target.value)}
                      placeholder="Filter copy, headings, or links…"
                      className="w-64 rounded-lg border border-warmline bg-linen px-3 py-1.5 text-xs text-ink placeholder:text-ink-faint focus:border-sienna focus:outline-none"
                    />
                    {normalizedReaderQuery && (
                      <span className="text-xs text-ink-muted tabular-nums">
                        {filteredParagraphs.length + filteredHeadings.length + filteredLinks.length}{" "}
                        matches
                      </span>
                    )}
                  </div>

                  {readingMetrics && readingMetrics.topKeywords.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="mr-1 text-[11px] text-ink-faint">
                        Frequent terms:
                      </span>
                      {readingMetrics.topKeywords.map((kw) => {
                        const active = normalizedReaderQuery === kw.word;
                        return (
                          <button
                            key={kw.word}
                            type="button"
                            onClick={() =>
                              setReaderQuery(active ? "" : kw.word)
                            }
                            aria-pressed={active}
                            className={`rounded-md border px-2 py-0.5 text-[11px] whitespace-nowrap transition-colors tabular-nums ${
                              active
                                ? "border-sienna bg-sienna-soft/70 text-sienna-deep"
                                : "border-warmline/80 bg-linen text-ink-muted hover:text-ink"
                            }`}
                          >
                            {kw.word} ({kw.count})
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid gap-10 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                <div>
                  <h3 className="text-xs font-medium tracking-[0.15em] text-ink-faint uppercase">
                    Readable copy ({filteredParagraphs.length})
                  </h3>
                  {filteredParagraphs.length > 0 ? (
                    <div className="mt-4 flex flex-col gap-4">
                      {filteredParagraphs.map((para, idx) => (
                        <p
                          key={idx}
                          className="max-w-prose text-sm leading-relaxed text-ink"
                        >
                          {para}
                        </p>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-4 text-sm text-ink-muted">
                      {normalizedReaderQuery
                        ? "No extracted paragraphs match this filter."
                        : "No body paragraphs could be extracted from this snapshot."}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-8">
                  {filteredHeadings.length > 0 && (
                    <section>
                      <h3 className="text-xs font-medium tracking-[0.15em] text-ink-faint uppercase">
                        Page outline ({filteredHeadings.length})
                      </h3>
                      <ul className="mt-3 flex flex-col gap-2">
                        {filteredHeadings.map((h, i) => (
                          <li
                            key={i}
                            className="flex items-baseline gap-2 text-sm text-ink-muted"
                          >
                            <span className="shrink-0 font-mono text-[11px] text-ink-faint">
                              H{h.level}
                            </span>
                            <span className="text-ink">{h.text}</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {filteredLinks.length > 0 && (
                    <section>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-medium tracking-[0.15em] text-ink-faint uppercase">
                          Archived links ({filteredLinks.length})
                        </h3>
                        <div className="flex items-center gap-3 text-xs">
                          <button
                            type="button"
                            onClick={runLinkAudit}
                            disabled={linkAuditLoading}
                            className="u-link whitespace-nowrap text-sienna-deep disabled:opacity-50"
                          >
                            {linkAuditLoading
                              ? "Checking live status…"
                              : "Check live link health"}
                          </button>
                          {auditedResults.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                exportLinkAuditCsv(url, timestamp, auditedResults)
                              }
                              className="u-link whitespace-nowrap text-ink-muted hover:text-ink"
                            >
                              Export CSV
                            </button>
                          )}
                        </div>
                      </div>

                      {linkAuditError && (
                        <p role="alert" className="mt-2 text-xs text-rose">
                          {linkAuditError}
                        </p>
                      )}

                      <ul className="warm-scroll mt-3 flex max-h-96 flex-col gap-2.5 overflow-y-auto pr-1">
                        {filteredLinks.map((link, i) => {
                          const targetDomain = normalizeUrl(link.href);
                          const explorable = isValidUrl(targetDomain);
                          const audit = linkAuditMap[link.href];
                          return (
                            <li
                              key={i}
                              className="border-b border-warmline/35 pb-2.5 text-xs last:border-b-0"
                            >
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <p className="font-medium text-ink">{link.text}</p>
                                {audit && (
                                  <span
                                    className={`text-[11px] font-medium whitespace-nowrap tabular-nums ${
                                      audit.status === "live"
                                        ? "text-sienna-deep"
                                        : audit.status === "broken" ||
                                            audit.status === "unreachable"
                                          ? "text-rose"
                                          : "text-ink-muted"
                                    }`}
                                  >
                                    {audit.message}
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-ink-faint">
                                <span className="truncate">{link.href}</span>
                                <div className="flex shrink-0 items-center gap-3">
                                  {audit?.waybackFallback && (
                                    <a
                                      href={audit.waybackFallback}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="u-link whitespace-nowrap text-sienna-deep"
                                    >
                                      Archived copy ↗
                                    </a>
                                  )}
                                  {explorable && (
                                    <Link
                                      href={`/archive/${targetDomain}`}
                                      className="u-link shrink-0 text-sienna-deep"
                                    >
                                      Explore →
                                    </Link>
                                  )}
                                </div>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {currentProvider.supportsPreview && viewerTab === "visual" && (
        <p className="text-xs text-ink-faint">
          If the archived page appears blank or restricted inside the frame, try{" "}
          <button
            type="button"
            onClick={() => setViewerTab("reader")}
            className="u-link text-sienna-deep"
          >
            Reader &amp; outline
          </button>{" "}
          or{" "}
          <a
            href={snapshotUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="u-link text-sienna-deep"
          >
            Open archived page ↗
          </a>
          .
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
