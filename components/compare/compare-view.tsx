"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { ArchiveSummary, Capture } from "@/lib/wayback/types";
import type { SnapshotInspection } from "@/lib/wayback/inspect";
import { describeClientError, fetchApiJson } from "@/lib/wayback/client-fetch";
import { formatCompareCitation } from "@/lib/wayback/citations";
import { computeLineDiff } from "@/lib/wayback/diff";
import { exportComparisonReport } from "@/lib/wayback/reports";
import { copyTextToClipboard } from "@/lib/wayback/clipboard";
import { BookmarkButton } from "@/components/ui/bookmark-button";
import { Button } from "@/components/ui/button";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { addRecentSearch } from "@/components/ui/recent-searches";
import { ShareButton } from "@/components/ui/share-button";
import { showToast } from "@/components/ui/toast";
import { getProvider } from "@/lib/wayback/providers";
import {
  formatDate,
  formatTime,
  formatYearMonth,
  getUrlValidationError,
  normalizeUrl,
} from "@/lib/wayback/utils";

type CompareMode = "split" | "wipe" | "overlay" | "diff";

interface CompareViewProps {
  url: string;
  initialYearA?: string;
  initialYearB?: string;
  initialProviderA?: string;
  initialProviderB?: string;
}

function captureKey(capture: Capture): string {
  return `${capture.provider}:${capture.timestamp}`;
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
  preferredProvider?: string,
): Capture | null {
  if (captures.length === 0) return null;
  if (rawParam && /^\d{14}$/.test(rawParam)) {
    if (preferredProvider) {
      const exactWithProvider = captures.find(
        (c) => c.timestamp === rawParam && c.provider === preferredProvider,
      );
      if (exactWithProvider) return exactWithProvider;
    }
    const exact = captures.find((c) => c.timestamp === rawParam);
    if (exact) return exact;

    const sameMonth = captures.filter(
      (c) => c.timestamp.slice(0, 6) === rawParam.slice(0, 6),
    );
    if (sameMonth.length > 0) {
      if (preferredProvider) {
        const matchProv = sameMonth.find((c) => c.provider === preferredProvider);
        if (matchProv) return matchProv;
      }
      const previewable = sameMonth.find((c) => getProvider(c.provider).supportsPreview);
      return previewable ?? sameMonth[0];
    }
  }

  let pool = captures;
  if (preferredProvider) {
    const providerPool = captures.filter((c) => c.provider === preferredProvider);
    if (providerPool.length > 0) {
      pool = providerPool;
    }
  } else {
    const previewPool = captures.filter((c) => getProvider(c.provider).supportsPreview);
    if (previewPool.length > 0) {
      pool = previewPool;
    }
  }

  return preferLast ? pool[pool.length - 1] : pool[0];
}

function sampleCapturesForSelect(
  captures: Capture[],
  active: Capture | null,
  maxOptions = 60,
): Capture[] {
  if (captures.length <= maxOptions) return captures;
  const selectedKeys = new Set<string>();
  const sampled: Capture[] = [];
  const step = (captures.length - 1) / (maxOptions - 1);
  for (let i = 0; i < maxOptions; i++) {
    const item = captures[Math.round(i * step)];
    const key = captureKey(item);
    if (!selectedKeys.has(key)) {
      selectedKeys.add(key);
      sampled.push(item);
    }
  }
  if (active && !selectedKeys.has(captureKey(active))) {
    sampled.push(active);
    sampled.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  }
  return sampled;
}

function formatTimeSpan(tsA?: string, tsB?: string): string | null {
  if (!tsA || !tsB || tsA.length < 8 || tsB.length < 8) return null;
  const dateA = Date.UTC(
    Number(tsA.slice(0, 4)),
    Number(tsA.slice(4, 6)) - 1,
    Number(tsA.slice(6, 8)),
  );
  const dateB = Date.UTC(
    Number(tsB.slice(0, 4)),
    Number(tsB.slice(4, 6)) - 1,
    Number(tsB.slice(6, 8)),
  );
  const diffDays = Math.round(Math.abs(dateB - dateA) / 86_400_000);
  if (diffDays === 0) return "Same day";
  if (diffDays < 30) return `${diffDays} ${diffDays === 1 ? "day" : "days"} apart`;
  const totalMonths = Math.round(diffDays / 30.4375);
  const yrs = Math.floor(totalMonths / 12);
  const mos = totalMonths % 12;
  if (yrs === 0) return `${mos} ${mos === 1 ? "month" : "months"} apart`;
  if (mos === 0) return `${yrs} ${yrs === 1 ? "year" : "years"} apart`;
  return `${yrs} ${yrs === 1 ? "year" : "years"}, ${mos} ${mos === 1 ? "month" : "months"} apart`;
}

