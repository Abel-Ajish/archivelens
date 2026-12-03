import type { ArchiveProvider, ProviderCapture } from "./types";
import { readResponseTextBounded } from "../http";
import { isValidTimestamp } from "../utils";

export const arquivoProvider: ArchiveProvider = {
  id: "arquivo",
  name: "Arquivo.pt",
  supportsPreview: true,
  replayUrl: (timestamp, url) =>
    `https://arquivo.pt/wayback/${timestamp}/${url}`,
  async fetchCaptures(url, opts = {}) {
    const params = new URLSearchParams({ url, output: "json" });
    if (opts.from) params.set("from", opts.from);
    if (opts.to) params.set("to", opts.to);
    if (opts.collapse) params.set("collapse", opts.collapse);
    params.set("limit", String(opts.limit ?? 10000));
    const res = await fetch(
      `https://arquivo.pt/wayback/cdx?${params.toString()}`,
      {
        signal: AbortSignal.timeout(25000),
        headers: { Accept: "application/json" },
      },
    );
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`Arquivo.pt CDX error: ${res.status}`);
    const text = (
      await readResponseTextBounded(res, 5_000_000, { throwOnExceed: true })
    ).trim();
    if (!text) return [];
    if (text.startsWith("<")) {
      throw new Error("Arquivo.pt returned HTML instead of JSON");
    }

    const captures: ProviderCapture[] = [];
    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("<")) continue;
      try {
        const row = JSON.parse(trimmed) as {
          timestamp?: string;
          url?: string;
          status?: string;
          mime?: string;
        };
        if (typeof row.timestamp === "string" && isValidTimestamp(row.timestamp)) {
          captures.push({
            timestamp: row.timestamp,
            original: typeof row.url === "string" ? row.url : url,
            statuscode: typeof row.status === "string" ? row.status : "200",
            mimetype: typeof row.mime === "string" ? row.mime : "text/html",
            provider: "arquivo",
          });
        }
      } catch {
        // Ignore malformed NDJSON lines
      }
    }
    return captures;
  },
};
