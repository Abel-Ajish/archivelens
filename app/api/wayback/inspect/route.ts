import { NextRequest, NextResponse } from "next/server";
import {
  checkRateLimit,
  classifyUpstreamError,
  errorJson,
  isKnownProviderId,
} from "@/lib/wayback/api-guard";
import { cached, CACHE_TTL } from "@/lib/wayback/cache";
import { readResponseTextBounded } from "@/lib/wayback/http";
import { inspectSnapshotHtml, type SnapshotInspection } from "@/lib/wayback/inspect";
import { getProvider } from "@/lib/wayback/providers";
import { isValidTimestamp, isValidUrl, normalizeUrl } from "@/lib/wayback/utils";

export const dynamic = "force-dynamic";

const MAX_RESPONSE_BYTES = 1_500_000;

type InspectResult =
  | { status: "ok"; data: SnapshotInspection }
  | { status: "empty" }
  | { status: "rate_limited" }
  | { status: "unsupported" }
  | { status: "unreachable" };

function isExpectedArchiveHost(finalUrl: string, expectedReplayUrl: string): boolean {
  try {
    const finalHost = new URL(finalUrl).hostname.toLowerCase();
    const expectedHost = new URL(expectedReplayUrl).hostname.toLowerCase();
    return (
      finalHost === expectedHost ||
      finalHost.endsWith(`.${expectedHost}`) ||
      (expectedHost === "web.archive.org" && finalHost.endsWith(".archive.org"))
    );
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest) {
  const limited = checkRateLimit(request, "inspect", {
    maxRequests: 90,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const rawUrl = request.nextUrl.searchParams.get("url") ?? "";
  const timestamp = request.nextUrl.searchParams.get("timestamp") ?? "";
  const providerParam = request.nextUrl.searchParams.get("provider");

  if (!isValidUrl(rawUrl) || !isValidTimestamp(timestamp)) {
    return errorJson(400, "invalid", "Invalid website address or timestamp.", {
      retryable: false,
    });
  }

  if (!isKnownProviderId(providerParam)) {
    return errorJson(400, "invalid", "Unknown archive source requested.", {
      retryable: false,
    });
  }

  const url = normalizeUrl(rawUrl);
  const provider = getProvider(providerParam);

  if (!provider.supportsPreview) {
    return errorJson(
      422,
      "unsupported",
      `${provider.name} indexes metadata without full-page replay.`,
      { retryable: false },
    );
  }

  const replayUrl = provider.replayUrl(timestamp, url);

  try {
    const result = await cached<InspectResult>(
      "inspect-v2",
      { url, timestamp, provider: provider.id },
      CACHE_TTL.summary,
      async (): Promise<InspectResult> => {
        const res = await fetch(replayUrl, {
          signal: AbortSignal.timeout(15000),
          redirect: "follow",
          headers: {
            Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
          },
        });
        if (res.status === 404) {
          return { status: "empty" };
        }
        if (res.status === 429) {
          return { status: "rate_limited" };
        }
        if (!res.ok) {
          return { status: "unreachable" };
        }
        if (res.url && !isExpectedArchiveHost(res.url, replayUrl)) {
          return { status: "unsupported" };
        }
        const contentType = res.headers.get("content-type") ?? "";
        if (
          contentType &&
          !contentType.toLowerCase().includes("html") &&
          !contentType.toLowerCase().includes("text")
        ) {
          return { status: "unsupported" };
        }
        const html = await readResponseTextBounded(res, MAX_RESPONSE_BYTES);
        if (!html.trim()) {
          return { status: "empty" };
        }
        return {
          status: "ok",
          data: inspectSnapshotHtml(html, {
            url,
            timestamp,
            provider: provider.id,
          }),
        };
      },
      (item) => item.status === "ok" || item.status === "unsupported",
    );

    if (result.status === "empty") {
      return errorJson(
        404,
        "empty",
        "No readable archived HTML was found for this timestamp.",
        { retryable: false },
      );
    }
    if (result.status === "rate_limited") {
      return errorJson(
        429,
        "rate_limited",
        "The upstream archive asked us to slow down briefly. Please retry in a few seconds.",
        { retryable: true, retryAfterSeconds: 10 },
      );
    }
    if (result.status === "unsupported") {
      return errorJson(422, "unsupported", "This capture is not an HTML document.", {
        retryable: false,
      });
    }
    if (result.status === "unreachable") {
      return errorJson(
        502,
        "unreachable",
        "Couldn't retrieve this archived page right now.",
        { retryable: true },
      );
    }
    return NextResponse.json(result.data, {
      headers: { "Cache-Control": "private, max-age=300" },
    });
  } catch (err) {
    return classifyUpstreamError(
      err,
      "Couldn't retrieve this archived page right now.",
    );
  }
}
