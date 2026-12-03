import {
  formatDate,
  formatTime,
  isValidTimestamp,
  isValidUrl,
  triggerFileDownload,
} from "./utils";

export interface SavedSnapshot {
  id: string;
  kind: "snapshot";
  url: string;
  timestamp: string;
  provider: string;
  note: string;
  savedAt: number;
}

export interface SavedComparison {
  id: string;
  kind: "compare";
  url: string;
  timestampA: string;
  timestampB: string;
  provider: string;
  note: string;
  savedAt: number;
}

export type SavedFinding = SavedSnapshot | SavedComparison;

export const BOOKMARKS_STORAGE_KEY = "archivelens-bookmarks";
export const BOOKMARKS_EVENT = "archivelens-bookmarks-change";
export const MAX_NOTE_LENGTH = 2000;
const MAX_IMPORT_ITEMS = 1000;
const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

export function snapshotId(url: string, timestamp: string): string {
  return `snap:${url}:${timestamp}`;
}

export function compareId(
  url: string,
  timestampA: string,
  timestampB: string,
): string {
  return `cmp:${url}:${timestampA}:${timestampB}`;
}

function sanitizeNote(note: string): string {
  return note.slice(0, MAX_NOTE_LENGTH);
}

function isValidCompareRef(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (/^\d{4}$/.test(value)) {
    const year = Number(value);
    return year >= 1990 && year <= 2100;
  }
  return isValidTimestamp(value);
}

function isValidFinding(item: unknown): item is SavedFinding {
  if (typeof item !== "object" || item === null) return false;
  const obj = item as Record<string, unknown>;
  if (
    typeof obj.id !== "string" ||
    obj.id.length === 0 ||
    obj.id.length > 2200 ||
    typeof obj.url !== "string" ||
    !isValidUrl(obj.url) ||
    typeof obj.provider !== "string" ||
    obj.provider.length === 0 ||
    obj.provider.length > 64 ||
    typeof obj.note !== "string" ||
    typeof obj.savedAt !== "number" ||
    !Number.isFinite(obj.savedAt)
  ) {
    return false;
  }
  if (obj.kind === "snapshot") {
    return (
      typeof obj.timestamp === "string" && isValidTimestamp(obj.timestamp)
    );
  }
  if (obj.kind === "compare") {
    return (
      isValidCompareRef(obj.timestampA) && isValidCompareRef(obj.timestampB)
    );
  }
  return false;
}

