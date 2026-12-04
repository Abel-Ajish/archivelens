import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, errorJson } from "@/lib/wayback/api-guard";
import { cached } from "@/lib/wayback/cache";
import { inspectLiveWebsite, type LiveCheckOutcome } from "@/lib/wayback/live-guard";
import { isValidUrl, normalizeUrl } from "@/lib/wayback/utils";

export const dynamic = "force-dynamic";

const LIVE_CACHE_TTL_MS = 60_000;

export async function GET(request: NextRequest) {
  const limited = checkRateLimit(request, "live-inspect", {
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
    const outcome = await cached<LiveCheckOutcome>(
      "live-inspect-v2",
      { url },
      LIVE_CACHE_TTL_MS,
      () => inspectLiveWebsite(url),
      (res) => res.status !== "unreachable",
    );

    if (outcome.status === "blocked") {
      return NextResponse.json(outcome, {
        status: 400,
        headers: { "Cache-Control": "no-store" },
      });
    }

    return NextResponse.json(outcome, {
      headers: { "Cache-Control": "private, max-age=60" },
    });
  } catch {
    return NextResponse.json(
      {
        status: "unreachable",
        httpStatus: null,
        finalUrl: null,
        latencyMs: null,
        message: "The live website could not be reached right now.",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }
}
