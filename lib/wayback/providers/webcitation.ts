import type { ArchiveProvider, ProviderCapture } from "./types";
import { readResponseTextBounded } from "../http";
import { isValidTimestamp } from "../utils";

function parseXmlTimestamp(raw: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(
    raw.trim(),
  );
  if (!match) return null;
  const ts = `${match[1]}${match[2]}${match[3]}${match[4]}${match[5]}${match[6]}`;
  return isValidTimestamp(ts) ? ts : null;
}

function extractTag(block: string, tag: string): string {
  const open = `<${tag}>`;
  const close = `</${tag}>`;
  const start = block.indexOf(open);
  if (start === -1) return "";
  const end = block.indexOf(close, start + open.length);
  if (end === -1) return "";
  return block.slice(start + open.length, end).trim();
}

export const webcitationProvider: ArchiveProvider = {
  id: "webcitation",
  name: "WebCite",
  supportsPreview: false,
  replayUrl: (timestamp, url) => {
    const target =
      url.startsWith("http://") || url.startsWith("https://")
        ? url
        : `http://${url}`;
    const date = `${timestamp.slice(0, 4)}-${timestamp.slice(4, 6)}-${timestamp.slice(6, 8)}`;
    return `https://www.webcitation.org/query?url=${encodeURIComponent(target)}&date=${date}`;
  },
  async fetchCaptures(url, opts = {}) {
    const params = new URLSearchParams({
      url,
      returnxml: "true",
    });
    const res = await fetch(
      `https://www.webcitation.org/query?${params.toString()}`,
      {
        signal: AbortSignal.timeout(5500),
        headers: { Accept: "application/xml, text/xml" },
      },
    );
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`WebCite error: ${res.status}`);
    const xml = await readResponseTextBounded(res, 2_500_000);
    if (!xml || !xml.includes("<result")) return [];

    const captures: ProviderCapture[] = [];
    const seenBuckets = new Set<string>();
    const collapsePrefix =
      opts.collapse === "timestamp:8"
        ? 8
        : opts.collapse === "timestamp:6"
          ? 6
          : 14;
    const limit = opts.limit ?? 3000;

    let cursor = 0;
    while (captures.length < limit) {
      const start = xml.indexOf("<result", cursor);
      if (start === -1) break;
      const end = xml.indexOf("</result>", start);
      if (end === -1) break;
      const block = xml.slice(start, end);
      cursor = end + 9;

      if (!block.includes('status="success"')) continue;
      const rawTs = extractTag(block, "timestamp");
      const timestamp = parseXmlTimestamp(rawTs);
      if (!timestamp) continue;
      if (opts.from && timestamp.slice(0, opts.from.length) < opts.from) {
        continue;
      }
      if (opts.to && timestamp.slice(0, opts.to.length) > opts.to) {
        continue;
      }
      const bucket = timestamp.slice(0, collapsePrefix);
      if (seenBuckets.has(bucket)) continue;
      seenBuckets.add(bucket);

      const original =
        extractTag(block, "redirected_to_url") ||
        extractTag(block, "original_url") ||
        url;
      captures.push({
        timestamp,
        original,
        statuscode: "200",
        mimetype: "text/html",
        provider: "webcitation",
      });
    }

    return captures;
  },
};
