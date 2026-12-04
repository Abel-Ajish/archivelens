import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, classifyUpstreamError, errorJson } from "@/lib/wayback/api-guard";
import { fetchArchiveOverview } from "@/lib/wayback/server";
import { isValidUrl, normalizeUrl } from "@/lib/wayback/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const limited = checkRateLimit(request, "timeline", {
    maxRequests: 90,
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
    const result = await fetchArchiveOverview(url);
    if (result.status === "empty") {
      return errorJson(404, "empty", "No archived captures found.", {
        retryable: false,
      });
    }
    if (result.status === "unreachable") {
      return errorJson(502, "unreachable", "The archive couldn't be reached.", {
        retryable: true,
      });
    }
    return NextResponse.json(
      {
        url: result.data.url,
        months: result.data.months,
        providers: result.data.providers,
      },
      { headers: { "Cache-Control": "private, max-age=300" } },
    );
  } catch (err) {
    return classifyUpstreamError(err, "The archive couldn't be reached.");
  }
}
