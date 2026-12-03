import { getProvider, fetchFromAllProviders, mergeCaptures } from "./providers";
import { cached, CACHE_TTL } from "./cache";
import { readResponseTextBounded } from "./http";
import { checkCircuitBreaker, recordFailure, recordSuccess } from "./retry";
import { isValidTimestamp, isValidUrl } from "./utils";
import type { ProviderCapture } from "./providers/types";

export interface ArchiveOverview {
  url: string;
  firstCapture: string;
  lastCapture: string;
  totalCaptures: number;
  years: number[];
  yearCounts: Record<string, number>;
  months: string[];
  providers: string[];
}

export type OverviewResult =
  | { status: "ok"; data: ArchiveOverview }
  | { status: "empty" }
  | { status: "unreachable" };

export async function fetchArchiveOverview(url: string): Promise<OverviewResult> {
  return cached<OverviewResult>(
    "overview",
    { url },
    CACHE_TTL.summary,
    async (): Promise<OverviewResult> => {
      // Collapse to daily buckets so the full historical range (e.g. 1996-present)
      // fits comfortably within the limit instead of truncating after the first year.
      let results = await fetchFromAllProviders(url, {
        collapse: "timestamp:8",
        limit: 10000,
      });
      let responded = results.filter((r) => !r.error);

      // If daily collapse timed out on a huge domain, retry with monthly collapse
      if (responded.length === 0) {
        results = await fetchFromAllProviders(url, {
          collapse: "timestamp:6",
          limit: 2000,
        });
        responded = results.filter((r) => !r.error);
      }

      if (responded.length === 0) return { status: "unreachable" };
      const merged: ProviderCapture[] = mergeCaptures(results);
      if (merged.length === 0) return { status: "empty" };

      const timestamps = merged.map((c) => c.timestamp).sort();
      const years = [
        ...new Set(timestamps.map((t) => Number(t.slice(0, 4)))),
      ].sort((a, b) => a - b);
      const months = [
        ...new Set(timestamps.map((t) => t.slice(0, 6))),
      ].sort();
      const yearCounts: Record<string, number> = {};
      for (const t of timestamps) {
        const y = t.slice(0, 4);
        yearCounts[y] = (yearCounts[y] ?? 0) + 1;
      }

      const activeProviders = [
        ...new Set(
          responded
            .filter((r) => r.captures.length > 0)
            .map((r) => r.provider.id),
        ),
      ];

      return {
        status: "ok",
        data: {
          url,
          firstCapture: timestamps[0],
          lastCapture: timestamps[timestamps.length - 1],
          totalCaptures: merged.length,
          years,
          yearCounts,
          months,
          providers:
            activeProviders.length > 0
              ? activeProviders
              : responded.map((r) => r.provider.id),
        },
      };
    },
    (result) => result.status !== "unreachable",
  );
}

export async function verifyCapture(
  url: string,
  timestamp: string,
  providerId?: string,
): Promise<boolean | null> {
  if (!isValidUrl(url) || !isValidTimestamp(timestamp)) {
    return false;
  }
  const provider = getProvider(providerId ?? null);

  return cached<boolean | null>(
    "verify",
    { url, timestamp, provider: provider.id },
    CACHE_TTL.summary,
    async (): Promise<boolean | null> => {
      try {
        checkCircuitBreaker(provider.id);
        const captures = await provider.fetchCaptures(url, {
          from: timestamp,
          to: timestamp,
          limit: 1,
        });
        recordSuccess(provider.id);
        if (captures.length > 0) return true;
      } catch {
        recordFailure(provider.id);
        return null;
      }
      if (provider.id === "wayback") {
        try {
          checkCircuitBreaker("wayback");
          const res = await fetch(
            `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(url)}&output=json&fl=timestamp&from=${timestamp}&to=${timestamp}&limit=1`,
            { signal: AbortSignal.timeout(8000) },
          );
          if (res.status === 404) {
            recordSuccess("wayback");
            return false;
          }
          if (res.ok) {
            const text = (
              await readResponseTextBounded(res, 256_000, { throwOnExceed: true })
            ).trim();
            if (!text || text.startsWith("<")) return null;
            const rows = JSON.parse(text) as unknown;
            recordSuccess("wayback");
            if (!Array.isArray(rows)) return false;
            return rows
              .slice(1)
              .some((row) => Array.isArray(row) && row[0] === timestamp);
          }
          recordFailure("wayback");
          return null;
        } catch {
          recordFailure("wayback");
          return null;
        }
      }
      return false;
    },
    (res) => res !== null,
  );
}
