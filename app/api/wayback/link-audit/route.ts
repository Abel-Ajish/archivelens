import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, classifyUpstreamError, errorJson } from "@/lib/wayback/api-guard";
import { checkPublicLinkStatus, type AuditedLinkResult } from "@/lib/wayback/live-guard";

export const dynamic = "force-dynamic";

const MAX_URLS = 12;
const MAX_BODY_CHARS = 32_000;

export async function POST(request: NextRequest) {
  const limited = checkRateLimit(request, "link-audit", {
    maxRequests: 30,
    windowMs: 60_000,
  });
  if (limited) return limited;

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return errorJson(400, "invalid", "Invalid request body.", { retryable: false });
  }

  if (rawBody.length > MAX_BODY_CHARS) {
    return errorJson(400, "invalid", "Link audit payload is too large.", {
      retryable: false,
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return errorJson(400, "invalid", "Request body must be valid JSON.", {
      retryable: false,
    });
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !Array.isArray((parsed as { urls?: unknown }).urls)
  ) {
    return errorJson(400, "invalid", "Expected a JSON list of URLs to audit.", {
      retryable: false,
    });
  }

  const rawList = (parsed as { urls: unknown[] }).urls;
  const uniqueUrls = [
    ...new Set(
      rawList
        .filter((item): item is string => typeof item === "string")
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && s.length <= 2048),
    ),
  ].slice(0, MAX_URLS);

  if (uniqueUrls.length === 0) {
    return errorJson(400, "invalid", "Provide at least one valid URL to audit.", {
      retryable: false,
    });
  }

  try {
    const results: AuditedLinkResult[] = [];
    const batchSize = 4;
    for (let i = 0; i < uniqueUrls.length; i += batchSize) {
      const batch = uniqueUrls.slice(i, i + batchSize);
      const checked = await Promise.all(batch.map((u) => checkPublicLinkStatus(u)));
      results.push(...checked);
    }

    return NextResponse.json(
      { results },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return classifyUpstreamError(
      err,
      "Couldn't complete link audit right now. Please try again.",
    );
  }
}
