import { NextRequest, NextResponse } from "next/server";
import { cached, CACHE_TTL } from "@/lib/wayback/cache";
import { readResponseTextBounded } from "@/lib/wayback/http";
import { arquivoProvider } from "@/lib/wayback/providers/arquivo";
import { commonCrawlProvider } from "@/lib/wayback/providers/commoncrawl";
import { ukgwaProvider } from "@/lib/wayback/providers/ukgwa";
import { eotProvider, untProvider } from "@/lib/wayback/providers/unt";
import {
  estonianArchive,
  nlnz,
  ukWebArchive,
} from "@/lib/wayback/providers/national";
import { isValidTimestamp, isValidUrl, normalizeUrl } from "@/lib/wayback/utils";

export const dynamic = "force-dynamic";

export interface ArchivedPathEntry {
  path: string;
  normalizedTarget: string;
  timestamp: string;
  mimetype: string;
}

type PathsResult =
  | { status: "ok"; paths: ArchivedPathEntry[] }
  | { status: "unreachable" };

function buildEntries(
  rawItems: { original: string; timestamp: string; mimetype: string }[],
): ArchivedPathEntry[] {
  const seen = new Set<string>();
  const entries: ArchivedPathEntry[] = [];
  for (const item of rawItems) {
    if (!item.original || !isValidTimestamp(item.timestamp)) continue;
    const target = normalizeUrl(item.original);
    if (!isValidUrl(target) || seen.has(target)) continue;
    seen.add(target);
    const slashIdx = target.indexOf("/");
    const path = slashIdx === -1 ? "/" : target.slice(slashIdx);
    if (path === "/" || path.length > 160) continue;
    entries.push({
      path,
      normalizedTarget: target,
      timestamp: item.timestamp,
      mimetype: item.mimetype || "text/html",
    });
    if (entries.length >= 100) break;
  }
  return entries;
}

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("url") ?? "";
  if (!isValidUrl(raw)) {
    return NextResponse.json(
      { error: "invalid", message: "That doesn't look like a valid website address." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const normalized = normalizeUrl(raw);
  const host = normalized.split("/")[0] ?? normalized;

  try {
    const result = await cached<PathsResult>(
      "paths",
      { host },
      CACHE_TTL.summary,
      async (): Promise<PathsResult> => {
        // Primary: Wayback Machine CDX prefix search
        try {
          const params = new URLSearchParams({
            url: `${host}/*`,
            matchType: "prefix",
            output: "json",
            fl: "original,timestamp,mimetype",
            filter: "statuscode:200",
            collapse: "urlkey",
            limit: "140",
          });
          const res = await fetch(
            `https://web.archive.org/cdx/search/cdx?${params.toString()}`,
            {
              signal: AbortSignal.timeout(12000),
              headers: { Accept: "application/json" },
            },
          );
          if (res.status === 404) {
            return { status: "ok", paths: [] };
          }
          if (res.ok) {
            const text = (
              await readResponseTextBounded(res, 2_000_000, { throwOnExceed: true })
            ).trim();
            if (!text) return { status: "ok", paths: [] };
            if (!text.startsWith("<")) {
              const rows = JSON.parse(text) as unknown;
              if (Array.isArray(rows) && rows.length > 1) {
                const rawItems = rows
                  .slice(1)
                  .filter((row): row is string[] => Array.isArray(row))
                  .map((row) => ({
                    original: typeof row[0] === "string" ? row[0] : "",
                    timestamp: typeof row[1] === "string" ? row[1] : "",
                    mimetype: typeof row[2] === "string" ? row[2] : "text/html",
                  }));
                return { status: "ok", paths: buildEntries(rawItems) };
              }
              return { status: "ok", paths: [] };
            }
          }
        } catch {
          // Fall through to secondary archive indexes
        }

        // Secondary fallbacks across live national and crawl indexes
        for (const fallback of [
          arquivoProvider,
          ukgwaProvider,
          eotProvider,
          untProvider,
          estonianArchive,
          ukWebArchive,
          nlnz,
          commonCrawlProvider,
        ]) {
          try {
            const captures = await fallback.fetchCaptures(`${host}/*`, {
              limit: 140,
            });
            if (captures.length > 0) {
              return { status: "ok", paths: buildEntries(captures) };
            }
          } catch {
            // Try next fallback
          }
        }

        return { status: "unreachable" };
      },
      (item) => item.status === "ok",
    );

    if (result.status === "unreachable") {
      return NextResponse.json(
        { error: "unreachable", message: "Couldn't load archived subpages." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { paths: result.paths },
      { headers: { "Cache-Control": "private, max-age=300" } },
    );
  } catch {
    return NextResponse.json(
      { error: "unreachable", message: "Couldn't load archived subpages." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