export function CompareView({
  url,
  initialYearA,
  initialYearB,
  initialProviderA,
  initialProviderB,
}: CompareViewProps) {
  const [summary, setSummary] = useState<ArchiveSummary | null>(null);
  const [capturesA, setCapturesA] = useState<Capture[]>([]);
  const [capturesB, setCapturesB] = useState<Capture[]>([]);
  const [captureA, setCaptureA] = useState<Capture | null>(null);
  const [captureB, setCaptureB] = useState<Capture | null>(null);
  const [sourceFilterA, setSourceFilterA] = useState<string>("all");
  const [sourceFilterB, setSourceFilterB] = useState<string>("all");
  const [expandYearA, setExpandYearA] = useState(false);
  const [expandYearB, setExpandYearB] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [capturesLoading, setCapturesLoading] = useState(false);
  const [error, setError] = useState<"invalid" | "empty" | "unreachable" | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [capturesError, setCapturesError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [mode, setMode] = useState<CompareMode>("split");
  const [tallFrame, setTallFrame] = useState(false);
  const [dividerPos, setDividerPos] = useState(50);
  const [isDragging, setIsDragging] = useState(false);
  const [overlayOpacity, setOverlayOpacity] = useState(50);
  const [frameKeyA, setFrameKeyA] = useState(0);
  const [frameKeyB, setFrameKeyB] = useState(0);
  const [domainInput, setDomainInput] = useState(url);
  const [domainError, setDomainError] = useState<string | null>(null);

  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [diffReloadKey, setDiffReloadKey] = useState(0);
  const [inspectA, setInspectA] = useState<SnapshotInspection | null>(null);
  const [inspectB, setInspectB] = useState<SnapshotInspection | null>(null);
  const [onlyChanges, setOnlyChanges] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const router = useRouter();

  useEffect(() => {
    setDomainInput(url);
    setDomainError(null);
  }, [url]);

  useEffect(() => {
    setExpandYearA(false);
    setExpandYearB(false);
    setSourceFilterA("all");
    setSourceFilterB("all");
  }, [url, initialYearA, initialYearB]);

  const years = useMemo(() => summary?.years ?? [], [summary]);
  const yearA = resolveParamYear(initialYearA, years, years[0]);
  const yearB = resolveParamYear(
    initialYearB,
    years,
    years.length > 1 ? years[years.length - 1] : years[0],
  );

  const isMonthScopedA = Boolean(
    !expandYearA &&
      yearA &&
      initialYearA &&
      /^\d{14}$/.test(initialYearA) &&
      initialYearA.startsWith(yearA),
  );
  const isMonthScopedB = Boolean(
    !expandYearB &&
      yearB &&
      initialYearB &&
      /^\d{14}$/.test(initialYearB) &&
      initialYearB.startsWith(yearB),
  );

  useEffect(() => {
    const controller = new AbortController();
    setSummaryLoading(true);
    setError(null);
    setErrorMessage(null);
    setSummary(null);
    setCapturesA([]);
    setCapturesB([]);
    setCaptureA(null);
    setCaptureB(null);
    setCapturesError(null);

    async function loadSummary() {
      try {
        const data = await fetchApiJson<ArchiveSummary>(
          `/api/wayback/summary?url=${encodeURIComponent(url)}`,
          { signal: controller.signal },
        );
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
          const info = describeClientError(err, "The archive couldn't be reached.");
          if (info.kind === "invalid") {
            setError("invalid");
          } else if (info.kind === "empty") {
            setError("empty");
          } else {
            setError("unreachable");
            setErrorMessage(info.message);
          }
          setSummaryLoading(false);
        }
      }
    }

    loadSummary();
    return () => {
      controller.abort();
    };
  }, [url, reloadKey]);

  useEffect(() => {
    if (!summary || !yearA || !yearB) return;

    const controller = new AbortController();
    setCapturesLoading(true);
    setCapturesError(null);

    async function loadPair() {
      try {
        const rangeA = isMonthScopedA ? initialYearA!.slice(0, 6) : yearA!;
        const rangeB = isMonthScopedB ? initialYearB!.slice(0, 6) : yearB!;

        const dataA = await fetchApiJson<{ captures: Capture[] }>(
          `/api/wayback/captures?url=${encodeURIComponent(url)}&from=${rangeA}&to=${rangeA}`,
          { signal: controller.signal },
        );
        const dataB =
          rangeB === rangeA
            ? dataA
            : await fetchApiJson<{ captures: Capture[] }>(
                `/api/wayback/captures?url=${encodeURIComponent(url)}&from=${rangeB}&to=${rangeB}`,
                { signal: controller.signal },
              );
        if (controller.signal.aborted) return;

        const sameRange = rangeA === rangeB;
        setCapturesA(dataA.captures);
        setCapturesB(dataB.captures);
        setCaptureA(
          pickCapture(dataA.captures, initialYearA, false, initialProviderA),
        );
        setCaptureB(
          pickCapture(
            dataB.captures,
            initialYearB,
            sameRange && !initialYearB,
            initialProviderB,
          ),
        );
        setCapturesLoading(false);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setCapturesError(
            describeClientError(
              err,
              "Couldn't load one or both snapshots for comparison.",
            ).message,
          );
          setCapturesLoading(false);
        }
      }
    }

    loadPair();
    return () => {
      controller.abort();
    };
  }, [
    url,
    summary,
    yearA,
    yearB,
    initialYearA,
    initialYearB,
    initialProviderA,
    initialProviderB,
    isMonthScopedA,
    isMonthScopedB,
    reloadKey,
  ]);

  const sourcesA = useMemo(
    () => [...new Set(capturesA.map((c) => c.provider))],
    [capturesA],
  );
  const sourcesB = useMemo(
    () => [...new Set(capturesB.map((c) => c.provider))],
    [capturesB],
  );

  const visibleCapturesA = useMemo(() => {
    const base =
      sourceFilterA === "all"
        ? capturesA
        : capturesA.filter((c) => c.provider === sourceFilterA);
    return sampleCapturesForSelect(base, captureA);
  }, [capturesA, sourceFilterA, captureA]);

  const visibleCapturesB = useMemo(() => {
    const base =
      sourceFilterB === "all"
        ? capturesB
        : capturesB.filter((c) => c.provider === sourceFilterB);
    return sampleCapturesForSelect(base, captureB);
  }, [capturesB, sourceFilterB, captureB]);

  // Reset cached diff inspections whenever captures change
  useEffect(() => {
    setInspectA(null);
    setInspectB(null);
    setDiffError(null);
  }, [captureA?.timestamp, captureA?.provider, captureB?.timestamp, captureB?.provider, url]);

  // Load text inspections when Text diff tab is active
  useEffect(() => {
    if (mode !== "diff" || !captureA || !captureB) return;
    const provA = getProvider(captureA.provider ?? initialProviderA ?? "wayback");
    const provB = getProvider(captureB.provider ?? initialProviderB ?? "wayback");
    if (!provA.supportsPreview || !provB.supportsPreview) {
      setDiffError(
        "Text comparison requires two preview-capable archive sources. Switch to a Wayback Machine, Arquivo.pt, UKGWA, or Estonian Web Archive capture.",
      );
      return;
    }

    const controller = new AbortController();
    setDiffLoading(true);
    setDiffError(null);

    async function loadDiff() {
      try {
        const [dataA, dataB] = await Promise.all([
          fetchApiJson<SnapshotInspection>(
            `/api/wayback/inspect?url=${encodeURIComponent(url)}&timestamp=${captureA!.timestamp}&provider=${encodeURIComponent(provA.id)}`,
            { signal: controller.signal, timeoutMs: 25_000 },
          ),
          fetchApiJson<SnapshotInspection>(
            `/api/wayback/inspect?url=${encodeURIComponent(url)}&timestamp=${captureB!.timestamp}&provider=${encodeURIComponent(provB.id)}`,
            { signal: controller.signal, timeoutMs: 25_000 },
          ),
        ]);
        if (!controller.signal.aborted) {
          setInspectA(dataA);
          setInspectB(dataB);
          setDiffLoading(false);
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setDiffError(
            describeClientError(
              err,
              "Couldn't extract text from one or both snapshots.",
            ).message,
          );
          setDiffLoading(false);
        }
      }
    }

    loadDiff();
    return () => controller.abort();
  }, [mode, captureA, captureB, initialProviderA, initialProviderB, url, diffReloadKey]);

  const diffLines = useMemo(() => {
    if (!inspectA || !inspectB) return [];
    const linesA = [
      ...inspectA.headings.map((h) => h.text),
      ...inspectA.paragraphs,
    ];
    const linesB = [
      ...inspectB.headings.map((h) => h.text),
      ...inspectB.paragraphs,
    ];
    return computeLineDiff(linesA, linesB);
  }, [inspectA, inspectB]);

  const visibleDiffLines = useMemo(
    () => (onlyChanges ? diffLines.filter((d) => d.kind !== "same") : diffLines),
    [diffLines, onlyChanges],
  );

  const navigateCompare = useCallback(
    (nextA: string, nextB: string, nextPa?: string, nextPb?: string) => {
      const qs = new URLSearchParams({
        url,
        a: nextA,
        b: nextB,
      });
      const resolvedPa = nextPa ?? captureA?.provider ?? initialProviderA;
      const resolvedPb = nextPb ?? captureB?.provider ?? initialProviderB;
      if (resolvedPa) {
        qs.set("pa", resolvedPa);
        qs.set("provider", resolvedPa);
      }
      if (resolvedPb) {
        qs.set("pb", resolvedPb);
      }
      router.push(`/compare?${qs.toString()}`);
    },
    [captureA?.provider, captureB?.provider, initialProviderA, initialProviderB, router, url],
  );

  const stepYearB = useCallback(
    (delta: number) => {
      if (!yearA || !yearB) return;
      const index = years.indexOf(Number(yearB));
      const next = years[index + delta];
      if (next !== undefined) {
        navigateCompare(
          captureA?.timestamp ?? yearA,
          String(next),
          captureA?.provider,
          undefined,
        );
      }
    },
    [captureA?.provider, captureA?.timestamp, navigateCompare, yearA, yearB, years],
  );

  const swapSnapshots = useCallback(() => {
    const nextA = captureB?.timestamp ?? yearB;
    const nextB = captureA?.timestamp ?? yearA;
    if (nextA && nextB) {
      navigateCompare(nextA, nextB, captureB?.provider, captureA?.provider);
    }
  }, [
    captureA?.provider,
    captureA?.timestamp,
    captureB?.provider,
    captureB?.timestamp,
    navigateCompare,
    yearA,
    yearB,
  ]);

  useEffect(() => {
    function handleCompareShortcuts(event: globalThis.KeyboardEvent) {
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

      const key = event.key.toLowerCase();
      if (key === "m") {
        event.preventDefault();
        setMode((prev) =>
          prev === "split"
            ? "wipe"
            : prev === "wipe"
              ? "overlay"
              : prev === "overlay"
                ? "diff"
                : "split",
        );
      } else if (key === "x") {
        event.preventDefault();
        swapSnapshots();
      } else if (event.key === "[") {
        event.preventDefault();
        stepYearB(-1);
      } else if (event.key === "]") {
        event.preventDefault();
        stepYearB(1);
      }
    }

    window.addEventListener("keydown", handleCompareShortcuts);
    return () => window.removeEventListener("keydown", handleCompareShortcuts);
  }, [stepYearB, swapSnapshots]);

  const updateDivider = useCallback((clientX: number) => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pos = ((clientX - rect.left) / rect.width) * 100;
    setDividerPos(Math.max(10, Math.min(90, pos)));
  }, []);

  function handleHandlePointerDown(event: React.PointerEvent) {
    if (mode !== "split" && mode !== "wipe") return;
    event.preventDefault();
    event.stopPropagation();
    draggingRef.current = true;
    setIsDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
    updateDivider(event.clientX);
  }

  function handleHandlePointerMove(event: React.PointerEvent) {
    if (!draggingRef.current || (mode !== "split" && mode !== "wipe")) return;
    updateDivider(event.clientX);
  }

  function handleHandlePointerUp() {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDragging(false);
  }

  function handleDividerKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setDividerPos((p) => Math.max(10, p - 4));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setDividerPos((p) => Math.min(90, p + 4));
    }
  }

  function handleDomainSwitch(event: FormEvent) {
    event.preventDefault();
    const validation = getUrlValidationError(domainInput);
    if (validation) {
      setDomainError(validation);
      return;
    }
    const normalized = normalizeUrl(domainInput);
    addRecentSearch(normalized);
    router.push(`/compare?url=${encodeURIComponent(normalized)}`);
  }

  function applyYearSpanPreset(gapYears: number) {
    if (years.length < 2) return;
    const latest = years[years.length - 1];
    const targetA = latest - gapYears;
    const closestA = years.reduce((best, y) =>
      Math.abs(y - targetA) < Math.abs(best - targetA) ? y : best,
    );
    navigateCompare(String(closestA), String(latest));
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
          No connected archives appear to hold a snapshot for this address.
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
          {capturesError ?? errorMessage ?? "The archive couldn't be reached."}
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

  const providerA = getProvider(captureA?.provider ?? initialProviderA ?? "wayback");
  const providerB = getProvider(captureB?.provider ?? initialProviderB ?? "wayback");
  const urlA = captureA ? providerA.replayUrl(captureA.timestamp, url) : "#";
  const urlB = captureB ? providerB.replayUrl(captureB.timestamp, url) : "#";

  const shareParams = new URLSearchParams({ url });
  if (captureA?.timestamp ?? yearA) {
    shareParams.set("a", captureA?.timestamp ?? yearA!);
  }
  if (captureB?.timestamp ?? yearB) {
    shareParams.set("b", captureB?.timestamp ?? yearB!);
  }
  shareParams.set("pa", providerA.id);
  shareParams.set("pb", providerB.id);
  shareParams.set("provider", providerA.id);
  const compareSharePath = `/compare?${shareParams.toString()}`;
  const timeSpan = formatTimeSpan(captureA?.timestamp, captureB?.timestamp);
  const frameHeightClass = tallFrame ? "h-[78vh]" : "h-[50vh] sm:h-[60vh]";

  const sameCaptureSelected = Boolean(
    captureA &&
      captureB &&
      captureA.timestamp === captureB.timestamp &&
      providerA.id === providerB.id,
  );

  const addedCount = diffLines.filter((d) => d.kind === "added").length;
  const removedCount = diffLines.filter((d) => d.kind === "removed").length;

  function renderUnsupportedFrame(
    sideLabel: "A" | "B",
    capture: Capture,
    prov: ReturnType<typeof getProvider>,
    externalUrl: string,
    allSideCaptures: Capture[],
    onSelectAlternative: (alt: Capture) => void,
  ) {
    const previewAlt = allSideCaptures.find(
      (c) => getProvider(c.provider).supportsPreview,
    );
    return (
      <div
        className={`flex flex-col items-center justify-center gap-3 bg-card px-6 text-center ${frameHeightClass}`}
      >
        <p className="font-serif text-lg text-ink">
          Snapshot {sideLabel}: Preview unavailable inline
        </p>
        <p className="max-w-xs text-xs leading-relaxed text-ink-muted">
          {prov.name} either restricts embedded framing or indexes metadata
          without inline playback.
        </p>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-4 text-xs">
          {prov.id !== "commoncrawl" && (
            <a
              href={externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="u-link font-medium text-sienna-deep"
            >
              Open in {prov.name} ↗
            </a>
          )}
          <a
            href={`https://web.archive.org/web/${capture.timestamp}/${url}`}
            target="_blank"
            rel="noopener noreferrer"
            className="u-link text-ink-muted hover:text-ink"
          >
            Check Wayback ↗
          </a>
          {previewAlt && (
            <button
              type="button"
              onClick={() => onSelectAlternative(previewAlt)}
              className="u-link text-sienna-deep"
            >
              Switch to {getProvider(previewAlt.provider).name}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-warmline/60 pb-5">
        <form onSubmit={handleDomainSwitch} noValidate className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="compare-domain" className="text-xs font-medium tracking-wide text-ink-faint uppercase">
            Site
          </label>
          <input
            id="compare-domain"
            type="text"
            value={domainInput}
            onChange={(e) => {
              setDomainInput(e.target.value);
              if (domainError) setDomainError(null);
            }}
            placeholder="example.com"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="w-56 rounded-lg border border-warmline bg-card px-3 py-1.5 text-sm text-ink placeholder:text-ink-faint focus:border-sienna focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg border border-warmline bg-transparent px-3.5 py-1.5 text-xs font-medium text-ink transition hover:border-ink-faint hover:bg-sand/40"
          >
            Switch
          </button>
          {domainError && (
            <span role="alert" className="text-xs text-rose">
              {domainError}
            </span>
          )}
        </form>

        <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
          {years.length > 1 && (
            <>
              <span className="text-ink-faint">Presets</span>
              <button
                type="button"
                onClick={() =>
                  navigateCompare(String(years[0]), String(years[years.length - 1]))
                }
                className="u-link hover:text-ink"
              >
                Earliest vs Latest
              </button>
              {years[years.length - 1] - years[0] >= 8 && (
                <button
                  type="button"
                  onClick={() => applyYearSpanPreset(10)}
                  className="u-link hover:text-ink"
                >
                  10-year gap
                </button>
              )}
              {years[years.length - 1] - years[0] >= 4 && (
                <button
                  type="button"
                  onClick={() => applyYearSpanPreset(5)}
                  className="u-link hover:text-ink"
                >
                  5-year gap
                </button>
              )}
              {years[years.length - 1] - years[0] >= 1 && (
                <button
                  type="button"
                  onClick={() => applyYearSpanPreset(1)}
                  className="u-link hover:text-ink"
                >
                  1-year gap
                </button>
              )}
            </>
          )}
          <Link href={`/archive/${url}`} className="u-link text-sienna-deep">
            Full timeline →
          </Link>
          <Link href={`/coverage/${url}`} className="u-link text-ink-muted hover:text-ink">
            Coverage &amp; live diff →
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {(years.length > 0 || capturesA.length > 0 || capturesB.length > 0) && yearA && yearB && (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="compare-year-a" className="text-xs text-ink-faint uppercase">
              A
            </label>
            <select
              id="compare-year-a"
              value={yearA}
              disabled={years.length <= 1}
              onChange={(e) =>
                navigateCompare(
                  e.target.value,
                  captureB?.timestamp ?? yearB,
                  sourceFilterA === "all" ? undefined : sourceFilterA,
                  captureB?.provider,
                )
              }
              className="rounded-lg border border-warmline bg-card px-2.5 py-1.5 text-sm text-ink shadow-whisper focus:border-sienna focus:outline-none disabled:opacity-60"
            >
              {years.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>

            {sourcesA.length > 1 && (
              <select
                aria-label="Source for Snapshot A"
                value={sourceFilterA}
                onChange={(e) => {
                  const nextSrc = e.target.value;
                  setSourceFilterA(nextSrc);
                  if (nextSrc !== "all") {
                    const match = capturesA.find((c) => c.provider === nextSrc);
                    if (match) setCaptureA(match);
                  }
                }}
                className="max-w-36 rounded-lg border border-warmline bg-card px-2 py-1.5 text-xs text-ink-muted shadow-whisper focus:border-sienna focus:outline-none"
              >
                <option value="all">All sources ({sourcesA.length})</option>
                {sourcesA.map((id) => (
                  <option key={id} value={id}>
                    {getProvider(id).name}
                  </option>
                ))}
              </select>
            )}

            {visibleCapturesA.length > 1 && captureA && (
              <select
                aria-label="Capture A timestamp"
                value={captureKey(captureA)}
                onChange={(e) => {
                  const found = visibleCapturesA.find(
                    (c) => captureKey(c) === e.target.value,
                  );
                  if (found) setCaptureA(found);
                }}
                className="max-w-44 rounded-lg border border-warmline bg-card px-2 py-1.5 text-xs text-ink-muted shadow-whisper focus:border-sienna focus:outline-none"
              >
                {visibleCapturesA.map((c) => (
                  <option key={captureKey(c)} value={captureKey(c)}>
                    {formatDate(c.timestamp)} · {formatTime(c.timestamp).replace(" UTC", "")}
                  </option>
                ))}
              </select>
            )}

            {isMonthScopedA && (
              <button
                type="button"
                onClick={() => setExpandYearA(true)}
                className="u-link text-[11px] text-ink-faint hover:text-ink"
                title={`Load all captures from ${yearA}`}
              >
                All {yearA}
              </button>
            )}

            <button
              type="button"
              onClick={swapSnapshots}
              title="Swap Snapshot A and Snapshot B (X)"
              aria-label="Swap Snapshot A and Snapshot B"
              className="rounded-lg border border-warmline bg-transparent px-2.5 py-1.5 text-xs text-ink-muted transition hover:border-ink-faint hover:text-ink"
            >
              ⇄ Swap
            </button>

            <label htmlFor="compare-year-b" className="text-xs text-ink-faint uppercase">
              B
            </label>
            <select
              id="compare-year-b"
              value={yearB}
              disabled={years.length <= 1}
              onChange={(e) =>
                navigateCompare(
                  captureA?.timestamp ?? yearA,
                  e.target.value,
                  captureA?.provider,
                  sourceFilterB === "all" ? undefined : sourceFilterB,
                )
              }
              className="rounded-lg border border-warmline bg-card px-2.5 py-1.5 text-sm text-ink shadow-whisper focus:border-sienna focus:outline-none disabled:opacity-60"
            >
              {years.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>

            {sourcesB.length > 1 && (
              <select
                aria-label="Source for Snapshot B"
                value={sourceFilterB}
                onChange={(e) => {
                  const nextSrc = e.target.value;
                  setSourceFilterB(nextSrc);
                  if (nextSrc !== "all") {
                    const list = capturesB.filter((c) => c.provider === nextSrc);
                    const match = list[list.length - 1];
                    if (match) setCaptureB(match);
                  }
                }}
                className="max-w-36 rounded-lg border border-warmline bg-card px-2 py-1.5 text-xs text-ink-muted shadow-whisper focus:border-sienna focus:outline-none"
              >
                <option value="all">All sources ({sourcesB.length})</option>
                {sourcesB.map((id) => (
                  <option key={id} value={id}>
                    {getProvider(id).name}
                  </option>
                ))}
              </select>
            )}

            {visibleCapturesB.length > 1 && captureB && (
              <select
                aria-label="Capture B timestamp"
                value={captureKey(captureB)}
                onChange={(e) => {
                  const found = visibleCapturesB.find(
                    (c) => captureKey(c) === e.target.value,
                  );
                  if (found) setCaptureB(found);
                }}
                className="max-w-44 rounded-lg border border-warmline bg-card px-2 py-1.5 text-xs text-ink-muted shadow-whisper focus:border-sienna focus:outline-none"
              >
                {visibleCapturesB.map((c) => (
                  <option key={captureKey(c)} value={captureKey(c)}>
                    {formatDate(c.timestamp)} · {formatTime(c.timestamp).replace(" UTC", "")}
                  </option>
                ))}
              </select>
            )}

            {isMonthScopedB && (
              <button
                type="button"
                onClick={() => setExpandYearB(true)}
                className="u-link text-[11px] text-ink-faint hover:text-ink"
                title={`Load all captures from ${yearB}`}
              >
                All {yearB}
              </button>
            )}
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
        {(captureA?.timestamp ?? yearA) && (captureB?.timestamp ?? yearB) && (
          <BookmarkButton
            kind="compare"
            url={url}
            timestampA={captureA?.timestamp ?? yearA!}
            timestampB={captureB?.timestamp ?? yearB!}
            provider={providerA.id}
          />
        )}
        <ShareButton
          path={compareSharePath}
          description={`Direct link to compare ${url} (${yearA ?? "A"} vs ${yearB ?? "B"}).`}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          className="inline-flex items-center gap-1 rounded-lg border border-warmline bg-parchment p-1"
          role="tablist"
          aria-label="Comparison view mode"
        >
          {(
            [
              { id: "split", label: "Side by side" },
              { id: "wipe", label: "Wipe curtain" },
              { id: "overlay", label: "Onion skin" },
              { id: "diff", label: "Text diff" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={mode === item.id}
              onClick={() => setMode(item.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                mode === item.id
                  ? "bg-card text-ink shadow-whisper"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {mode === "overlay" && (
          <div className="flex items-center gap-3">
            <label htmlFor="onion-opacity" className="text-xs text-ink-muted">
              Snapshot B opacity
            </label>
            <input
              id="onion-opacity"
              type="range"
              min={0}
              max={100}
              value={overlayOpacity}
              onChange={(e) => setOverlayOpacity(Number(e.target.value))}
              className="w-36 accent-sienna"
            />
            <span className="w-9 text-right text-xs text-ink tabular-nums">
              {overlayOpacity}%
            </span>
          </div>
        )}

        {mode === "diff" && inspectA && inspectB && (
          <button
            type="button"
            aria-pressed={onlyChanges}
            onClick={() => setOnlyChanges((prev) => !prev)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              onlyChanges
                ? "border-sienna bg-sienna-soft/70 text-sienna-deep"
                : "border-warmline bg-transparent text-ink-muted hover:text-ink"
            }`}
          >
            {onlyChanges ? "Showing changes only" : "Show changes only"}
          </button>
        )}

        <div className="flex flex-wrap items-center gap-4 text-sm">
          {mode !== "diff" && (
            <button
              type="button"
              onClick={() => setTallFrame((prev) => !prev)}
              className="u-link text-xs text-ink-muted hover:text-ink"
            >
              {tallFrame ? "Standard height" : "Taller frames"}
            </button>
          )}
          {captureA && captureB && (
            <>
              <button
                type="button"
                onClick={() =>
                  exportComparisonReport({
                    url,
                    timestampA: captureA.timestamp,
                    timestampB: captureB.timestamp,
                    providerIdA: providerA.id,
                    providerIdB: providerB.id,
                    inspectA,
                    inspectB,
                    diffLines,
                    format: "markdown",
                  })
                }
                className="u-link text-xs whitespace-nowrap text-ink-muted hover:text-ink"
              >
                Export report (.md)
              </button>
              <button
                type="button"
                onClick={async () => {
                  const citation = formatCompareCitation(
                    {
                      url,
                      timestampA: captureA.timestamp,
                      timestampB: captureB.timestamp,
                      providerIdA: providerA.id,
                      providerIdB: providerB.id,
                    },
                    "APA",
                  );
                  const ok = await copyTextToClipboard(citation);
                  showToast(
                    ok
                      ? { title: "Copied!", detail: "Comparison citation copied (APA)." }
                      : { title: "Clipboard unavailable", detail: "Copy URL from Share menu." },
                  );
                }}
                className="u-link text-xs whitespace-nowrap text-ink-muted hover:text-ink"
              >
                Cite APA
              </button>
            </>
          )}
          {captureA && (
            <Link
              href={`/snapshot/${url}/${captureA.timestamp}?provider=${encodeURIComponent(providerA.id)}`}
              className="u-link text-sienna-deep"
            >
              Open A ↗
            </Link>
          )}
          {captureB && (
            <Link
              href={`/snapshot/${url}/${captureB.timestamp}?provider=${encodeURIComponent(providerB.id)}`}
              className="u-link text-sienna-deep"
            >
              Open B ↗
            </Link>
          )}
        </div>
      </div>

      {sameCaptureSelected && (
        <p role="status" className="text-xs text-ink-muted">
          Snapshot A and Snapshot B currently point to the exact same capture. Pick another year, timestamp, or archive source above to compare two different moments.
        </p>
      )}

      {mode === "diff" ? (
        <div className="rounded-xl border border-warmline/70 bg-card p-6 shadow-whisper sm:p-8">
          {diffLoading ? (
            <div className="py-12">
              <LoadingIndicator label="Comparing archived page copy…" />
            </div>
          ) : diffError ? (
            <div role="alert" className="flex flex-col items-center gap-3 py-12 text-center">
              <p className="max-w-md text-sm text-ink-muted">{diffError}</p>
              <button
                type="button"
                onClick={() => setDiffReloadKey((k) => k + 1)}
                className="u-link text-xs text-sienna-deep"
              >
                Retry text comparison
              </button>
            </div>
          ) : inspectA && inspectB ? (
            <div className="flex flex-col gap-6">
              <div className="grid gap-6 border-b border-warmline/60 pb-6 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-medium tracking-[0.15em] text-ink-faint uppercase">
                    Snapshot A · {formatDate(inspectA.timestamp)} · {providerA.name}
                  </p>
                  <p className="mt-1.5 font-serif text-xl text-ink">
                    {inspectA.title}
                  </p>
                  <p className="mt-1 text-xs text-ink-muted tabular-nums">
                    {inspectA.wordCount.toLocaleString()} words · {inspectA.headings.length} headings
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium tracking-[0.15em] text-ink-faint uppercase">
                    Snapshot B · {formatDate(inspectB.timestamp)} · {providerB.name}
                  </p>
                  <p className="mt-1.5 font-serif text-xl text-ink">
                    {inspectB.title}
                  </p>
                  <p className="mt-1 text-xs text-ink-muted tabular-nums">
                    {inspectB.wordCount.toLocaleString()} words · {inspectB.headings.length} headings
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-ink-muted tabular-nums">
                <span>
                  Summary: <strong className="font-medium text-sienna-deep">+{addedCount} added</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="font-medium text-rose">−{removedCount} removed</strong>
                </span>
              </div>

              {visibleDiffLines.length === 0 ? (
                <p className="py-8 text-center text-sm text-ink-muted">
                  No textual differences found between extracted page blocks.
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {visibleDiffLines.map((line, index) => (
                    <li
                      key={index}
                      className={`flex items-start gap-3 rounded-lg px-4 py-2.5 text-sm leading-relaxed ${
                        line.kind === "added"
                          ? "bg-sienna-soft/55 text-ink"
                          : line.kind === "removed"
                            ? "bg-rose/10 text-ink"
                            : "bg-linen/60 text-ink-muted"
                      }`}
                    >
                      <span
                        className={`w-16 shrink-0 pt-0.5 text-[11px] font-medium ${
                          line.kind === "added"
                            ? "text-sienna-deep"
                            : line.kind === "removed"
                              ? "text-rose"
                              : "text-ink-faint"
                        }`}
                      >
                        {line.kind === "added"
                          ? "+ Added"
                          : line.kind === "removed"
                            ? "− Removed"
                            : "Unchanged"}
                      </span>
                      <span className="min-w-0 flex-1">{line.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>
      ) : mode === "split" ? (
        <div
          ref={containerRef}
          className="relative overflow-hidden rounded-xl border border-warmline/60 shadow-whisper"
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
              <div className="flex items-center justify-between gap-2 border-b border-warmline/40 bg-card px-5 py-3">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="text-xs font-medium tracking-[0.15em] text-ink-faint uppercase">
                    Snapshot A
                  </span>
                  <span className="truncate text-xs text-ink-faint">
                    {providerA.name}
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-sm text-ink tabular-nums">
                    {captureA ? formatDate(captureA.timestamp) : yearA}
                  </span>
                  {captureA && providerA.supportsPreview && (
                    <>
                      <button
                        type="button"
                        onClick={() => setFrameKeyA((k) => k + 1)}
                        className="u-link text-[11px] text-ink-muted hover:text-ink"
                        title="Reload Snapshot A frame"
                      >
                        Reload
                      </button>
                      <a
                        href={urlA}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="u-link text-[11px] text-sienna-deep"
                        title={`Open Snapshot A in ${providerA.name}`}
                      >
                        Replay ↗
                      </a>
                    </>
                  )}
                </div>
              </div>
              {captureA ? (
                providerA.supportsPreview ? (
                  <iframe
                    key={`a-${captureA.timestamp}-${providerA.id}-${frameKeyA}`}
                    src={urlA}
                    title={`Snapshot A — ${url} ${formatDate(captureA.timestamp)}`}
                    className={`w-full border-0 bg-white ${frameHeightClass}`}
                    style={{ pointerEvents: isDragging ? "none" : "auto" }}
                    sandbox="allow-scripts allow-same-origin allow-forms"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  renderUnsupportedFrame("A", captureA, providerA, urlA, capturesA, (alt) => {
                    setSourceFilterA("all");
                    setCaptureA(alt);
                  })
                )
              ) : (
                <div className={`flex items-center justify-center bg-card px-4 text-center text-sm text-ink-muted ${frameHeightClass}`}>
                  No capture found for {yearA}.
                </div>
              )}
            </div>

            <div className="flex min-w-0 flex-col">
              <div className="flex items-center justify-between gap-2 border-b border-warmline/40 bg-card px-5 py-3">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="text-xs font-medium tracking-[0.15em] text-ink-faint uppercase">
                    Snapshot B
                  </span>
                  <span className="truncate text-xs text-ink-faint">
                    {providerB.name}
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-sm text-ink tabular-nums">
                    {captureB ? formatDate(captureB.timestamp) : yearB}
                  </span>
                  {captureB && providerB.supportsPreview && (
                    <>
                      <button
                        type="button"
                        onClick={() => setFrameKeyB((k) => k + 1)}
                        className="u-link text-[11px] text-ink-muted hover:text-ink"
                        title="Reload Snapshot B frame"
                      >
                        Reload
                      </button>
                      <a
                        href={urlB}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="u-link text-[11px] text-sienna-deep"
                        title={`Open Snapshot B in ${providerB.name}`}
                      >
                        Replay ↗
                      </a>
                    </>
                  )}
                </div>
              </div>
              {captureB ? (
                providerB.supportsPreview ? (
                  <iframe
                    key={`b-${captureB.timestamp}-${providerB.id}-${frameKeyB}`}
                    src={urlB}
                    title={`Snapshot B — ${url} ${formatDate(captureB.timestamp)}`}
                    className={`w-full border-0 bg-white ${frameHeightClass}`}
                    style={{ pointerEvents: isDragging ? "none" : "auto" }}
                    sandbox="allow-scripts allow-same-origin allow-forms"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  renderUnsupportedFrame("B", captureB, providerB, urlB, capturesB, (alt) => {
                    setSourceFilterB("all");
                    setCaptureB(alt);
                  })
                )
              ) : (
                <div className={`flex items-center justify-center bg-card px-4 text-center text-sm text-ink-muted ${frameHeightClass}`}>
                  No capture found for {yearB}.
                </div>
              )}
            </div>
          </div>

          <div
            className="compare-divider absolute inset-y-0 z-10 hidden w-6 -translate-x-1/2 cursor-col-resize touch-none select-none sm:flex sm:items-center sm:justify-center"
            style={{ left: `${dividerPos}%` }}
            role="separator"
            aria-orientation="vertical"
            aria-label="Comparison divider — drag or press left and right arrow keys"
            aria-valuenow={Math.round(dividerPos)}
            aria-valuemin={10}
            aria-valuemax={90}
            tabIndex={0}
            onPointerDown={handleHandlePointerDown}
            onPointerMove={handleHandlePointerMove}
            onPointerUp={handleHandlePointerUp}
            onPointerCancel={handleHandlePointerUp}
            onKeyDown={handleDividerKeyDown}
          >
            <span aria-hidden="true" className="h-full w-0.5 bg-sienna" />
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
      ) : (
        <div
          ref={containerRef}
          className="relative overflow-hidden rounded-xl border border-warmline/60 bg-card shadow-whisper"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warmline/60 bg-card px-5 py-3 text-xs">
            <span className="text-ink-muted tabular-nums">
              {mode === "wipe" ? "Left · " : ""}A: {captureA ? formatDate(captureA.timestamp) : yearA} ({providerA.name})
            </span>
            <span className="text-ink-muted tabular-nums">
              {mode === "wipe" ? "Right · " : ""}B: {captureB ? formatDate(captureB.timestamp) : yearB} ({providerB.name})
            </span>
          </div>

          <div className={`relative w-full bg-white ${tallFrame ? "h-[78vh]" : "h-[60vh]"}`}>
            {captureA && providerA.supportsPreview ? (
              <iframe
                key={`wipe-a-${captureA.timestamp}-${providerA.id}-${frameKeyA}`}
                src={urlA}
                title={`Snapshot A — ${url} ${formatDate(captureA.timestamp)}`}
                className="absolute inset-0 h-full w-full border-0 bg-white"
                style={{
                  pointerEvents:
                    isDragging || mode === "overlay" ? "none" : "auto",
                }}
                sandbox="allow-scripts allow-same-origin allow-forms"
                referrerPolicy="no-referrer"
              />
            ) : captureA ? (
              <div className="absolute inset-0 flex items-center justify-center bg-card">
                {renderUnsupportedFrame("A", captureA, providerA, urlA, capturesA, (alt) => {
                  setSourceFilterA("all");
                  setCaptureA(alt);
                })}
              </div>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-card text-sm text-ink-muted">
                Snapshot A preview unavailable.
              </div>
            )}

            {captureB && providerB.supportsPreview ? (
              <iframe
                key={`wipe-b-${captureB.timestamp}-${providerB.id}-${frameKeyB}`}
                src={urlB}
                title={`Snapshot B — ${url} ${formatDate(captureB.timestamp)}`}
                className="absolute inset-0 h-full w-full border-0 bg-white"
                style={{
                  pointerEvents: isDragging ? "none" : "auto",
                  ...(mode === "wipe"
                    ? { clipPath: `inset(0 0 0 ${dividerPos}%)` }
                    : { opacity: overlayOpacity / 100 }),
                }}
                sandbox="allow-scripts allow-same-origin allow-forms"
                referrerPolicy="no-referrer"
              />
            ) : captureB ? (
              <div
                className="absolute inset-0 flex items-center justify-center bg-card"
                style={
                  mode === "wipe"
                    ? { clipPath: `inset(0 0 0 ${dividerPos}%)` }
                    : { opacity: overlayOpacity / 100 }
                }
              >
                {renderUnsupportedFrame("B", captureB, providerB, urlB, capturesB, (alt) => {
                  setSourceFilterB("all");
                  setCaptureB(alt);
                })}
              </div>
            ) : null}

            {mode === "wipe" && (
              <div
                className="compare-divider absolute inset-y-0 z-10 flex w-6 -translate-x-1/2 cursor-col-resize touch-none items-center justify-center select-none"
                style={{ left: `${dividerPos}%` }}
                role="separator"
                aria-orientation="vertical"
                aria-label="Wipe curtain divider — drag or press left and right arrow keys"
                aria-valuenow={Math.round(dividerPos)}
                aria-valuemin={10}
                aria-valuemax={90}
                tabIndex={0}
                onPointerDown={handleHandlePointerDown}
                onPointerMove={handleHandlePointerMove}
                onPointerUp={handleHandlePointerUp}
                onPointerCancel={handleHandlePointerUp}
                onKeyDown={handleDividerKeyDown}
              >
                <span aria-hidden="true" className="h-full w-0.5 bg-sienna" />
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
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-10 gap-y-2 text-sm text-ink-muted">
        <div className="flex flex-wrap gap-x-10 gap-y-2">
          {captureA && (
            <span>
              A — {formatDate(captureA.timestamp)} · {formatTime(captureA.timestamp)} ·{" "}
              {formatYearMonth(captureA.timestamp.slice(0, 6))} · {providerA.name}
            </span>
          )}
          {captureB && (
            <span>
              B — {formatDate(captureB.timestamp)} · {formatTime(captureB.timestamp)} ·{" "}
              {formatYearMonth(captureB.timestamp.slice(0, 6))} · {providerB.name}
            </span>
          )}
        </div>
        {timeSpan && (
          <span className="text-xs font-medium text-sienna-deep tabular-nums">
            {timeSpan}
          </span>
        )}
      </div>
    </div>
  );
}
