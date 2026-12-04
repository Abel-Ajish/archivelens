import type { ArchiveProvider, ProviderCapture } from "./types";
import { readResponseTextBounded } from "../http";
import { isValidTimestamp } from "../utils";

function formatReplayTarget(url: string): string {
  return url.startsWith("http://") || url.startsWith("https://")
    ? url
    : `https://${url}`;
}

function createTnaProvider(config: {
  id: string;
  name: string;
  collection: string;
}): ArchiveProvider {
  const { id, name, collection } = config;
  return {
    id,
    name,
    supportsPreview: true,
    replayUrl: (timestamp, url) =>
      `https://webarchive.nationalarchives.gov.uk/${collection}/${timestamp}id_/${formatReplayTarget(url)}`,
    async fetchCaptures(url, opts = {}) {
      const params = new URLSearchParams({ url, output: "json" });
      if (opts.from) params.set("from", opts.from);
      if (opts.to) params.set("to", opts.to);
      if (opts.collapse) params.set("collapse", opts.collapse);
      params.set("limit", String(opts.limit ?? 3000));

      const res = await fetch(
        `https://webarchive.nationalarchives.gov.uk/${collection}/cdx?${params.toString()}`,
        {
          signal: AbortSignal.timeout(5000),
          headers: { Accept: "application/json" },
        },
      );
      if (res.status === 404) return [];
      if (!res.ok) throw new Error(`${name} CDX error: ${res.status}`);
      const text = (
        await readResponseTextBounded(res, 5_000_000, { throwOnExceed: true })
      ).trim();
      if (!text) return [];
      if (text.startsWith("<")) {
        throw new Error(`${name} returned HTML instead of JSON`);
      }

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
              original: row.url ?? row.original ?? url,
              statuscode: row.status ?? row.statuscode ?? "200",
              mimetype: row.mime ?? row.mimetype ?? "text/html",
              provider: id,
            });
          }
        } catch {
          // Ignore malformed NDJSON lines
        }
      }
      return captures;
    },
  };
}

export const ukgwaProvider: ArchiveProvider = createTnaProvider({
  id: "ukgwa",
  name: "UK Government Web Archive",
  collection: "ukgwa",
});

export const ukEuExitProvider: ArchiveProvider = createTnaProvider({
  id: "euexit",
  name: "UK EU Exit Web Archive",
  collection: "eu-exit",
});
