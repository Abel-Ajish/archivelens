import { isValidTimestamp, isValidUrl } from "./utils";

export interface VisitedSnapshot {
  url: string;
  timestamp: string;
  provider: string;
  visitedAt: number;
}

export const HISTORY_KEY = "archivelens-snapshot-history";
export const PINNED_KEY = "archivelens-pinned-sites";

export const HISTORY_EVENT = "archivelens-history-change";
export const PINNED_EVENT = "archivelens-pinned-change";

const MAX_HISTORY = 25;
const MAX_PINNED = 16;

function isValidVisitedSnapshot(item: unknown): item is VisitedSnapshot {
  if (typeof item !== "object" || item === null) return false;
  const obj = item as Record<string, unknown>;
  return (
    typeof obj.url === "string" &&
    isValidUrl(obj.url) &&
    typeof obj.timestamp === "string" &&
    isValidTimestamp(obj.timestamp) &&
    typeof obj.provider === "string" &&
    typeof obj.visitedAt === "number" &&
    Number.isFinite(obj.visitedAt)
  );
}

export function getSnapshotHistory(): VisitedSnapshot[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isValidVisitedSnapshot)
      .sort((a, b) => b.visitedAt - a.visitedAt)
      .slice(0, MAX_HISTORY);
  } catch {
    return [];
  }
}

export function recordSnapshotVisit(input: {
  url: string;
  timestamp: string;
  provider: string;
}): void {
  if (
    typeof window === "undefined" ||
    !isValidUrl(input.url) ||
    !isValidTimestamp(input.timestamp)
  ) {
    return;
  }
  try {
    const current = getSnapshotHistory().filter(
      (item) => !(item.url === input.url && item.timestamp === input.timestamp),
    );
    const next: VisitedSnapshot = {
      url: input.url,
      timestamp: input.timestamp,
      provider: input.provider,
      visitedAt: Date.now(),
    };
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify([next, ...current].slice(0, MAX_HISTORY)),
    );
    window.dispatchEvent(new CustomEvent(HISTORY_EVENT));
  } catch {
    // Ignore storage errors
  }
}

export function clearSnapshotHistory(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(HISTORY_KEY);
    window.dispatchEvent(new CustomEvent(HISTORY_EVENT));
  } catch {
    // Ignore storage errors
  }
}

export function getPinnedSites(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(PINNED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string" && isValidUrl(item))
      .slice(0, MAX_PINNED);
  } catch {
    return [];
  }
}

export function isSitePinned(url: string): boolean {
  return getPinnedSites().includes(url);
}

export function togglePinSite(url: string): boolean {
  if (typeof window === "undefined" || !isValidUrl(url)) return false;
  try {
    const current = getPinnedSites();
    const exists = current.includes(url);
    const next = exists
      ? current.filter((item) => item !== url)
      : [url, ...current].slice(0, MAX_PINNED);
    localStorage.setItem(PINNED_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(PINNED_EVENT));
    return !exists;
  } catch {
    return false;
  }
}
