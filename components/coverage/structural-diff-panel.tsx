"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { computeLineDiff } from "@/lib/wayback/diff";
import type {
  ExtractedHeading,
  ExtractedLink,
  SnapshotInspection,
  SnapshotStructure,
} from "@/lib/wayback/inspect";
import { getProvider } from "@/lib/wayback/providers";
import { formatDate } from "@/lib/wayback/utils";

interface StructuralDiffPanelProps {
  url: string;
  archived: SnapshotInspection;
  live: SnapshotInspection;
  liveFinalUrl: string;
  liveHttpStatus: number;
  liveLatencyMs: number | null;
  baselineTimestamp: string;
  baselineProviderId: string;
  baselineProviderName: string;
}

type DiffTab = "structure" | "links" | "copy" | "frames";
type LinkFilter = "all" | "added" | "removed" | "same";

interface MetricRow {
  id: string;
  label: string;
  category: "Landmark" | "Element";
  archivedCount: number;
  liveCount: number;
}

function normalizeLinkHref(href: string): string {
  try {
    const parsed = new URL(href);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const path = parsed.pathname.replace(/\/+$/, "") || "/";
    return `${host}${path}${parsed.search}`;
  } catch {
    return href.toLowerCase();
  }
}

function buildMetricRows(
  archived: SnapshotInspection,
  live: SnapshotInspection,
): MetricRow[] {
  const archStruct: SnapshotStructure | undefined = archived.structure;
  const liveStruct: SnapshotStructure | undefined = live.structure;

  if (!archStruct || !liveStruct) {
    return [
      {
        id: "headings",
        label: "Headings (H1–H3)",
        category: "Element",
        archivedCount: archived.headings.length,
        liveCount: live.headings.length,
      },
      {
        id: "links",
        label: "Links extracted",
        category: "Element",
        archivedCount: archived.links.length,
        liveCount: live.links.length,
      },
      {
        id: "paragraphs",
        label: "Content blocks",
        category: "Element",
        archivedCount: archived.paragraphs.length,
        liveCount: live.paragraphs.length,
      },
    ];
  }

  const rows: MetricRow[] = [];

  for (const l of archStruct.landmarks) {
    const liveLandmark = liveStruct.landmarks.find((item) => item.tag === l.tag);
    rows.push({
      id: `landmark-${l.tag}`,
      label: `${l.label} (<${l.tag}>)`,
      category: "Landmark",
      archivedCount: l.count,
      liveCount: liveLandmark?.count ?? 0,
    });
  }

  const elementSpecs: {
    id: keyof SnapshotStructure["metrics"];
    label: string;
  }[] = [
    { id: "h1", label: "Primary headings (<h1>)" },
    { id: "h2", label: "Section headings (<h2>)" },
    { id: "h3", label: "Subheadings (<h3>)" },
    { id: "links", label: "Total links (<a>)" },
    { id: "images", label: "Images (<img>)" },
    { id: "lists", label: "Lists (<ul> / <ol>)" },
    { id: "tables", label: "Tables (<table>)" },
    { id: "stylesheets", label: "Stylesheets" },
    { id: "scripts", label: "Scripts (<script>)" },
  ];

  for (const spec of elementSpecs) {
    rows.push({
      id: `metric-${spec.id}`,
      label: spec.label,
      category: "Element",
      archivedCount: archStruct.metrics[spec.id],
      liveCount: liveStruct.metrics[spec.id],
    });
  }

  return rows;
}

function formatDeltaLabel(archivedVal: number, liveVal: number): {
  text: string;
  tone: "added" | "removed" | "same";
} {
  const delta = liveVal - archivedVal;
  if (delta > 0) return { text: `+${delta.toLocaleString()} live`, tone: "added" };
  if (delta < 0) return { text: `${delta.toLocaleString()} removed`, tone: "removed" };
  return { text: "Unchanged", tone: "same" };
}

function formatWordDeltaPct(archivedWords: number, liveWords: number): string {
  if (archivedWords === 0 && liveWords === 0) return "0%";
  if (archivedWords === 0) return "+100%";
  const pct = Math.round(((liveWords - archivedWords) / archivedWords) * 100);
  if (pct > 0) return `+${pct}%`;
  return `${pct}%`;
}

