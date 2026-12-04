"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { CoverageReport, ProviderCoverageItem } from "@/app/api/wayback/coverage/route";
import type { LiveCheckOutcome } from "@/lib/wayback/live-guard";
import type { SnapshotInspection } from "@/lib/wayback/inspect";
import { describeClientError, fetchApiJson } from "@/lib/wayback/client-fetch";
import { exportCoverageDossierMarkdown } from "@/lib/wayback/reports";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { addRecentSearch } from "@/components/ui/recent-searches";
import { ShareButton } from "@/components/ui/share-button";
import { StateBlock } from "@/components/ui/state-block";
import { StructuralDiffPanel } from "./structural-diff-panel";
import {
  formatDate,
  getUrlValidationError,
  normalizeUrl,
  triggerFileDownload,
} from "@/lib/wayback/utils";

interface CoverageViewProps {
  url: string;
}

type ProviderFilter = "all" | "indexed" | "preview" | "none";

const QUICK_SITES = [
  "gov.uk",
  "nasa.gov",
  "arquivo.pt",
  "wikipedia.org",
  "unt.edu",
];

function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function exportCoverageReport(report: CoverageReport, format: "json" | "csv") {
  const safeName = report.url.replace(/[^a-z0-9.-]/gi, "_");
  if (format === "json") {
    triggerFileDownload(
      JSON.stringify(report, null, 2),
      "application/json",
      `${safeName}-archive-coverage.json`,
    );
    return;
  }
  const header =
    "provider_id,provider_name,country,status,supports_preview,capture_count,first_capture,last_capture,years";
  const rows = report.providers.map((p) =>
    [
      p.id,
      p.name,
      p.country,
      p.status,
      p.supportsPreview ? "yes" : "no",
      p.captureCount,
      p.firstCapture ?? "",
      p.lastCapture ?? "",
      p.years.join(" "),
    ]
      .map(sanitizeCsvCell)
      .join(","),
  );
  triggerFileDownload(
    [header, ...rows].join("\n"),
    "text/csv;charset=utf-8",
    `${safeName}-archive-coverage.csv`,
  );
}

function formatYearSpan(item: ProviderCoverageItem): string {
  if (!item.firstCapture || !item.lastCapture) return "—";
  const y1 = item.firstCapture.slice(0, 4);
  const y2 = item.lastCapture.slice(0, 4);
  return y1 === y2 ? y1 : `${y1} – ${y2}`;
}

