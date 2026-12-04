"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ARCHIVE_DIRECTORY,
  type ArchiveCategory,
  type ArchiveDirectoryEntry,
  type ArchiveIntegration,
  type ArchiveRegion,
} from "@/lib/wayback/directory";

type RegionFilter = "all" | ArchiveRegion;
type StatusFilter = "all" | "live" | ArchiveIntegration;
type CategoryFilter = "all" | ArchiveCategory;

const REGION_OPTIONS: { id: RegionFilter; label: string }[] = [
  { id: "all", label: "All regions" },
  { id: "Global & Independent", label: "Global" },
  { id: "Europe", label: "Europe" },
  { id: "North America", label: "North America" },
  { id: "Asia-Pacific", label: "Asia-Pacific" },
  { id: "Middle East, Africa & Latin America", label: "MEA & LatAm" },
];

const CATEGORY_OPTIONS: ArchiveCategory[] = [
  "National & Government",
  "University & Research",
  "Digital Library & Heritage",
  "On-Demand & Community",
  "Compliance & Datasets",
];

const INTEGRATION_LABELS: Record<ArchiveIntegration, string> = {
  "live-preview": "Live search & preview",
  "live-index": "Live index",
  "external-portal": "External archive portal",
};

function getHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function SourcesDirectory() {
  const [query, setQuery] = useState("");
  const [region, setRegion] = useState<RegionFilter>("all");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [country, setCountry] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const stats = useMemo(() => {
    const liveCount = ARCHIVE_DIRECTORY.filter(
      (e) => e.integration !== "external-portal",
    ).length;
    const previewCount = ARCHIVE_DIRECTORY.filter(
      (e) => e.integration === "live-preview",
    ).length;
    const countriesList = Array.from(
      new Set(ARCHIVE_DIRECTORY.map((e) => e.country)),
    ).sort((a, b) => a.localeCompare(b));
    return {
      total: ARCHIVE_DIRECTORY.length,
      liveCount,
      previewCount,
      countriesCount: countriesList.length,
      countriesList,
    };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ARCHIVE_DIRECTORY.filter((entry) => {
      if (region !== "all" && entry.region !== region) return false;
      if (category !== "all" && entry.category !== category) return false;
      if (country !== "all" && entry.country !== country) return false;
      if (statusFilter === "live" && entry.integration === "external-portal") {
        return false;
      }
      if (
        statusFilter !== "all" &&
        statusFilter !== "live" &&
        entry.integration !== statusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        entry.institution.toLowerCase().includes(q) ||
        entry.country.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.scope.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q) ||
        entry.websiteUrl.toLowerCase().includes(q)
      );
    });
  }, [query, region, category, country, statusFilter]);

  const hasActiveFilters =
    query.trim() !== "" ||
    region !== "all" ||
    category !== "all" ||
    country !== "all" ||
    statusFilter !== "all";

  function resetFilters() {
    setQuery("");
    setRegion("all");
    setCategory("all");
    setCountry("all");
    setStatusFilter("all");
  }

  return (
    <div className="flex flex-col gap-10">
      <dl className="flex flex-wrap gap-x-10 gap-y-4 border-y border-warmline/60 py-6">
        <div>
          <dt className="text-xs tracking-wide text-ink-faint uppercase">
            Archives cataloged
          </dt>
          <dd className="mt-1 font-serif text-2xl text-ink tabular-nums">
            {stats.total}
          </dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-ink-faint uppercase">
            Live in ArchiveLens
          </dt>
          <dd className="mt-1 font-serif text-2xl text-sienna-deep tabular-nums">
            {stats.liveCount}
          </dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-ink-faint uppercase">
            Inline replay supported
          </dt>
          <dd className="mt-1 font-serif text-2xl text-ink tabular-nums">
            {stats.previewCount}
          </dd>
        </div>
        <div>
          <dt className="text-xs tracking-wide text-ink-faint uppercase">
            Countries &amp; jurisdictions
          </dt>
          <dd className="mt-1 font-serif text-2xl text-ink tabular-nums">
            {stats.countriesCount}
          </dd>
        </div>
      </dl>

      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-md">
            <label htmlFor="sources-search" className="sr-only">
              Filter archive sources
            </label>
            <input
              id="sources-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by archive, country, institution, or domain…"
              className="w-full rounded-lg border border-warmline bg-card px-4 py-2 text-sm text-ink placeholder:text-ink-faint shadow-whisper focus:border-sienna focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="sources-category" className="text-xs text-ink-faint">
                Type
              </label>
              <select
                id="sources-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as CategoryFilter)}
                className="rounded-lg border border-warmline bg-card px-3 py-2 text-xs text-ink shadow-whisper focus:border-sienna focus:outline-none"
              >
                <option value="all">All types</option>
                {CATEGORY_OPTIONS.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="sources-country" className="text-xs text-ink-faint">
                Jurisdiction
              </label>
              <select
                id="sources-country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="max-w-[11rem] rounded-lg border border-warmline bg-card px-3 py-2 text-xs text-ink shadow-whisper focus:border-sienna focus:outline-none"
              >
                <option value="all">All ({stats.countriesCount})</option>
                {stats.countriesList.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="sources-status" className="text-xs text-ink-faint">
                Access
              </label>
              <select
                id="sources-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                className="rounded-lg border border-warmline bg-card px-3 py-2 text-xs text-ink shadow-whisper focus:border-sienna focus:outline-none"
              >
                <option value="all">All sources ({stats.total})</option>
                <option value="live">Queried live in ArchiveLens ({stats.liveCount})</option>
                <option value="live-preview">Inline replay ({stats.previewCount})</option>
                <option value="live-index">Live index only</option>
                <option value="external-portal">External portals</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="inline-flex w-fit max-w-full flex-wrap items-center gap-1 rounded-lg border border-warmline bg-parchment p-1"
            role="group"
            aria-label="Filter by region"
          >
            {REGION_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={region === opt.id}
                onClick={() => setRegion(opt.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  region === opt.id
                    ? "bg-card text-ink shadow-whisper"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 text-xs text-ink-faint tabular-nums">
            <span>
              Showing {filtered.length} of {stats.total} archive sites
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="u-link text-sienna-deep"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-warmline/60 bg-card px-6 py-16 text-center shadow-whisper">
          <p className="font-serif text-xl text-ink">
            No web archives matched that filter.
          </p>
          <p className="mt-2 text-sm text-ink-muted">
            Try clearing your search term or selecting all regions and types.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="u-link mt-5 text-sm text-sienna-deep"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <ul className="grid gap-5 md:grid-cols-2" aria-label="Web archive directory">
          {filtered.map((entry: ArchiveDirectoryEntry) => {
            const isLive = entry.integration !== "external-portal";
            return (
              <li
                key={entry.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-warmline/65 bg-card p-6 shadow-whisper transition-colors hover:border-warmline"
              >
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-serif text-xl text-ink">
                      <a
                        href={entry.websiteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="u-link text-ink hover:text-sienna-deep"
                      >
                        {entry.name}
                      </a>
                    </h2>
                    <span
                      className={`text-[11px] font-medium whitespace-nowrap ${
                        entry.integration === "live-preview"
                          ? "text-sienna-deep"
                          : isLive
                            ? "text-ink"
                            : "text-ink-faint"
                      }`}
                    >
                      {INTEGRATION_LABELS[entry.integration]}
                    </span>
                  </div>

                  <p className="text-xs text-ink-faint">
                    {entry.institution} · {entry.country} · {entry.category}
                    {entry.founded ? (
                      <span className="tabular-nums"> · Est. {entry.founded}</span>
                    ) : null}
                  </p>

                  <p className="text-sm leading-relaxed text-ink-muted">
                    {entry.description}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-warmline/40 pt-3.5 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <a
                      href={entry.websiteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="u-link font-medium text-sienna-deep"
                    >
                      {getHostname(entry.websiteUrl)} ↗
                    </a>
                    <span className="text-ink-faint">{entry.scope}</span>
                  </div>

                  {entry.exampleDomain && (
                    <Link
                      href={`/archive/${entry.exampleDomain}`}
                      className="u-link whitespace-nowrap text-ink-muted hover:text-ink"
                    >
                      Try {entry.exampleDomain} →
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
