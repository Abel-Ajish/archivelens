import type { ArchiveProvider, ProviderCapture } from "./types";
import { readResponseTextBounded } from "../http";
import { isValidTimestamp } from "../utils";

export const icelandProvider: ArchiveProvider = {
  id: "iceland",
  name: "Icelandic Web Archive",
  supportsPreview: false,
  replayUrl: () => "https://vefsafn.is/",
  async fetchCaptures(url, opts = {}) {
    const params = new URLSearchParams({ url, output: "json" });
    if (opts.from) params.set("from", opts.from);
    if (opts.to) params.set("to", opts.to);
    params.set("limit", String(opts.limit ?? 5000));
    const res = await fetch(
      `https://vefsafn.is/cdx?${params.toString()}`,
      {
        signal: AbortSignal.timeout(10000),
        headers: { Accept: "application/json" },
      },
    );
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`Icelandic CDX error: ${res.status}`);
    const text = (
      await readResponseTextBounded(res, 5_000_000, { throwOnExceed: true })
    ).trim();
    if (!text) return [];
    if (text.startsWith("<")) {
      throw new Error("Icelandic Web Archive returned HTML challenge");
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
            provider: "iceland",
          });
        }
      } catch {
        // Ignore malformed NDJSON lines
      }
    }
    return captures;
  },
};