export function getSavedFindings(): SavedFinding[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(BOOKMARKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isValidFinding)
      .map((item) => ({ ...item, note: sanitizeNote(item.note) }))
      .sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

function persistFindings(items: SavedFinding[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent(BOOKMARKS_EVENT));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function isSnapshotSaved(url: string, timestamp: string): boolean {
  const id = snapshotId(url, timestamp);
  return getSavedFindings().some((item) => item.id === id);
}

export function isComparisonSaved(
  url: string,
  timestampA: string,
  timestampB: string,
): boolean {
  const id = compareId(url, timestampA, timestampB);
  return getSavedFindings().some((item) => item.id === id);
}

export function toggleSaveSnapshot(input: {
  url: string;
  timestamp: string;
  provider: string;
  note?: string;
}): boolean {
  if (!isValidUrl(input.url) || !isValidTimestamp(input.timestamp)) {
    return false;
  }
  const id = snapshotId(input.url, input.timestamp);
  const current = getSavedFindings();
  const exists = current.some((item) => item.id === id);
  if (exists) {
    persistFindings(current.filter((item) => item.id !== id));
    return false;
  }
  const next: SavedSnapshot = {
    id,
    kind: "snapshot",
    url: input.url,
    timestamp: input.timestamp,
    provider: input.provider,
    note: sanitizeNote(input.note ?? ""),
    savedAt: Date.now(),
  };
  persistFindings([next, ...current]);
  return true;
}

export function toggleSaveComparison(input: {
  url: string;
  timestampA: string;
  timestampB: string;
  provider: string;
  note?: string;
}): boolean {
  if (!isValidUrl(input.url) || !input.timestampA || !input.timestampB) {
    return false;
  }
  const id = compareId(input.url, input.timestampA, input.timestampB);
  const current = getSavedFindings();
  const exists = current.some((item) => item.id === id);
  if (exists) {
    persistFindings(current.filter((item) => item.id !== id));
    return false;
  }
  const next: SavedComparison = {
    id,
    kind: "compare",
    url: input.url,
    timestampA: input.timestampA,
    timestampB: input.timestampB,
    provider: input.provider,
    note: sanitizeNote(input.note ?? ""),
    savedAt: Date.now(),
  };
  persistFindings([next, ...current]);
  return true;
}

export function updateFindingNote(id: string, note: string): void {
  const safeNote = sanitizeNote(note);
  const current = getSavedFindings();
  persistFindings(
    current.map((item) => (item.id === id ? { ...item, note: safeNote } : item)),
  );
}

export function removeFinding(id: string): void {
  const current = getSavedFindings();
  persistFindings(current.filter((item) => item.id !== id));
}

export function clearAllFindings(): void {
  persistFindings([]);
}

export function importFindingsFromJson(rawJson: string): {
  added: number;
  error?: string;
} {
  if (rawJson.length > MAX_IMPORT_BYTES) {
    return {
      added: 0,
      error: "Import files must be 2 MB or smaller.",
    };
  }
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!Array.isArray(parsed)) {
      return { added: 0, error: "File must contain a JSON array of findings." };
    }
    if (parsed.length > MAX_IMPORT_ITEMS) {
      return {
        added: 0,
        error: `Import files can include up to ${MAX_IMPORT_ITEMS.toLocaleString()} findings at once.`,
      };
    }
    const validIncoming = parsed
      .filter(isValidFinding)
      .map((item) => ({ ...item, note: sanitizeNote(item.note) }));
    if (validIncoming.length === 0) {
      return { added: 0, error: "No valid ArchiveLens findings found in that file." };
    }
    const existing = getSavedFindings();
    const existingIds = new Set(existing.map((item) => item.id));
    const toAdd = validIncoming.filter((item) => !existingIds.has(item.id));
    if (toAdd.length > 0) {
      persistFindings([...toAdd, ...existing]);
    }
    return { added: toAdd.length };
  } catch {
    return { added: 0, error: "Couldn't parse that JSON file." };
  }
}

export function exportFindings(
  findings: SavedFinding[],
  format: "json" | "markdown",
): void {
  if (typeof window === "undefined" || findings.length === 0) return;

  let content: string;
  let mimeType: string;
  let ext: string;

  if (format === "json") {
    content = JSON.stringify(findings, null, 2);
    mimeType = "application/json";
    ext = "json";
  } else {
    const lines = ["# ArchiveLens Saved Findings", ""];
    for (const item of findings) {
      if (item.kind === "snapshot") {
        lines.push(
          `## ${item.url} — ${formatDate(item.timestamp)} (${formatTime(item.timestamp)})`,
        );
        lines.push(`- Type: Snapshot (${item.provider})`);
        lines.push(
          `- Link: /snapshot/${item.url}/${item.timestamp}?provider=${item.provider}`,
        );
      } else {
        const labelA =
          item.timestampA.length >= 8
            ? formatDate(item.timestampA)
            : item.timestampA;
        const labelB =
          item.timestampB.length >= 8
            ? formatDate(item.timestampB)
            : item.timestampB;
        lines.push(`## ${item.url} — Comparison (${labelA} vs ${labelB})`);
        lines.push(`- Type: Side-by-side comparison (${item.provider})`);
        lines.push(
          `- Link: /compare?url=${encodeURIComponent(item.url)}&a=${item.timestampA}&b=${item.timestampB}&provider=${item.provider}`,
        );
      }
      if (item.note.trim()) {
        lines.push(`- Note: ${item.note.trim()}`);
      }
      lines.push("");
    }
    content = lines.join("\n");
    mimeType = "text/markdown;charset=utf-8";
    ext = "md";
  }

  triggerFileDownload(content, mimeType, `archivelens-findings.${ext}`);
}