export function StructuralDiffPanel({
  url,
  archived,
  live,
  liveFinalUrl,
  liveHttpStatus,
  liveLatencyMs,
  baselineTimestamp,
  baselineProviderId,
  baselineProviderName,
}: StructuralDiffPanelProps) {
  const [tab, setTab] = useState<DiffTab>("structure");
  const [onlyMetricChanges, setOnlyMetricChanges] = useState(false);
  const [onlyHeadingChanges, setOnlyHeadingChanges] = useState(false);
  const [linkFilter, setLinkFilter] = useState<LinkFilter>("all");
  const [onlyCopyChanges, setOnlyCopyChanges] = useState(true);
  const [frameKey, setFrameKey] = useState(0);

  const metricRows = useMemo(
    () => buildMetricRows(archived, live),
    [archived, live],
  );

  const visibleMetricRows = useMemo(() => {
    const nonEmpty = metricRows.filter(
      (r) => r.archivedCount > 0 || r.liveCount > 0,
    );
    const base = nonEmpty.length > 0 ? nonEmpty : metricRows;
    return onlyMetricChanges
      ? base.filter((r) => r.archivedCount !== r.liveCount)
      : base;
  }, [metricRows, onlyMetricChanges]);

  const maxMetricValue = useMemo(
    () =>
      Math.max(
        1,
        ...visibleMetricRows.map((r) => Math.max(r.archivedCount, r.liveCount)),
      ),
    [visibleMetricRows],
  );

  const headingDiff = useMemo(() => {
    const liveTexts = new Set(live.headings.map((h) => h.text.toLowerCase()));
    const archTexts = new Set(archived.headings.map((h) => h.text.toLowerCase()));

    const archivedNodes = archived.headings.map((h) => ({
      ...h,
      status: liveTexts.has(h.text.toLowerCase())
        ? ("same" as const)
        : ("removed" as const),
    }));
    const liveNodes = live.headings.map((h) => ({
      ...h,
      status: archTexts.has(h.text.toLowerCase())
        ? ("same" as const)
        : ("added" as const),
    }));

    const removedCount = archivedNodes.filter((n) => n.status === "removed").length;
    const addedCount = liveNodes.filter((n) => n.status === "added").length;
    const matchedCount = archivedNodes.filter((n) => n.status === "same").length;

    return {
      archivedNodes,
      liveNodes,
      removedCount,
      addedCount,
      matchedCount,
    };
  }, [archived.headings, live.headings]);

  const visibleArchivedHeadings = useMemo(
    () =>
      onlyHeadingChanges
        ? headingDiff.archivedNodes.filter((n) => n.status !== "same")
        : headingDiff.archivedNodes,
    [headingDiff.archivedNodes, onlyHeadingChanges],
  );

  const visibleLiveHeadings = useMemo(
    () =>
      onlyHeadingChanges
        ? headingDiff.liveNodes.filter((n) => n.status !== "same")
        : headingDiff.liveNodes,
    [headingDiff.liveNodes, onlyHeadingChanges],
  );

  const linkDiff = useMemo(() => {
    const archByKey = new Map<string, ExtractedLink>();
    for (const l of archived.links) {
      const k = normalizeLinkHref(l.href);
      if (!archByKey.has(k)) archByKey.set(k, l);
    }

    const liveByKey = new Map<string, ExtractedLink>();
    for (const l of live.links) {
      const k = normalizeLinkHref(l.href);
      if (!liveByKey.has(k)) liveByKey.set(k, l);
    }

    const items: {
      key: string;
      status: "added" | "removed" | "same";
      text: string;
      href: string;
    }[] = [];

    for (const [k, l] of liveByKey.entries()) {
      items.push({
        key: `live-${k}`,
        status: archByKey.has(k) ? "same" : "added",
        text: l.text,
        href: l.href,
      });
    }
    for (const [k, l] of archByKey.entries()) {
      if (!liveByKey.has(k)) {
        items.push({
          key: `arch-${k}`,
          status: "removed",
          text: l.text,
          href: l.href,
        });
      }
    }

    const order: Record<"added" | "removed" | "same", number> = {
      added: 0,
      removed: 1,
      same: 2,
    };
    items.sort((a, b) => order[a.status] - order[b.status]);

    return {
      items,
      addedCount: items.filter((i) => i.status === "added").length,
      removedCount: items.filter((i) => i.status === "removed").length,
      sameCount: items.filter((i) => i.status === "same").length,
    };
  }, [archived.links, live.links]);

  const visibleLinks = useMemo(
    () =>
      linkFilter === "all"
        ? linkDiff.items
        : linkDiff.items.filter((i) => i.status === linkFilter),
    [linkDiff.items, linkFilter],
  );

  const copyDiffLines = useMemo(() => {
    const linesA = [
      ...archived.headings.map((h) => h.text),
      ...archived.paragraphs,
    ];
    const linesB = [
      ...live.headings.map((h) => h.text),
      ...live.paragraphs,
    ];
    return computeLineDiff(linesA, linesB);
  }, [archived, live]);

  const visibleCopyLines = useMemo(
    () =>
      onlyCopyChanges
        ? copyDiffLines.filter((d) => d.kind !== "same")
        : copyDiffLines,
    [copyDiffLines, onlyCopyChanges],
  );

  const titleChanged =
    archived.title.trim().toLowerCase() !== live.title.trim().toLowerCase();
  const descriptionChanged =
    archived.description.trim().toLowerCase() !==
    live.description.trim().toLowerCase();
  const changedMetricCount = metricRows.filter(
    (r) => r.archivedCount !== r.liveCount,
  ).length;

  const provider = getProvider(baselineProviderId);
  const replayUrl = provider.replayUrl(baselineTimestamp, url);

  function renderHeadingTreeItem(
    node: ExtractedHeading & { status: "same" | "added" | "removed" },
    index: number,
  ) {
    const indentClass =
      node.level === 1 ? "ml-0" : node.level === 2 ? "ml-4" : "ml-8";
    const surfaceClass =
      node.status === "added"
        ? "border-sienna/40 bg-sienna-soft/55 text-ink"
        : node.status === "removed"
          ? "border-rose/35 bg-rose/10 text-ink"
          : "border-warmline/50 bg-linen/60 text-ink-muted";
    const statusLabel =
      node.status === "added"
        ? "+ Added"
        : node.status === "removed"
          ? "− Removed"
          : "Matched";
    const statusColor =
      node.status === "added"
        ? "text-sienna-deep"
        : node.status === "removed"
          ? "text-rose"
          : "text-ink-faint";

    return (
      <li
        key={`${node.level}-${index}-${node.text}`}
        className={`flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2 text-xs ${indentClass} ${surfaceClass}`}
      >
        <div className="min-w-0 flex-1">
          <span className="mr-2 font-mono text-[10px] text-ink-faint uppercase">
            H{node.level}
          </span>
          <span
            className={
              node.status === "removed" ? "line-through decoration-rose/60" : ""
            }
          >
            {node.text}
          </span>
        </div>
        <span className={`shrink-0 text-[11px] font-medium whitespace-nowrap ${statusColor}`}>
          {statusLabel}
        </span>
      </li>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 border-b border-warmline/60 pb-6 sm:grid-cols-2">
        <div>
          <p className="text-xs font-medium tracking-[0.15em] text-ink-faint uppercase">
            Archived snapshot · {formatDate(baselineTimestamp)} · {baselineProviderName}
          </p>
          <p className="mt-1.5 font-serif text-xl text-ink">{archived.title}</p>
          {archived.description && (
            <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-ink-muted">
              {archived.description}
            </p>
          )}
          <p className="mt-2 text-xs text-ink-muted tabular-nums">
            {archived.wordCount.toLocaleString()} words · {archived.headings.length} headings ·{" "}
            {archived.links.length} links
            {archived.lang ? ` · lang: ${archived.lang}` : ""}
          </p>
        </div>

        <div>
          <p className="text-xs font-medium tracking-[0.15em] text-ink-faint uppercase">
            Live website today · HTTP {liveHttpStatus}
            {liveLatencyMs !== null ? ` · ${liveLatencyMs} ms` : ""}
          </p>
          <p className="mt-1.5 font-serif text-xl text-ink">{live.title}</p>
          {live.description && (
            <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-ink-muted">
              {live.description}
            </p>
          )}
          <p className="mt-2 text-xs text-ink-muted tabular-nums">
            {live.wordCount.toLocaleString()} words (
            {formatWordDeltaPct(archived.wordCount, live.wordCount)}) ·{" "}
            {live.headings.length} headings · {live.links.length} links
            {live.lang ? ` · lang: ${live.lang}` : ""}
          </p>
        </div>
      </div>

      <dl className="grid gap-4 rounded-xl border border-warmline/60 bg-linen/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-[11px] tracking-wide text-ink-faint uppercase">
            Document metadata
          </dt>
          <dd className="mt-1 text-sm font-medium text-ink">
            {titleChanged
              ? "Title changed"
              : descriptionChanged
                ? "Description changed"
                : "Title & meta match"}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] tracking-wide text-ink-faint uppercase">
            Structural elements shifted
          </dt>
          <dd className="mt-1 text-sm font-medium text-ink tabular-nums">
            {changedMetricCount} of {metricRows.length} types
          </dd>
        </div>
        <div>
          <dt className="text-[11px] tracking-wide text-ink-faint uppercase">
            Heading hierarchy diff
          </dt>
          <dd className="mt-1 text-sm font-medium tabular-nums">
            <span className="text-sienna-deep">+{headingDiff.addedCount}</span>
            <span className="mx-1.5 text-ink-faint">/</span>
            <span className="text-rose">−{headingDiff.removedCount}</span>
            <span className="ml-1.5 text-xs font-normal text-ink-muted">
              ({headingDiff.matchedCount} kept)
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-[11px] tracking-wide text-ink-faint uppercase">
            Link destination drift
          </dt>
          <dd className="mt-1 text-sm font-medium tabular-nums">
            <span className="text-sienna-deep">+{linkDiff.addedCount}</span>
            <span className="mx-1.5 text-ink-faint">/</span>
            <span className="text-rose">−{linkDiff.removedCount}</span>
            <span className="ml-1.5 text-xs font-normal text-ink-muted">
              ({linkDiff.sameCount} kept)
            </span>
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-warmline bg-parchment p-1"
          role="tablist"
          aria-label="Structural comparison views"
        >
          {(
            [
              { id: "structure", label: "Visual structure" },
              { id: "links", label: `Links (${linkDiff.items.length})` },
              { id: "copy", label: "Copy diff" },
              { id: "frames", label: "Side-by-side preview" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors shrink-0 tabular-nums ${
                tab === item.id
                  ? "bg-card text-ink shadow-whisper"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <Link
            href={`/snapshot/${url}/${baselineTimestamp}?provider=${encodeURIComponent(baselineProviderId)}`}
            className="u-link whitespace-nowrap text-ink-muted hover:text-ink"
          >
            Open snapshot ↗
          </Link>
          <a
            href={liveFinalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="u-link whitespace-nowrap text-sienna-deep"
          >
            Open live page ↗
          </a>
        </div>
      </div>

      {tab === "structure" && (
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-serif text-xl text-ink">
                  DOM landmarks &amp; element proportions
                </h3>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Archived count (muted) compared visually against today&apos;s live document (burnt sienna).
                </p>
              </div>
              <button
                type="button"
                aria-pressed={onlyMetricChanges}
                onClick={() => setOnlyMetricChanges((p) => !p)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors shrink-0 ${
                  onlyMetricChanges
                    ? "border-sienna bg-sienna-soft/70 text-sienna-deep"
                    : "border-warmline bg-transparent text-ink-muted hover:text-ink"
                }`}
              >
                {onlyMetricChanges ? "Showing shifts only" : "Show shifts only"}
              </button>
            </div>

            {visibleMetricRows.length === 0 ? (
              <p className="rounded-lg border border-warmline/60 bg-linen/50 p-6 text-center text-sm text-ink-muted">
                No landmark or element count differences detected between this archived capture and the live document.
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-warmline/40 rounded-xl border border-warmline/60 bg-linen/40">
                {visibleMetricRows.map((row) => {
                  const archWidth = Math.max(
                    row.archivedCount > 0 ? 4 : 0,
                    Math.round((row.archivedCount / maxMetricValue) * 100),
                  );
                  const liveWidth = Math.max(
                    row.liveCount > 0 ? 4 : 0,
                    Math.round((row.liveCount / maxMetricValue) * 100),
                  );
                  const delta = formatDeltaLabel(row.archivedCount, row.liveCount);
                  return (
                    <div
                      key={row.id}
                      className="grid items-center gap-3 px-4 py-3 sm:grid-cols-[14rem_1fr_9rem]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-ink">
                          {row.label}
                        </p>
                        <p className="text-[11px] text-ink-faint">{row.category}</p>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center gap-2">
                          <span className="w-14 shrink-0 text-[11px] text-ink-faint">
                            Archive
                          </span>
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-warmline/40">
                            <div
                              className="h-full rounded-full bg-ink-faint/65 transition-all"
                              style={{ width: `${archWidth}%` }}
                            />
                          </div>
                          <span className="w-10 shrink-0 text-right text-xs text-ink-muted tabular-nums">
                            {row.archivedCount.toLocaleString()}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="w-14 shrink-0 text-[11px] text-sienna-deep">
                            Live
                          </span>
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-warmline/40">
                            <div
                              className="h-full rounded-full bg-sienna transition-all"
                              style={{ width: `${liveWidth}%` }}
                            />
                          </div>
                          <span className="w-10 shrink-0 text-right text-xs font-medium text-ink tabular-nums">
                            {row.liveCount.toLocaleString()}
                          </span>
                        </div>
                      </div>

                      <div className="text-right text-xs font-medium whitespace-nowrap tabular-nums">
                        <span
                          className={
                            delta.tone === "added"
                              ? "text-sienna-deep"
                              : delta.tone === "removed"
                                ? "text-rose"
                                : "text-ink-faint"
                          }
                        >
                          {delta.text}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-4 border-t border-warmline/60 pt-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-serif text-xl text-ink">
                  Side-by-side heading outline
                </h3>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Visualizes H1–H3 page hierarchy shifts between the preserved capture and live DOM.
                </p>
              </div>
              <button
                type="button"
                aria-pressed={onlyHeadingChanges}
                onClick={() => setOnlyHeadingChanges((p) => !p)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors shrink-0 ${
                  onlyHeadingChanges
                    ? "border-sienna bg-sienna-soft/70 text-sienna-deep"
                    : "border-warmline bg-transparent text-ink-muted hover:text-ink"
                }`}
              >
                {onlyHeadingChanges ? "Showing heading changes" : "Show heading changes"}
              </button>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="flex flex-col gap-2.5 rounded-xl border border-warmline/60 bg-linen/35 p-4">
                <p className="border-b border-warmline/50 pb-2 text-xs font-medium tracking-wide text-ink-faint uppercase">
                  Archived outline · {formatDate(baselineTimestamp)}
                </p>
                {visibleArchivedHeadings.length === 0 ? (
                  <p className="py-6 text-center text-xs text-ink-muted">
                    {onlyHeadingChanges
                      ? "No headings removed since this capture."
                      : "No H1–H3 headings found in this snapshot."}
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {visibleArchivedHeadings.map(renderHeadingTreeItem)}
                  </ul>
                )}
              </div>

              <div className="flex flex-col gap-2.5 rounded-xl border border-warmline/60 bg-linen/35 p-4">
                <p className="border-b border-warmline/50 pb-2 text-xs font-medium tracking-wide text-ink-faint uppercase">
                  Live website outline · Today
                </p>
                {visibleLiveHeadings.length === 0 ? (
                  <p className="py-6 text-center text-xs text-ink-muted">
                    {onlyHeadingChanges
                      ? "No new headings added on the live page."
                      : "No H1–H3 headings found on the live page."}
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {visibleLiveHeadings.map(renderHeadingTreeItem)}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "links" && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-warmline bg-parchment p-1"
              role="group"
              aria-label="Filter link differences"
            >
              {(
                [
                  { id: "all", label: `All (${linkDiff.items.length})` },
                  { id: "added", label: `Added (+${linkDiff.addedCount})` },
                  { id: "removed", label: `Removed (−${linkDiff.removedCount})` },
                  { id: "same", label: `Kept (${linkDiff.sameCount})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={linkFilter === opt.id}
                  onClick={() => setLinkFilter(opt.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors tabular-nums ${
                    linkFilter === opt.id
                      ? "bg-card text-ink shadow-whisper"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {visibleLinks.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-muted">
              No extracted links match this filter.
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-warmline/40 rounded-xl border border-warmline/60 bg-linen/40">
              {visibleLinks.map((item) => (
                <li
                  key={item.key}
                  className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs ${
                    item.status === "added"
                      ? "bg-sienna-soft/35"
                      : item.status === "removed"
                        ? "bg-rose/5"
                        : ""
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-ink">{item.text}</p>
                    <a
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="u-link mt-0.5 block truncate text-[11px] text-ink-muted hover:text-ink"
                    >
                      {item.href}
                    </a>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] font-medium whitespace-nowrap ${
                      item.status === "added"
                        ? "text-sienna-deep"
                        : item.status === "removed"
                          ? "text-rose"
                          : "text-ink-faint"
                    }`}
                  >
                    {item.status === "added"
                      ? "+ Added in live"
                      : item.status === "removed"
                        ? "− Removed"
                        : "Unchanged"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "copy" && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted tabular-nums">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                Copy diff:{" "}
                <strong className="font-medium text-sienna-deep">
                  +{copyDiffLines.filter((d) => d.kind === "added").length} live additions
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="font-medium text-rose">
                  −{copyDiffLines.filter((d) => d.kind === "removed").length} removed since capture
                </strong>
              </span>
            </div>
            <button
              type="button"
              aria-pressed={onlyCopyChanges}
              onClick={() => setOnlyCopyChanges((prev) => !prev)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors shrink-0 ${
                onlyCopyChanges
                  ? "border-sienna bg-sienna-soft/70 text-sienna-deep"
                  : "border-warmline bg-transparent text-ink-muted hover:text-ink"
              }`}
            >
              {onlyCopyChanges ? "Showing changes only" : "Show changes only"}
            </button>
          </div>

          {visibleCopyLines.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-muted">
              No textual changes detected between this snapshot and today&apos;s live page.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {visibleCopyLines.slice(0, 80).map((line, index) => (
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
                    className={`w-20 shrink-0 pt-0.5 text-[11px] font-medium whitespace-nowrap ${
                      line.kind === "added"
                        ? "text-sienna-deep"
                        : line.kind === "removed"
                          ? "text-rose"
                          : "text-ink-faint"
                    }`}
                  >
                    {line.kind === "added"
                      ? "+ Live now"
                      : line.kind === "removed"
                        ? "− Archived"
                        : "Unchanged"}
                  </span>
                  <span className="min-w-0 flex-1">{line.text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "frames" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="overflow-hidden rounded-xl border border-warmline/60 bg-linen/30">
            <div className="flex items-center justify-between gap-2 border-b border-warmline/50 bg-card px-4 py-2.5">
              <span className="text-xs font-medium text-ink">
                Archived replay · {formatDate(baselineTimestamp)}
              </span>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => setFrameKey((k) => k + 1)}
                  className="u-link text-ink-muted hover:text-ink"
                >
                  Reload
                </button>
                <a
                  href={replayUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="u-link text-sienna-deep"
                >
                  Open ↗
                </a>
              </div>
            </div>
            {provider.supportsPreview ? (
              <iframe
                key={`cov-arch-${baselineTimestamp}-${frameKey}`}
                src={replayUrl}
                title={`Archived snapshot of ${url} from ${formatDate(baselineTimestamp)}`}
                sandbox="allow-scripts allow-same-origin allow-forms"
                loading="lazy"
                className="h-[52vh] w-full border-0 bg-white"
              />
            ) : (
              <div className="flex h-[52vh] flex-col items-center justify-center gap-3 px-6 text-center">
                <p className="font-serif text-lg text-ink">
                  Inline frame unavailable for {provider.name}
                </p>
                <a
                  href={replayUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="u-link text-xs text-sienna-deep"
                >
                  Open replay in {provider.name} ↗
                </a>
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-xl border border-warmline/60 bg-linen/30">
            <div className="flex items-center justify-between gap-2 border-b border-warmline/50 bg-card px-4 py-2.5">
              <span className="text-xs font-medium text-ink">
                Live website structure · Today
              </span>
              <a
                href={liveFinalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="u-link text-xs text-sienna-deep"
              >
                Open live site ↗
              </a>
            </div>
            <div className="flex h-[52vh] flex-col gap-4 overflow-y-auto bg-card p-5">
              <div>
                <p className="text-[11px] tracking-wide text-ink-faint uppercase">
                  Document header
                </p>
                <p className="mt-1 font-serif text-lg text-ink">{live.title}</p>
                {live.description && (
                  <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                    {live.description}
                  </p>
                )}
              </div>

              {live.structure && (
                <div>
                  <p className="text-[11px] tracking-wide text-ink-faint uppercase">
                    Active landmarks
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                    {live.structure.landmarks
                      .filter((l) => l.count > 0)
                      .map((l) => (
                        <div
                          key={l.tag}
                          className="flex items-center justify-between rounded-lg border border-warmline/50 bg-linen/50 px-3 py-1.5"
                        >
                          <span className="text-ink-muted">{l.label}</span>
                          <span className="font-medium text-ink tabular-nums">
                            {l.count}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              <div>
                <p className="text-[11px] tracking-wide text-ink-faint uppercase">
                  Live headings ({live.headings.length})
                </p>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {live.headings.slice(0, 14).map((h, i) => (
                    <li
                      key={`${h.level}-${i}`}
                      className={`text-xs text-ink ${
                        h.level === 1
                          ? "font-semibold"
                          : h.level === 2
                            ? "pl-3 font-medium text-ink-muted"
                            : "pl-6 text-ink-faint"
                      }`}
                    >
                      <span className="mr-1.5 font-mono text-[10px] text-ink-faint">
                        H{h.level}
                      </span>
                      {h.text}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