export function CoverageView({ url }: CoverageViewProps) {
  const router = useRouter();
  const [domainInput, setDomainInput] = useState(url);
  const [domainError, setDomainError] = useState<string | null>(null);

  const [coverage, setCoverage] = useState<CoverageReport | null>(null);
  const [coverageLoading, setCoverageLoading] = useState(true);
  const [coverageError, setCoverageError] = useState<"invalid" | "unreachable" | null>(null);
  const [coverageErrorMessage, setCoverageErrorMessage] = useState<string | null>(null);
  const [filter, setFilter] = useState<ProviderFilter>("all");
  const [reloadKey, setReloadKey] = useState(0);

  const [live, setLive] = useState<LiveCheckOutcome | null>(null);
  const [liveLoading, setLiveLoading] = useState(true);

  const [baselineKey, setBaselineKey] = useState<string>("");
  const [archivedInspect, setArchivedInspect] = useState<SnapshotInspection | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);

  useEffect(() => {
    setDomainInput(url);
    setDomainError(null);
    setFilter("all");
    setBaselineKey("");
    setArchivedInspect(null);
    setDiffError(null);
  }, [url]);

  useEffect(() => {
    const controller = new AbortController();
    setCoverageLoading(true);
    setCoverageError(null);
    setCoverageErrorMessage(null);
    setCoverage(null);

    async function loadCoverage() {
      try {
        const data = await fetchApiJson<CoverageReport>(
          `/api/wayback/coverage?url=${encodeURIComponent(url)}`,
          { signal: controller.signal, timeoutMs: 28_000 },
        );
        if (!controller.signal.aborted) {
          setCoverage(data);
          setCoverageLoading(false);
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          const info = describeClientError(
            err,
            "Couldn't check archive coverage right now.",
          );
          if (info.kind === "invalid") {
            setCoverageError("invalid");
          } else {
            setCoverageError("unreachable");
            setCoverageErrorMessage(info.message);
          }
          setCoverageLoading(false);
        }
      }
    }

    loadCoverage();
    return () => controller.abort();
  }, [url, reloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    setLiveLoading(true);
    setLive(null);

    async function loadLive() {
      try {
        const data = await fetchApiJson<LiveCheckOutcome>(
          `/api/wayback/live-inspect?url=${encodeURIComponent(url)}`,
          { signal: controller.signal, timeoutMs: 18_000 },
        );
        if (!controller.signal.aborted) {
          setLive(data);
          setLiveLoading(false);
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          const info = describeClientError(err, "Live website check timed out.");
          setLive({
            status: "unreachable",
            httpStatus: null,
            finalUrl: null,
            latencyMs: null,
            message: info.message,
          });
          setLiveLoading(false);
        }
      }
    }

    loadLive();
    return () => controller.abort();
  }, [url, reloadKey]);

  const previewBaselineOptions = useMemo(() => {
    if (!coverage) return [];
    const options: {
      key: string;
      label: string;
      provider: string;
      providerName: string;
      timestamp: string;
    }[] = [];
    const seen = new Set<string>();
    for (const p of coverage.providers) {
      if (!p.supportsPreview || p.status !== "indexed") continue;
      for (const sample of p.sampleCaptures) {
        const key = `${p.id}:${sample.timestamp}`;
        if (seen.has(key)) continue;
        seen.add(key);
        options.push({
          key,
          provider: p.id,
          providerName: p.name,
          timestamp: sample.timestamp,
          label: `${formatDate(sample.timestamp)} · ${p.name}`,
        });
      }
    }
    return options.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [coverage]);

  useEffect(() => {
    if (previewBaselineOptions.length === 0) {
      setBaselineKey("");
      return;
    }
    if (!baselineKey || !previewBaselineOptions.some((o) => o.key === baselineKey)) {
      setBaselineKey(previewBaselineOptions[0].key);
    }
  }, [previewBaselineOptions, baselineKey]);

  const selectedBaseline = useMemo(
    () => previewBaselineOptions.find((o) => o.key === baselineKey) ?? null,
    [previewBaselineOptions, baselineKey],
  );

  useEffect(() => {
    if (!selectedBaseline || !live || live.status !== "live") {
      setArchivedInspect(null);
      setDiffError(null);
      setDiffLoading(false);
      return;
    }

    const controller = new AbortController();
    setDiffLoading(true);
    setDiffError(null);

    async function loadArchivedInspection() {
      try {
        const data = await fetchApiJson<SnapshotInspection>(
          `/api/wayback/inspect?url=${encodeURIComponent(url)}&timestamp=${selectedBaseline!.timestamp}&provider=${encodeURIComponent(selectedBaseline!.provider)}`,
          { signal: controller.signal, timeoutMs: 25_000 },
        );
        if (!controller.signal.aborted) {
          setArchivedInspect(data);
          setDiffLoading(false);
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setDiffError(
            describeClientError(
              err,
              "Could not extract readable HTML from this archived snapshot.",
            ).message,
          );
          setArchivedInspect(null);
          setDiffLoading(false);
        }
      }
    }

    loadArchivedInspection();
    return () => controller.abort();
  }, [url, selectedBaseline, live]);

  const visibleProviders = useMemo(() => {
    if (!coverage) return [];
    if (filter === "indexed") {
      return coverage.providers.filter((p) => p.status === "indexed");
    }
    if (filter === "preview") {
      return coverage.providers.filter(
        (p) => p.status === "indexed" && p.supportsPreview,
      );
    }
    if (filter === "none") {
      return coverage.providers.filter((p) => p.status !== "indexed");
    }
    return coverage.providers;
  }, [coverage, filter]);

  function handleDomainSwitch(event: FormEvent) {
    event.preventDefault();
    const validation = getUrlValidationError(domainInput);
    if (validation) {
      setDomainError(validation);
      return;
    }
    const normalized = normalizeUrl(domainInput);
    addRecentSearch(normalized);
    router.push(`/coverage/${normalized}`);
  }

  if (coverageError === "invalid") {
    return (
      <StateBlock
        title="That doesn't look like a valid website address."
        actionLabel="Return to Explore"
        actionHref="/"
      >
        Enter a public domain name such as nasa.gov or gov.uk.
      </StateBlock>
    );
  }

  if (coverageError === "unreachable") {
    return (
      <StateBlock
        title={coverageErrorMessage ?? "Couldn't check archive coverage right now."}
        actionLabel="Retry"
        onAction={() => setReloadKey((k) => k + 1)}
      >
        Please pause a moment if indexes are busy, then retry.
      </StateBlock>
    );
  }

  const waybackEntry = coverage?.providers.find(
    (p) => p.id === "wayback" && p.status === "indexed" && p.firstCapture,
  );

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-warmline/60 pb-6">
        <div className="flex flex-col gap-3">
          <form onSubmit={handleDomainSwitch} noValidate className="flex flex-wrap items-center gap-2.5">
            <label
              htmlFor="coverage-domain"
              className="text-xs font-medium tracking-wide text-ink-faint uppercase"
            >
              Address
            </label>
            <input
              id="coverage-domain"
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
              className="w-60 rounded-lg border border-warmline bg-card px-3 py-1.5 text-sm text-ink placeholder:text-ink-faint focus:border-sienna focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-sienna-deep px-4 py-1.5 text-xs font-medium whitespace-nowrap text-card transition hover:bg-sienna-ink shrink-0"
            >
              Inspect
            </button>
            {domainError && (
              <span role="alert" className="text-xs text-rose">
                {domainError}
              </span>
            )}
          </form>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-faint">
            <span>Examples</span>
            {QUICK_SITES.map((site) => (
              <Link
                key={site}
                href={`/coverage/${site}`}
                className={`u-link whitespace-nowrap ${
                  site === url ? "font-medium text-sienna-deep" : "text-ink-muted hover:text-ink"
                }`}
              >
                {site}
              </Link>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <Link href={`/archive/${url}`} className="u-link whitespace-nowrap text-sienna-deep">
            Full timeline →
          </Link>
          <Link
            href={`/compare?url=${encodeURIComponent(url)}`}
            className="u-link whitespace-nowrap text-ink-muted hover:text-ink"
          >
            Compare snapshots →
          </Link>
          {coverage && (
            <>
              <button
                type="button"
                onClick={() =>
                  exportCoverageDossierMarkdown({
                    coverage,
                    live,
                    archivedInspect,
                    baselineTimestamp: selectedBaseline?.timestamp ?? null,
                    baselineProviderName: selectedBaseline?.providerName ?? null,
                  })
                }
                className="u-link whitespace-nowrap text-sienna-deep"
              >
                Export dossier (.md)
              </button>
              <button
                type="button"
                onClick={() => exportCoverageReport(coverage, "csv")}
                className="u-link whitespace-nowrap text-ink-muted hover:text-ink"
              >
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => exportCoverageReport(coverage, "json")}
                className="u-link whitespace-nowrap text-ink-muted hover:text-ink"
              >
                Export JSON
              </button>
            </>
          )}
          <ShareButton
            path={`/coverage/${url}`}
            description={`Cross-archive coverage and live comparison for ${url}.`}
          />
        </div>
      </div>

      {coverageLoading ? (
        <div className="flex flex-col items-center gap-4 py-16">
          <LoadingIndicator label="Querying 12 live web archive indexes…" />
          <p className="text-sm text-ink-faint">
            Checking holdings and live status for {url}
          </p>
        </div>
      ) : coverage ? (
        <>
          <dl className="grid gap-6 border-b border-warmline/60 pb-8 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-xs tracking-wide text-ink-faint uppercase">
                Sources holding copies
              </dt>
              <dd className="mt-1.5 font-serif text-2xl text-ink tabular-nums">
                {coverage.archivesWithCaptures} of {coverage.totalArchivesChecked}
              </dd>
              <p className="mt-1 text-xs text-ink-muted tabular-nums">
                {coverage.previewableArchivesWithCaptures} support inline replay
              </p>
            </div>
            <div>
              <dt className="text-xs tracking-wide text-ink-faint uppercase">
                Preserved span
              </dt>
              <dd className="mt-1.5 font-serif text-2xl text-ink tabular-nums">
                {coverage.combinedFirstCapture && coverage.combinedLastCapture
                  ? `${coverage.combinedFirstCapture.slice(0, 4)} – ${coverage.combinedLastCapture.slice(0, 4)}`
                  : "None"}
              </dd>
              <p className="mt-1 text-xs text-ink-muted tabular-nums">
                {coverage.combinedYears.length} archived{" "}
                {coverage.combinedYears.length === 1 ? "year" : "years"}
              </p>
            </div>
            <div>
              <dt className="text-xs tracking-wide text-ink-faint uppercase">
                Indexed daily captures
              </dt>
              <dd className="mt-1.5 font-serif text-2xl text-ink tabular-nums">
                {coverage.combinedTotalCaptures.toLocaleString()}
              </dd>
              <p className="mt-1 text-xs text-ink-muted">
                Deduplicated across active indexes
              </p>
            </div>
            <div>
              <dt className="text-xs tracking-wide text-ink-faint uppercase">
                Live website today
              </dt>
              <dd className="mt-1.5 font-serif text-2xl text-ink tabular-nums">
                {liveLoading
                  ? "Checking…"
                  : live?.status === "live"
                    ? `Online (${live.httpStatus})`
                    : live?.status === "offline"
                      ? `HTTP ${live.httpStatus ?? "Error"}`
                      : live?.status === "non-html"
                        ? "Non-HTML"
                        : "Unreachable"}
              </dd>
              <p className="mt-1 text-xs text-ink-muted tabular-nums">
                {liveLoading
                  ? "Inspecting live document"
                  : live?.status === "live"
                    ? `${live.inspection.wordCount.toLocaleString()} words · ${live.latencyMs} ms`
                    : live?.message ?? "No live copy available"}
              </p>
            </div>
          </dl>

          <section aria-labelledby="coverage-matrix-heading" className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2
                  id="coverage-matrix-heading"
                  className="font-serif text-2xl text-ink sm:text-3xl"
                >
                  Cross-archive holdings
                </h2>
                <p className="mt-1 text-sm text-ink-muted">
                  Direct capture availability across all connected public web archive indexes.
                </p>
              </div>

              <div
                className="inline-flex items-center gap-1 rounded-lg border border-warmline bg-parchment p-1"
                role="tablist"
                aria-label="Filter archive holdings"
              >
                {(
                  [
                    { id: "all", label: `All (${coverage.providers.length})` },
                    {
                      id: "indexed",
                      label: `Has captures (${coverage.archivesWithCaptures})`,
                    },
                    {
                      id: "preview",
                      label: `Inline replay (${coverage.previewableArchivesWithCaptures})`,
                    },
                    {
                      id: "none",
                      label: `No captures (${coverage.providers.length - coverage.archivesWithCaptures})`,
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={filter === item.id}
                    onClick={() => setFilter(item.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors shrink-0 tabular-nums ${
                      filter === item.id
                        ? "bg-card text-ink shadow-whisper"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {visibleProviders.length === 0 ? (
              <p className="rounded-xl border border-warmline/60 bg-card p-8 text-center text-sm text-ink-muted">
                No archive sources match this filter for {url}.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-warmline/70 bg-card shadow-whisper">
                <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-warmline/60 text-xs tracking-wide text-ink-faint uppercase">
                      <th className="px-5 py-3.5 font-medium">Archive source</th>
                      <th className="px-4 py-3.5 font-medium">Status</th>
                      <th className="px-4 py-3.5 font-medium text-right">Captures</th>
                      <th className="px-4 py-3.5 font-medium">Span</th>
                      <th className="px-4 py-3.5 font-medium">Playback</th>
                      <th className="px-5 py-3.5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-warmline/40">
                    {visibleProviders.map((item) => {
                      const canCompareWithWayback =
                        waybackEntry &&
                        item.id !== "wayback" &&
                        item.status === "indexed" &&
                        item.lastCapture;
                      return (
                        <tr
                          key={item.id}
                          className="transition-colors hover:bg-parchment/45"
                        >
                          <td className="px-5 py-4 align-top">
                            <p className="font-medium text-ink">{item.name}</p>
                            <p className="mt-0.5 text-xs text-ink-faint">
                              {item.country}
                            </p>
                          </td>
                          <td className="px-4 py-4 align-top whitespace-nowrap">
                            {item.status === "indexed" ? (
                              <span className="text-xs font-medium text-sienna-deep">
                                Indexed
                              </span>
                            ) : item.status === "none" ? (
                              <span className="text-xs text-ink-muted">
                                No captures
                              </span>
                            ) : (
                              <span className="text-xs text-rose">
                                Unavailable
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-4 text-right align-top text-ink tabular-nums">
                            {item.captureCount > 0
                              ? item.captureCount.toLocaleString()
                              : "0"}
                          </td>
                          <td className="px-4 py-4 align-top whitespace-nowrap text-ink-muted tabular-nums">
                            {formatYearSpan(item)}
                          </td>
                          <td className="px-4 py-4 align-top whitespace-nowrap text-xs text-ink-muted">
                            {item.supportsPreview
                              ? "Inline reader & frame"
                              : "Index & external link"}
                          </td>
                          <td className="px-5 py-4 text-right align-top">
                            {item.status === "indexed" && item.firstCapture ? (
                              <div className="flex flex-wrap items-center justify-end gap-3 text-xs">
                                <Link
                                  href={`/snapshot/${url}/${item.firstCapture}?provider=${encodeURIComponent(item.id)}`}
                                  className="u-link whitespace-nowrap text-ink-muted hover:text-ink"
                                >
                                  Earliest ({item.firstCapture.slice(0, 4)})
                                </Link>
                                {item.lastCapture &&
                                  item.lastCapture !== item.firstCapture && (
                                    <Link
                                      href={`/snapshot/${url}/${item.lastCapture}?provider=${encodeURIComponent(item.id)}`}
                                      className="u-link whitespace-nowrap text-sienna-deep"
                                    >
                                      Latest ({item.lastCapture.slice(0, 4)})
                                    </Link>
                                  )}
                                {canCompareWithWayback && (
                                  <Link
                                    href={`/compare?url=${encodeURIComponent(url)}&a=${waybackEntry.firstCapture!}&b=${item.lastCapture!}&pa=wayback&pb=${encodeURIComponent(item.id)}&provider=wayback`}
                                    className="u-link whitespace-nowrap text-sienna-deep"
                                  >
                                    Compare
                                  </Link>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-ink-faint">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section
            aria-labelledby="live-drift-heading"
            className="flex flex-col gap-5 border-t border-warmline/60 pt-10"
          >
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2
                  id="live-drift-heading"
                  className="font-serif text-2xl text-ink sm:text-3xl"
                >
                  Visual structural diff · archive vs. live web
                </h2>
                <p className="mt-1 text-sm text-ink-muted">
                  Highlights DOM landmarks, heading hierarchy shifts, link drift, and copy changes between the most recent archived snapshot and today&apos;s live page.
                </p>
              </div>

              {previewBaselineOptions.length > 0 && live?.status === "live" && (
                <div className="flex flex-wrap items-center gap-3">
                  <label
                    htmlFor="coverage-baseline-select"
                    className="text-xs text-ink-faint"
                  >
                    Archived snapshot
                  </label>
                  <select
                    id="coverage-baseline-select"
                    value={baselineKey}
                    onChange={(e) => setBaselineKey(e.target.value)}
                    className="max-w-xs rounded-lg border border-warmline bg-card px-3 py-1.5 text-xs text-ink shadow-whisper focus:border-sienna focus:outline-none"
                  >
                    {previewBaselineOptions.map((opt, index) => (
                      <option key={opt.key} value={opt.key}>
                        {index === 0 ? `Most recent · ${opt.label}` : opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-warmline/70 bg-card p-6 shadow-whisper sm:p-8">
              {liveLoading ? (
                <div className="py-10">
                  <LoadingIndicator label={`Checking live ${url}…`} />
                </div>
              ) : !live || live.status !== "live" ? (
                <div className="flex flex-col gap-3 py-4">
                  <p className="font-serif text-xl text-ink">
                    Live website unavailable ({live?.message ?? "No live response"})
                  </p>
                  <p className="max-w-2xl text-sm leading-relaxed text-ink-muted">
                    When a live address stops responding or returns an error, preserved snapshots become the sole surviving record.
                  </p>
                  {coverage.combinedLastCapture && (
                    <div className="mt-2 flex flex-wrap gap-4 text-sm">
                      <Link
                        href={`/snapshot/${url}/${coverage.combinedLastCapture}`}
                        className="u-link text-sienna-deep"
                      >
                        Read most recent archived snapshot ({formatDate(coverage.combinedLastCapture)}) →
                      </Link>
                    </div>
                  )}
                </div>
              ) : diffLoading ? (
                <div className="py-10">
                  <LoadingIndicator label="Analyzing structural differences against archived HTML…" />
                </div>
              ) : diffError ? (
                <p className="py-4 text-sm text-ink-muted">{diffError}</p>
              ) : archivedInspect && selectedBaseline ? (
                <StructuralDiffPanel
                  url={url}
                  archived={archivedInspect}
                  live={live.inspection}
                  liveFinalUrl={live.finalUrl}
                  liveHttpStatus={live.httpStatus}
                  liveLatencyMs={live.latencyMs}
                  baselineTimestamp={selectedBaseline.timestamp}
                  baselineProviderId={selectedBaseline.provider}
                  baselineProviderName={selectedBaseline.providerName}
                />
              ) : (
                <p className="text-sm text-ink-muted">
                  Select an inline-replay capture source above to run a visual structural comparison.
                </p>
              )}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
