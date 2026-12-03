import { NextRequest, NextResponse } from "next/server";
import { fetchArchiveOverview } from "@/lib/wayback/server";
import { isValidUrl, normalizeUrl } from "@/lib/wayback/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("url") ?? "";
  if (!isValidUrl(raw)) {
    return NextResponse.json(
      {
        error: "invalid",
        message: "That doesn't look like a valid website address.",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const url = normalizeUrl(raw);
  try {
    const result = await fetchArchiveOverview(url);
    if (result.status === "empty") {
      return NextResponse.json(
        { error: "empty", message: "No archived captures found." },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (result.status === "unreachable") {
      return NextResponse.json(
        { error: "unreachable", message: "The archive couldn't be reached." },
        { status: 502, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      {
        url: result.data.url,
        months: result.data.months,
        providers: result.data.providers,
      },
      { headers: { "Cache-Control": "private, max-age=300" } },
    );
  } catch {
    return NextResponse.json(
      { error: "unreachable", message: "The archive couldn't be reached." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
