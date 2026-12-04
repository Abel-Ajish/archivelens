"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  BOOKMARKS_EVENT,
  BOOKMARKS_STORAGE_KEY,
  clearAllFindings,
  exportFindings,
  exportFindingsBibliography,
  getBookmarksFootprintBytes,
  getSavedFindings,
  importFindingsFromJson,
  MAX_NOTE_LENGTH,
  removeFinding,
  updateFindingNote,
  type SavedFinding,
} from "@/lib/wayback/bookmarks";
import {
  clearSnapshotHistory,
  getPinnedSites,
  getSnapshotHistory,
  HISTORY_EVENT,
  HISTORY_KEY,
  PINNED_EVENT,
  PINNED_KEY,
  togglePinSite,
  type VisitedSnapshot,
} from "@/lib/wayback/history";
import { getProvider } from "@/lib/wayback/providers";
import { formatDate, formatTime } from "@/lib/wayback/utils";
import { BookmarkButton } from "@/components/ui/bookmark-button";
import { Button } from "@/components/ui/button";
import { ShareButton } from "@/components/ui/share-button";
import { StateBlock } from "@/components/ui/state-block";

type ViewSection = "findings" | "history" | "pinned";
type FilterKind = "all" | "snapshot" | "compare";
type SortMode = "newest" | "oldest" | "domain";

function formatLabel(tsOrYear: string): string {
  return tsOrYear.length >= 8 ? formatDate(tsOrYear) : tsOrYear;
}

