import { NextRequest, NextResponse } from "next/server";
import { ResponseSizeLimitError } from "./http";
import { providers } from "./providers";
import { CircuitBreakerOpenError } from "./retry";

export type ApiErrorCode =
  | "invalid"
  | "empty"
  | "unsupported"
  | "rate_limited"
  | "timeout"
  | "unavailable"
  | "unreachable";

export interface ApiErrorBody {
  error: ApiErrorCode;
  message: string;
  retryable: boolean;
  retryAfterSeconds?: number;
}

interface RateBucket {
  timestamps: number[];
}

const MAX_CLIENTS = 2000;
const rateBuckets = new Map<string, RateBucket>();

function extractClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "local";
}

function pruneBuckets(now: number, windowMs: number) {
  if (rateBuckets.size <= MAX_CLIENTS) return;
  for (const [key, bucket] of rateBuckets.entries()) {
    const recent = bucket.timestamps.filter((t) => now - t < windowMs);
    if (recent.length === 0) {
      rateBuckets.delete(key);
    } else {
      bucket.timestamps = recent;
    }
    if (rateBuckets.size <= MAX_CLIENTS * 0.75) break;
  }
}

export function checkRateLimit(
  request: NextRequest,
  scope: string,
  options: { maxRequests?: number; windowMs?: number } = {},
): NextResponse | null {
  const maxRequests = options.maxRequests ?? 90;
  const windowMs = options.windowMs ?? 60_000;
  const now = Date.now();
  const key = `${scope}:${extractClientIp(request)}`;

  const existing = rateBuckets.get(key) ?? { timestamps: [] };
  existing.timestamps = existing.timestamps.filter((t) => now - t < windowMs);

  if (existing.timestamps.length >= maxRequests) {
    const oldest = existing.timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((windowMs - (now - oldest)) / 1000),
    );
    rateBuckets.set(key, existing);
    return NextResponse.json(
      {
        error: "rate_limited",
        message: "Too many archive requests in a short window. Please pause briefly and retry.",
        retryable: true,
        retryAfterSeconds,
      } satisfies ApiErrorBody,
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(retryAfterSeconds),
          "X-RateLimit-Limit": String(maxRequests),
          "X-RateLimit-Remaining": "0",
        },
      },
    );
  }

  existing.timestamps.push(now);
  rateBuckets.set(key, existing);
  pruneBuckets(now, windowMs);
  return null;
}

export function errorJson(
  status: number,
  error: ApiErrorCode,
  message: string,
  extra: { retryable?: boolean; retryAfterSeconds?: number; headers?: Record<string, string> } = {},
): NextResponse {
  const body: ApiErrorBody = {
    error,
    message,
    retryable: extra.retryable ?? status >= 500,
    ...(extra.retryAfterSeconds !== undefined
      ? { retryAfterSeconds: extra.retryAfterSeconds }
      : {}),
  };
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...extra.headers,
    },
  });
}

export function isKnownProviderId(providerParam: string | null): boolean {
  if (!providerParam) return true;
  return providers.some((p) => p.id === providerParam);
}

export function classifyUpstreamError(
  err: unknown,
  fallbackMessage: string,
): NextResponse {
  if (err instanceof CircuitBreakerOpenError) {
    return errorJson(
      503,
      "unavailable",
      "An archive index is temporarily cooling down after repeated errors. Please retry in a minute.",
      { retryable: true, retryAfterSeconds: 30 },
    );
  }
  if (err instanceof ResponseSizeLimitError) {
    return errorJson(
      422,
      "unsupported",
      "The archived response was larger than the safe inspection limit.",
      { retryable: false },
    );
  }
  if (
    err instanceof Error &&
    (err.name === "TimeoutError" || err.name === "AbortError")
  ) {
    return errorJson(
      504,
      "timeout",
      "The upstream archive took too long to respond. Please try again.",
      { retryable: true },
    );
  }
  return errorJson(502, "unreachable", fallbackMessage, { retryable: true });
}
