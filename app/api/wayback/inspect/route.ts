import { NextRequest, NextResponse } from "next/server";
import { cached, CACHE_TTL } from "@/lib/wayback/cache";
import { readResponseTextBounded } from "@/lib/wayback/http";
import { inspectSnapshotHtml, type SnapshotInspection } from "@/lib/wayback/inspect";
import { getProvider } from "@/lib/wayback/providers";
import { isValidTimestamp, isValidUrl, normalizeUrl } from "@/lib/wayback/utils";

export const dynamic = "force-dynamic";

const MAX_RESPONSE_BYTES = 1_500_000;

type InspectResult =
  | { status: "ok"; data: SnapshotInspection }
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
  const rawUrl = request.nextUrl.searchParams.get("url") ?? "";
  const timestamp = request.nextUrl.searchParams.get("timestamp") ?? "";
  const providerParam = request.nextUrl.searchParams.get("provider");

  if (!isValidUrl(rawUrl) || !isValidTimestamp(timestamp)) {
    return NextResponse.json(
      { error: "invalid", message: "Invalid website address or timestamp." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const url = normalizeUrl(rawUrl);
  const provider = getProvider(providerParam);

  if (!provider.supportsPreview) {
    return NextResponse.json(
      {
        error: "unsupported",
        message: `${provider.name} indexes metadata without full-page replay.`,
      },
      { status: 422, headers: { "Cache-Control": "no-store" } },
    );
  }

  const replayUrl = provider.replayUrl(timestamp, url);

  try {
    const result = await cached<InspectResult>(
      "inspect",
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
          return { status: "unreachable" };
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
      (item) => item.status === "ok",
    );

    if (result.status === "unsupported") {
      return NextResponse.json(
        {
          error: "unsupported",
          message: "This capture is not an HTML document.",
        },
        { status: 422, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (result.status === "unreachable") {
      return NextResponse.json(
        {
          error: "unreachable",
          message: "Couldn't retrieve this archived page right now.",
        },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(result.data, {
      headers: { "Cache-Control": "private, max-age=300" },
    });
  } catch {
    return NextResponse.json(
      {
        error: "unreachable",
        message: "Couldn't retrieve this archived page right now.",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
