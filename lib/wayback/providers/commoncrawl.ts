import type { ArchiveProvider, ProviderCapture } from "./types";
import { cached, CACHE_TTL } from "../cache";
import { readResponseTextBounded } from "../http";
import { isValidTimestamp } from "../utils";

export const commonCrawlProvider: ArchiveProvider = {
  id: "commoncrawl",
  name: "Common Crawl",
  supportsPreview: false,
  replayUrl: () => "https://commoncrawl.org/",
  async fetchCaptures(url, opts = {}) {
    const indexes = await cached<{ id: string }[]>(
      "collinfo",
      {},
      CACHE_TTL.collinfo,
      async () => {
        const res = await fetch(
          "https://index.commoncrawl.org/collinfo.json",
          { signal: AbortSignal.timeout(15000) },
        );
        if (!res.ok) throw new Error("Common Crawl collinfo error");
        const collText = await readResponseTextBounded(res, 1_000_000, {
          throwOnExceed: true,
        });
        const data = JSON.parse(collText) as unknown;
        if (!Array.isArray(data)) return [];
        return data.filter(
          (item): item is { id: string } =>
            typeof item === "object" &&
            item !== null &&
            typeof (item as { id?: unknown }).id === "string",
        );
      },
      (data) => data.length > 0,
    );
    const latest = indexes[0]?.id;
    if (!latest) throw new Error("No Common Crawl indexes available");

    const params = new URLSearchParams({ url, output: "json" });
    if (opts.limit) params.set("limit", String(opts.limit));
    const res = await fetch(
      `https://index.commoncrawl.org/${encodeURIComponent(latest)}-index?${params.toString()}`,
      {
        signal: AbortSignal.timeout(8000),
        headers: { Accept: "application/json" },
      },
    );
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`Common Crawl query error: ${res.status}`);
    const text = (
      await readResponseTextBounded(res, 5_000_000, { throwOnExceed: true })
    ).trim();
    if (!text) return [];
    if (text.startsWith("<")) {
      throw new Error("Common Crawl returned HTML instead of JSON");
    }

    const captures: ProviderCapture[] = [];
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("<")) continue;
      try {
        const row = JSON.parse(trimmed) as {
          timestamp?: string;
          original?: string;
          url?: string;
          status?: string;
          mimetype?: string;
          mime?: string;
        };
        if (typeof row.timestamp !== "string" || !isValidTimestamp(row.timestamp)) {
          continue;
        }
        if (opts.from && row.timestamp.slice(0, opts.from.length) < opts.from) {
          continue;
        }
        if (opts.to && row.timestamp.slice(0, opts.to.length) > opts.to) {
          continue;
        }
        captures.push({
          timestamp: row.timestamp,
          original:
            typeof row.original === "string"
              ? row.original
              : typeof row.url === "string"
                ? row.url
                : url,
          statuscode: typeof row.status === "string" ? row.status : "200",
          mimetype:
            typeof row.mimetype === "string"
              ? row.mimetype
              : typeof row.mime === "string"
                ? row.mime
                : "text/html",
          provider: "commoncrawl",
        });
      } catch {
        // Ignore malformed NDJSON lines
      }
    }
    return captures;
  },
};
