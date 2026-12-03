import { NextRequest, NextResponse } from "next/server";
import { fetchFromAllProviders, mergeCaptures } from "@/lib/wayback/providers";
import { cached, CACHE_TTL } from "@/lib/wayback/cache";
import { isValidUrl, normalizeUrl } from "@/lib/wayback/utils";

export const dynamic = "force-dynamic";

interface CapturesData {
  captures: ReturnType<typeof mergeCaptures>;
}

type CapturesResult =
  | { status: "ok"; data: CapturesData }
  | { status: "unreachable" };

function isValidRangeBound(value: string): boolean {
  if (!/^\d{4}(0[1-9]|1[0-2])?$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  return year >= 1990 && year <= 2100;
}

function isRangeOrdered(from: string, to: string): boolean {
  const fromNorm = from.length === 4 ? `${from}01` : from;
  const toNorm = to.length === 4 ? `${to}12` : to;
  return fromNorm <= toNorm;
}

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("url") ?? "";
  const from = request.nextUrl.searchParams.get("from") ?? "";
  const to = request.nextUrl.searchParams.get("to") ?? "";
  if (!isValidUrl(raw)) {
    return NextResponse.json(
      {
        error: "invalid",
        message: "That doesn't look like a valid website address.",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!isValidRangeBound(from) || !isValidRangeBound(to) || !isRangeOrdered(from, to)) {
    return NextResponse.json(
      { error: "invalid", message: "Invalid date range." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const url = normalizeUrl(raw);
  try {
    const result = await cached<CapturesResult>(
      "captures",
      { url, from, to },
      CACHE_TTL.captures,
      async (): Promise<CapturesResult> => {
        const results = await fetchFromAllProviders(url, {
          from,
          to,
          limit: 5000,
        });
        const responded = results.filter((r) => !r.error);
        if (responded.length === 0) return { status: "unreachable" };
        const captures = mergeCaptures(results).filter(
          (c) =>
            c.timestamp.slice(0, from.length) >= from &&
            c.timestamp.slice(0, to.length) <= to,
        );
        return { status: "ok", data: { captures } };
      },
      (res) => res.status !== "unreachable",
    );
    if (result.status === "unreachable") {
      return NextResponse.json(
        { error: "unreachable", message: "The archive couldn't be reached." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(result.data, {
      headers: { "Cache-Control": "private, max-age=60" },
    });
  } catch {
    return NextResponse.json(
      { error: "unreachable", message: "The archive couldn't be reached." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
