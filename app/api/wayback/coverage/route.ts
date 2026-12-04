import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, classifyUpstreamError, errorJson } from "@/lib/wayback/api-guard";
import { cached, CACHE_TTL } from "@/lib/wayback/cache";
import { ARCHIVE_DIRECTORY } from "@/lib/wayback/directory";
import { fetchFromAllProviders, mergeCaptures } from "@/lib/wayback/providers";
import type { Capture } from "@/lib/wayback/types";
import { isValidUrl, normalizeUrl } from "@/lib/wayback/utils";

export const dynamic = "force-dynamic";

export interface ProviderCoverageItem {
  id: string;
  name: string;
  supportsPreview: boolean;
  country: string;
  websiteUrl: string | null;
  status: "indexed" | "none" | "unavailable";
  captureCount: number;
  firstCapture: string | null;
  lastCapture: string | null;
  years: number[];
  sampleCaptures: Capture[];
}

export interface CoverageReport {
  url: string;
  totalArchivesChecked: number;
  archivesWithCaptures: number;
  previewableArchivesWithCaptures: number;
  combinedTotalCaptures: number;
  combinedFirstCapture: string | null;
  combinedLastCapture: string | null;
  combinedYears: number[];
  providers: ProviderCoverageItem[];
}

export async function GET(request: NextRequest) {
  const limited = checkRateLimit(request, "coverage", {
    maxRequests: 45,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const raw = request.nextUrl.searchParams.get("url") ?? "";
  if (!isValidUrl(raw)) {
    return errorJson(
      400,
      "invalid",
      "That doesn't look like a valid website address.",
      { retryable: false },
    );
  }

  const url = normalizeUrl(raw);

  try {
    const report = await cached<CoverageReport>(
      "coverage",
      { url },
      CACHE_TTL.summary,
      async (): Promise<CoverageReport> => {
        let results = await fetchFromAllProviders(url, {
          collapse: "timestamp:8",
          limit: 10000,
        });
        if (results.every((r) => Boolean(r.error))) {
          results = await fetchFromAllProviders(url, {
            collapse: "timestamp:6",
            limit: 2000,
          });
        }

        const dirByProvider = new Map(
          ARCHIVE_DIRECTORY.filter((entry) => entry.providerId).map((entry) => [
            entry.providerId!,
            entry,
          ]),
        );

        const providers: ProviderCoverageItem[] = results.map((result) => {
          const sorted = [...result.captures].sort((a, b) =>
            a.timestamp.localeCompare(b.timestamp),
          );
          const years = [
            ...new Set(sorted.map((c) => Number(c.timestamp.slice(0, 4)))),
          ].sort((a, b) => a - b);

          const samples: Capture[] = [];
          if (sorted.length > 0) {
            samples.push(sorted[0]);
            if (sorted.length > 2) {
              samples.push(sorted[Math.floor(sorted.length / 2)]);
            }
            if (sorted.length > 1) {
              samples.push(sorted[sorted.length - 1]);
            }
          }

          const dirEntry = dirByProvider.get(result.provider.id);

          return {
            id: result.provider.id,
            name: result.provider.name,
            supportsPreview: result.provider.supportsPreview,
            country: dirEntry?.country ?? "Global",
            websiteUrl: dirEntry?.websiteUrl ?? null,
            status: result.error
              ? "unavailable"
              : sorted.length > 0
                ? "indexed"
                : "none",
            captureCount: sorted.length,
            firstCapture: sorted[0]?.timestamp ?? null,
            lastCapture: sorted[sorted.length - 1]?.timestamp ?? null,
            years,
            sampleCaptures: samples,
          };
        });

        providers.sort((a, b) => {
          if (a.status === "indexed" && b.status !== "indexed") return -1;
          if (a.status !== "indexed" && b.status === "indexed") return 1;
          if (b.captureCount !== a.captureCount) {
            return b.captureCount - a.captureCount;
          }
          if (a.status === "none" && b.status === "unavailable") return -1;
          if (a.status === "unavailable" && b.status === "none") return 1;
          return a.name.localeCompare(b.name);
        });

        const merged = mergeCaptures(results);
        const timestamps = merged.map((c) => c.timestamp).sort();
        const combinedYears = [
          ...new Set(timestamps.map((t) => Number(t.slice(0, 4)))),
        ].sort((a, b) => a - b);

        return {
          url,
          totalArchivesChecked: providers.length,
          archivesWithCaptures: providers.filter((p) => p.status === "indexed")
            .length,
          previewableArchivesWithCaptures: providers.filter(
            (p) => p.status === "indexed" && p.supportsPreview,
          ).length,
          combinedTotalCaptures: merged.length,
          combinedFirstCapture: timestamps[0] ?? null,
          combinedLastCapture: timestamps[timestamps.length - 1] ?? null,
          combinedYears,
          providers,
        };
      },
      (res) => res.providers.some((p) => p.status !== "unavailable"),
    );

    return NextResponse.json(report, {
      headers: { "Cache-Control": "private, max-age=300" },
    });
  } catch (err) {
    return classifyUpstreamError(
      err,
      "Couldn't check archive coverage right now.",
    );
  }
}