export function SavedFindingsView() {
  const [section, setSection] = useState<ViewSection>("findings");
  const [findings, setFindings] = useState<SavedFinding[]>([]);
  const [history, setHistory] = useState<VisitedSnapshot[]>([]);
  const [pinnedSites, setPinnedSites] = useState<string[]>([]);
  const [storageBytes, setStorageBytes] = useState(0);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [filter, setFilter] = useState<FilterKind>("all");
  const [onlyWithNotes, setOnlyWithNotes] = useState(false);
  const [domainFilter, setDomainFilter] = useState<string>("all");
  const [sortMode, setSortMode] = useState<SortMode>("newest");
  const [query, setQuery] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [importStatus, setImportStatus] = useState<{
    kind: "ok" | "error";
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function syncAll() {
      setFindings(getSavedFindings());
      setHistory(getSnapshotHistory());
      setPinnedSites(getPinnedSites());
      setStorageBytes(getBookmarksFootprintBytes());
    }
    function handleStorage(event: StorageEvent) {
      if (
        event.key === null ||
        event.key === BOOKMARKS_STORAGE_KEY ||
        event.key === HISTORY_KEY ||
        event.key === PINNED_KEY
      ) {
        syncAll();
      }
    }
    syncAll();
    setMounted(true);
    window.addEventListener(BOOKMARKS_EVENT, syncAll);
    window.addEventListener(HISTORY_EVENT, syncAll);
    window.addEventListener(PINNED_EVENT, syncAll);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(BOOKMARKS_EVENT, syncAll);
      window.removeEventListener(HISTORY_EVENT, syncAll);
      window.removeEventListener(PINNED_EVENT, syncAll);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const uniqueDomains = useMemo(
    () =>
      [...new Set(findings.map((f) => f.url))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [findings],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = findings.filter((item) => {
      if (filter !== "all" && item.kind !== filter) return false;
      if (onlyWithNotes && !item.note.trim()) return false;
      if (domainFilter !== "all" && item.url !== domainFilter) return false;
      if (!q) return true;
      return (
        item.url.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q)
      );
    });
    if (sortMode === "oldest") {
      return [...list].sort((a, b) => a.savedAt - b.savedAt);
    }
    if (sortMode === "domain") {
      return [...list].sort(
        (a, b) => a.url.localeCompare(b.url) || b.savedAt - a.savedAt,
      );
    }
    return list;
  }, [findings, filter, onlyWithNotes, domainFilter, sortMode, query]);

  async function handleImportFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setImportStatus({
        kind: "error",
        message: "Import files must be 2 MB or smaller.",
      });
      return;
    }
    try {
      const text = await file.text();
      const result = importFindingsFromJson(text);
      if (result.error) {
        setImportStatus({ kind: "error", message: result.error });
      } else {
        setImportStatus({
          kind: "ok",
          message:
            result.added === 0
              ? "All findings in that file are already saved."
              : `Imported ${result.added} ${result.added === 1 ? "finding" : "findings"}.`,
        });
      }
    } catch {
      setImportStatus({ kind: "error", message: "Couldn't read that file." });
    }
  }

  const hiddenImportInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept="application/json,.json"
      onChange={handleImportFile}
      className="hidden"
      aria-hidden="true"
    />
  );

  if (!mounted) {
    return (
      <div className="flex flex-col gap-4 py-8" aria-busy="true">
        <div className="h-24 animate-pulse rounded-xl bg-sand/70" />
        <div className="h-24 animate-pulse rounded-xl bg-sand/70" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      {hiddenImportInput}

      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-warmline/60 pb-4">
        <div
          className="inline-flex items-center gap-1 rounded-lg border border-warmline bg-parchment p-1"
          role="tablist"
          aria-label="Collection view"
        >
          {(
            [
              { id: "findings", label: `Saved findings (${findings.length})` },
              { id: "pinned", label: `Pinned websites (${pinnedSites.length})` },
              { id: "history", label: `Snapshot history (${history.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={section === item.id}
              onClick={() => setSection(item.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                section === item.id
                  ? "bg-card text-ink shadow-whisper"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {section === "findings" && (
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <span className="text-ink-faint tabular-nums">
              Local notes: {(storageBytes / 1024).toFixed(1)} KB
            </span>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="u-link text-sienna-deep"
            >
              Import JSON findings
            </button>
          </div>
        )}
      </div>

      {storageError && (
        <p role="alert" className="text-xs text-rose">
          {storageError}
        </p>
      )}

      {importStatus && (
        <p
          role="status"
          aria-live="polite"
          className={`text-xs ${
            importStatus.kind === "error" ? "text-rose" : "text-sienna-deep"
          }`}
        >
          {importStatus.message}
        </p>
      )}

      {section === "pinned" ? (
        pinnedSites.length === 0 ? (
          <StateBlock
            title="No pinned websites yet."
            actionLabel="Explore an archive"
            actionHref="/"
          >
            Pin any website from its archive or timeline page to keep quick access
            to its history here and on your home page.
          </StateBlock>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {pinnedSites.map((site) => (
              <div
                key={site}
                className="flex flex-col justify-between gap-4 rounded-xl border border-warmline/80 bg-card p-6 shadow-whisper"
              >
                <div>
                  <p className="text-xs text-ink-faint">Pinned website</p>
                  <h2 className="mt-1 font-serif text-2xl text-ink">
                    <Link href={`/archive/${site}`} className="u-link">
                      {site}
                    </Link>
                  </h2>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-4">
                    <Link
                      href={`/archive/${site}`}
                      className="u-link text-sienna-deep"
                    >
                      Overview →
                    </Link>
                    <Link
                      href={`/timeline/${site}`}
                      className="u-link text-ink-muted hover:text-ink"
                    >
                      Timeline
                    </Link>
                    <Link
                      href={`/compare?url=${encodeURIComponent(site)}`}
                      className="u-link text-ink-muted hover:text-ink"
                    >
                      Compare
                    </Link>
                  </div>
                  <button
                    type="button"
                    onClick={() => togglePinSite(site)}
                    className="u-link text-ink-faint hover:text-rose"
                  >
                    Unpin
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : section === "history" ? (
        history.length === 0 ? (
          <StateBlock
            title="No snapshot visit history yet."
            actionLabel="Browse timelines"
            actionHref="/timeline"
          >
            Snapshots you open in ArchiveLens appear here automatically so you can
            revisit or save them later.
          </StateBlock>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-4">
              <p className="text-xs text-ink-faint">
                Showing your most recently opened archived snapshots.
              </p>
              <button
                type="button"
                onClick={clearSnapshotHistory}
                className="u-link text-xs text-ink-faint hover:text-rose"
              >
                Clear history
              </button>
            </div>
            <ul className="divide-y divide-warmline/40 rounded-xl border border-warmline/80 bg-card shadow-whisper">
              {history.map((item) => {
                const prov = getProvider(item.provider);
                const href = `/snapshot/${item.url}/${item.timestamp}?provider=${encodeURIComponent(item.provider)}`;
                return (
                  <li
                    key={`${item.url}-${item.timestamp}`}
                    className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                  >
                    <div>
                      <Link
                        href={href}
                        className="u-link font-serif text-xl text-ink"
                      >
                        {item.url}
                      </Link>
                      <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                        {formatDate(item.timestamp)} · {formatTime(item.timestamp)} ·{" "}
                        {prov.name}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-4">
                      <BookmarkButton
                        kind="snapshot"
                        url={item.url}
                        timestamp={item.timestamp}
                        provider={item.provider}
                        variant="inline"
                      />
                      <Link
                        href={href}
                        className="u-link text-xs whitespace-nowrap text-sienna-deep"
                      >
                        Reopen snapshot →
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )
      ) : findings.length === 0 ? (
        <StateBlock
          title="No saved findings yet."
          actionLabel="Explore an archive"
          actionHref="/"
        >
          Save snapshots or side-by-side comparisons as you browse to keep your
          research notes in one place.
        </StateBlock>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div
              className="inline-flex items-center gap-1 rounded-lg border border-warmline bg-parchment p-1"
              role="tablist"
              aria-label="Filter saved findings"
            >
              {(
                [
                  { id: "all", label: `All (${findings.length})` },
                  {
                    id: "snapshot",
                    label: `Snapshots (${findings.filter((f) => f.kind === "snapshot").length})`,
                  },
                  {
                    id: "compare",
                    label: `Comparisons (${findings.filter((f) => f.kind === "compare").length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab.id}
                  onClick={() => setFilter(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    filter === tab.id
                      ? "bg-card text-ink shadow-whisper"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by domain or note…"
                aria-label="Filter saved findings by domain or note"
                className="w-52 rounded-lg border border-warmline bg-card px-3 py-1.5 text-sm text-ink placeholder:text-ink-faint focus:border-sienna focus:outline-none"
              />
              {uniqueDomains.length > 1 && (
                <select
                  aria-label="Filter by website"
                  value={domainFilter}
                  onChange={(e) => setDomainFilter(e.target.value)}
                  className="rounded-lg border border-warmline bg-card px-2.5 py-1.5 text-xs text-ink focus:border-sienna focus:outline-none"
                >
                  <option value="all">All websites</option>
                  {uniqueDomains.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                aria-pressed={onlyWithNotes}
                onClick={() => setOnlyWithNotes((prev) => !prev)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  onlyWithNotes
                    ? "border-sienna bg-sienna-soft/70 text-sienna-deep"
                    : "border-warmline bg-transparent text-ink-muted hover:text-ink"
                }`}
              >
                Has notes ({findings.filter((f) => f.note.trim().length > 0).length})
              </button>
              <select
                aria-label="Sort saved findings"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="rounded-lg border border-warmline bg-card px-2.5 py-1.5 text-xs text-ink focus:border-sienna focus:outline-none"
              >
                <option value="newest">Newest saved</option>
                <option value="oldest">Oldest saved</option>
                <option value="domain">Website A–Z</option>
              </select>
              <button
                type="button"
                onClick={() => exportFindings(filtered, "markdown")}
                disabled={filtered.length === 0}
                className="u-link text-xs whitespace-nowrap text-sienna-deep disabled:opacity-40"
              >
                Export Markdown
              </button>
              <button
                type="button"
                onClick={() => exportFindings(filtered, "json")}
                disabled={filtered.length === 0}
                className="u-link text-xs whitespace-nowrap text-sienna-deep disabled:opacity-40"
              >
                Export JSON
              </button>
              <button
                type="button"
                onClick={() => exportFindingsBibliography(filtered, "APA")}
                disabled={filtered.length === 0}
                className="u-link text-xs whitespace-nowrap text-ink-muted hover:text-ink disabled:opacity-40"
              >
                Cite APA
              </button>
              <button
                type="button"
                onClick={() => exportFindingsBibliography(filtered, "MLA")}
                disabled={filtered.length === 0}
                className="u-link text-xs whitespace-nowrap text-ink-muted hover:text-ink disabled:opacity-40"
              >
                Cite MLA
              </button>
              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="u-link text-xs text-ink-faint hover:text-rose"
                >
                  Clear all
                </button>
              ) : (
                <span className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      const res = clearAllFindings();
                      setStorageError(res.ok ? null : res.error ?? null);
                      setConfirmClear(false);
                    }}
                    className="font-medium text-rose hover:underline"
                  >
                    Confirm clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="text-ink-muted hover:text-ink"
                  >
                    Cancel
                  </button>
                </span>
              )}
            </div>
          </div>

          {filtered.length === 0 ? (
            <p className="py-12 text-center text-sm text-ink-muted">
              No saved findings match your filter.
            </p>
          ) : (
            <ul className="flex flex-col gap-4">
              {filtered.map((item) => {
                const provider = getProvider(item.provider);
                const openHref =
                  item.kind === "snapshot"
                    ? `/snapshot/${item.url}/${item.timestamp}?provider=${encodeURIComponent(item.provider)}`
                    : `/compare?url=${encodeURIComponent(item.url)}&a=${item.timestampA}&b=${item.timestampB}&provider=${encodeURIComponent(item.provider)}`;

                return (
                  <li
                    key={item.id}
                    className="rounded-xl border border-warmline/80 bg-card p-6 shadow-whisper"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-faint">
                          <span>
                            {item.kind === "snapshot" ? "Snapshot" : "Comparison"}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{provider.name}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            Saved{" "}
                            {new Date(item.savedAt).toLocaleDateString(undefined, {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })}
                          </span>
                        </div>

                        <h2 className="mt-1.5 font-serif text-2xl text-ink">
                          <Link href={`/archive/${item.url}`} className="u-link">
                            {item.url}
                          </Link>
                        </h2>

                        <p className="mt-1 text-sm text-ink-muted tabular-nums">
                          {item.kind === "snapshot"
                            ? `${formatDate(item.timestamp)} · ${formatTime(item.timestamp)}`
                            : `${formatLabel(item.timestampA)} vs ${formatLabel(item.timestampB)}`}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <Button href={openHref} variant="secondary">
                          {item.kind === "snapshot"
                            ? "Open snapshot"
                            : "Open comparison"}
                        </Button>
                        <Link
                          href={`/timeline/${item.url}`}
                          className="u-link text-xs text-ink-muted hover:text-ink"
                        >
                          Timeline
                        </Link>
                        <ShareButton
                          path={openHref}
                          variant="inline"
                          align="right"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const res = removeFinding(item.id);
                            setStorageError(res.ok ? null : res.error ?? null);
                          }}
                          className="u-link text-xs text-ink-faint hover:text-rose"
                        >
                          Remove
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 border-t border-warmline/50 pt-4">
                      <label
                        htmlFor={`note-${item.id}`}
                        className="block text-xs text-ink-faint"
                      >
                        Research note
                      </label>
                      <input
                        id={`note-${item.id}`}
                        type="text"
                        maxLength={MAX_NOTE_LENGTH}
                        value={item.note}
                        onChange={(e) => {
                          const res = updateFindingNote(item.id, e.target.value);
                          setStorageError(res.ok ? null : res.error ?? null);
                        }}
                        placeholder="Add a note about what changed or why you saved this…"
                        className="mt-1.5 w-full rounded-lg border border-warmline/80 bg-linen px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-sienna focus:outline-none"
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
