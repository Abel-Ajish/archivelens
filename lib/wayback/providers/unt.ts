import type { ArchiveProvider, FetchOptions, ProviderCapture } from "./types";
import { readResponseTextBounded } from "../http";
import { isValidTimestamp } from "../utils";

function withScheme(url: string): string {
  return url.startsWith("http://") || url.startsWith("https://")
    ? url
    : `https://${url}`;
}

function parseCdxNdjson(
  text: string,
  providerId: string,
  fallbackUrl: string,
): ProviderCapture[] {
  const captures: ProviderCapture[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("<")) continue;
    try {
      const row = JSON.parse(trimmed) as {
        timestamp?: string;
        url?: string;
        original?: string;
        status?: string;
        statuscode?: string;
        mime?: string;
        mimetype?: string;
      };
      if (typeof row.timestamp === "string" && isValidTimestamp(row.timestamp)) {
        captures.push({
          timestamp: row.timestamp,
          original: row.url ?? row.original ?? fallbackUrl,
          statuscode: row.status ?? row.statuscode ?? "200",
          mimetype: row.mime ?? row.mimetype ?? "text/html",
          provider: providerId,
        });
      }
    } catch {
      // Ignore malformed NDJSON lines
    }
  }
  return captures;
}

async function queryUntCollection(
  collection: string,
  providerId: string,
  url: string,
  opts: FetchOptions = {},
): Promise<ProviderCapture[]> {
  const params = new URLSearchParams({ url, output: "json" });
  if (opts.from) params.set("from", opts.from);
  if (opts.to) params.set("to", opts.to);
  if (opts.collapse) params.set("collapse", opts.collapse);
  params.set("limit", String(opts.limit ?? 2000));

  const res = await fetch(
    `https://webarchive.library.unt.edu/${collection}/cdx?${params.toString()}`,
    {
      signal: AbortSignal.timeout(4500),
      headers: { Accept: "application/json" },
    },
  );
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`UNT ${collection} CDX error: ${res.status}`);
  const text = (
    await readResponseTextBounded(res, 5_000_000, { throwOnExceed: true })
  ).trim();
  if (!text) return [];
  if (text.startsWith("<")) {
    throw new Error(`UNT ${collection} returned HTML instead of JSON`);
  }
  return parseCdxNdjson(text, providerId, url);
}

const EOT_WINDOWS: { collection: string; startYear: number; endYear: number }[] = [
  { collection: "eot2008", startYear: 2008, endYear: 2010 },
  { collection: "eot2012", startYear: 2011, endYear: 2014 },
  { collection: "eot2016", startYear: 2015, endYear: 2018 },
  { collection: "eot2020", startYear: 2019, endYear: 2022 },
  { collection: "eot2024", startYear: 2023, endYear: 2026 },
];

function eotCollectionForTimestamp(timestamp: string): string {
  const year = Number(timestamp.slice(0, 4));
  if (!Number.isFinite(year)) return "eot2024";
  const match = EOT_WINDOWS.find((w) => year >= w.startYear && year <= w.endYear);
  if (match) return match.collection;
  return year < 2008 ? "eot2008" : "eot2024";
}

export const untProvider: ArchiveProvider = {
  id: "unt",
  name: "UNT Digital Library Web Archive",
  supportsPreview: true,
  replayUrl: (timestamp, url) =>
    `https://webarchive.library.unt.edu/allcollections/${timestamp}id_/${withScheme(url)}`,
  async fetchCaptures(url, opts = {}) {
    return queryUntCollection("allcollections", "unt", url, opts);
  },
};

export const eotProvider: ArchiveProvider = {
  id: "eot",
  name: "End of Term Web Archive",
  supportsPreview: true,
  replayUrl: (timestamp, url) => {
    const col = eotCollectionForTimestamp(timestamp);
    return `https://webarchive.library.unt.edu/${col}/${timestamp}id_/${withScheme(url)}`;
  },
  async fetchCaptures(url, opts = {}) {
    const fromYear = opts.from ? Number(opts.from.slice(0, 4)) : 2008;
    const toYear = opts.to ? Number(opts.to.slice(0, 4)) : 2026;
    const matching = EOT_WINDOWS.filter(
      (w) => w.endYear >= fromYear && w.startYear <= toYear,
    );
    if (matching.length === 0) return [];

    const perCollectionLimit = Math.max(
      200,
      Math.floor((opts.limit ?? 2000) / matching.length),
    );
    const results = await Promise.allSettled(
      matching.map((w) =>
        queryUntCollection(w.collection, "eot", url, {
          ...opts,
          limit: perCollectionLimit,
        }),
      ),
    );

    const seen = new Set<string>();
    const combined: ProviderCapture[] = [];
    for (const r of results) {
      if (r.status === "fulfilled") {
        for (const cap of r.value) {
          if (!seen.has(cap.timestamp)) {
            seen.add(cap.timestamp);
            combined.push(cap);
          }
        }
      }
    }
    if (
      combined.length === 0 &&
      results.every((r) => r.status === "rejected")
    ) {
      throw new Error("End of Term archive queries failed");
    }
    return combined.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  },
};
