import type { ArchiveProvider } from "./types";
import { readResponseTextBounded } from "../http";
import { isValidTimestamp } from "../utils";

export const waybackProvider: ArchiveProvider = {
  id: "wayback",
  name: "Wayback Machine",
  supportsPreview: true,
  replayUrl: (timestamp, url) =>
    `https://web.archive.org/web/${timestamp}id_/${url}`,
  async fetchCaptures(url, opts = {}) {
    const params = new URLSearchParams({
      url,
      output: "json",
      fl: "timestamp,original,statuscode,mimetype",
      filter: "statuscode:200",
    });
    if (opts.from) params.set("from", opts.from);
    if (opts.to) params.set("to", opts.to);
    if (opts.collapse) params.set("collapse", opts.collapse);
    if (opts.limit) params.set("limit", String(opts.limit));
    const res = await fetch(
      `https://web.archive.org/cdx/search/cdx?${params.toString()}`,
      {
        signal: AbortSignal.timeout(20000),
        headers: { Accept: "application/json" },
      },
    );
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`Wayback CDX error: ${res.status}`);
    const text = (
      await readResponseTextBounded(res, 5_000_000, { throwOnExceed: true })
    ).trim();
    if (!text) return [];
    if (text.startsWith("<")) {
      throw new Error("Wayback CDX returned HTML instead of JSON");
    }
    const rows = JSON.parse(text) as unknown;
    if (!Array.isArray(rows) || rows.length <= 1) return [];
    return rows
      .slice(1)
      .filter(
        (row): row is string[] =>
          Array.isArray(row) &&
          typeof row[0] === "string" &&
          isValidTimestamp(row[0]),
      )
      .map((row) => ({
        timestamp: row[0],
        original: typeof row[1] === "string" ? row[1] : url,
        statuscode: typeof row[2] === "string" ? row[2] : "200",
        mimetype: typeof row[3] === "string" ? row[3] : "text/html",
        provider: "wayback",
      }));
  },
};
