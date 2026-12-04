import { lookup } from "node:dns/promises";
import net from "node:net";
import { readResponseTextBounded, ResponseSizeLimitError } from "./http";
import { inspectSnapshotHtml, type SnapshotInspection } from "./inspect";
import { isValidUrl } from "./utils";

const MAX_LIVE_BYTES = 1_500_000;
const LIVE_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;

export type LiveCheckOutcome =
  | {
      status: "live";
      httpStatus: number;
      finalUrl: string;
      latencyMs: number;
      inspection: SnapshotInspection;
    }
  | {
      status: "offline" | "non-html" | "unreachable" | "blocked";
      httpStatus: number | null;
      finalUrl: string | null;
      latencyMs: number | null;
      message: string;
    };

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true; // IETF protocol / TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateIp(address: string): boolean {
  const normalized = address.trim().toLowerCase();
  const family = net.isIP(normalized);
  if (family === 4) {
    return isPrivateIpv4(normalized);
  }
  if (family === 6) {
    if (
      normalized === "::" ||
      normalized === "::1" ||
      normalized.startsWith("fe80:") || // link-local
      normalized.startsWith("fc") || // ULA fc00::/7
      normalized.startsWith("fd") || // ULA fc00::/7
      normalized.startsWith("ff") // multicast
    ) {
      return true;
    }
    const mappedV4 = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mappedV4) {
      return isPrivateIpv4(mappedV4[1]);
    }
    return false;
  }
  return true;
}

export async function assertPublicTarget(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("invalid-url");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("blocked-protocol");
  }
  if (parsed.username || parsed.password) {
    throw new Error("blocked-credentials");
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || net.isIP(hostname) !== 0 || !isValidUrl(hostname)) {
    throw new Error("blocked-host");
  }

  const records = await lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error("dns-empty");
  }
  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new Error("blocked-private-ip");
    }
  }
  return parsed;
}

async function fetchWithSafeRedirects(startUrl: string): Promise<{
  res: Response;
  finalUrl: string;
}> {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const validated = await assertPublicTarget(currentUrl);
    const res = await fetch(validated.toString(), {
      signal: AbortSignal.timeout(LIVE_TIMEOUT_MS),
      redirect: "manual",
      headers: {
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "User-Agent": "ArchiveLens-LiveCheck/1.0 (+https://archive.org)",
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel().catch(() => undefined);
      if (!location || hop === MAX_REDIRECTS) {
        throw new Error("redirect-limit");
      }
      currentUrl = new URL(location, validated).toString();
      continue;
    }

    return { res, finalUrl: validated.toString() };
  }
  throw new Error("redirect-limit");
}

export async function inspectLiveWebsite(normalizedUrl: string): Promise<LiveCheckOutcome> {
  const startedAt = Date.now();
  const candidates = [`https://${normalizedUrl}`, `http://${normalizedUrl}`];

  let lastFailure: LiveCheckOutcome | null = null;

  for (const candidate of candidates) {
    try {
      const { res, finalUrl } = await fetchWithSafeRedirects(candidate);
      const latencyMs = Date.now() - startedAt;

      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        return {
          status: "offline",
          httpStatus: res.status,
          finalUrl,
          latencyMs,
          message: `The live site responded with HTTP ${res.status}.`,
        };
      }

      const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
      if (
        contentType &&
        !contentType.includes("html") &&
        !contentType.includes("xhtml") &&
        !contentType.includes("text/plain")
      ) {
        await res.body?.cancel().catch(() => undefined);
        return {
          status: "non-html",
          httpStatus: res.status,
          finalUrl,
          latencyMs,
          message: `The live address returned non-HTML content (${contentType.split(";")[0]}).`,
        };
      }

      const html = await readResponseTextBounded(res, MAX_LIVE_BYTES);
      if (!html.trim()) {
        return {
          status: "offline",
          httpStatus: res.status,
          finalUrl,
          latencyMs,
          message: "The live server returned an empty document.",
        };
      }

      return {
        status: "live",
        httpStatus: res.status,
        finalUrl,
        latencyMs,
        inspection: inspectSnapshotHtml(html, {
          url: normalizedUrl,
          timestamp: "live",
          provider: "live",
        }),
      };
    } catch (error) {
      if (error instanceof ResponseSizeLimitError) {
        return {
          status: "non-html",
          httpStatus: 200,
          finalUrl: candidate,
          latencyMs: Date.now() - startedAt,
          message: "The live response exceeded the 1.5 MB inspection cap.",
        };
      }
      if (
        error instanceof Error &&
        (error.message === "blocked-private-ip" ||
          error.message === "blocked-host" ||
          error.message === "blocked-protocol" ||
          error.message === "blocked-credentials")
      ) {
        return {
          status: "blocked",
          httpStatus: null,
          finalUrl: null,
          latencyMs: null,
          message: "This address resolves to a restricted or non-public network.",
        };
      }

      lastFailure = {
        status: "unreachable",
        httpStatus: null,
        finalUrl: null,
        latencyMs: Date.now() - startedAt,
        message: "The live website could not be reached or timed out.",
      };
    }
  }

  return (
    lastFailure ?? {
      status: "unreachable",
      httpStatus: null,
      finalUrl: null,
      latencyMs: Date.now() - startedAt,
      message: "The live website could not be reached.",
    }
  );
}

export interface AuditedLinkResult {
  href: string;
  status: "live" | "redirected" | "broken" | "unreachable" | "blocked";
  httpStatus: number | null;
  finalUrl: string | null;
  waybackFallback: string | null;
  message: string;
}

const LINK_AUDIT_TIMEOUT_MS = 6_000;

async function lookupWaybackFallback(targetUrl: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://archive.org/wayback/available?url=${encodeURIComponent(targetUrl)}`,
      {
        signal: AbortSignal.timeout(4000),
        headers: { Accept: "application/json" },
      },
    );
    if (!res.ok) return null;
    const text = await readResponseTextBounded(res, 64_000);
    if (!text.trim()) return null;
    const parsed = JSON.parse(text) as {
      archived_snapshots?: {
        closest?: { available?: boolean; url?: string };
      };
    };
    const closest = parsed?.archived_snapshots?.closest;
    if (closest?.available && typeof closest.url === "string") {
      try {
        const u = new URL(closest.url);
        if (u.protocol === "http:" || u.protocol === "https:") {
          return u.toString();
        }
      } catch {
        return null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function checkPublicLinkStatus(
  rawUrl: string,
): Promise<AuditedLinkResult> {
  let currentUrl = rawUrl;
  let hopCount = 0;

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const validated = await assertPublicTarget(currentUrl);
      let res = await fetch(validated.toString(), {
        method: "HEAD",
        signal: AbortSignal.timeout(LINK_AUDIT_TIMEOUT_MS),
        redirect: "manual",
        headers: {
          "User-Agent": "ArchiveLens-LinkAudit/1.0 (+https://archive.org)",
        },
      });

      if (res.status === 405 || res.status === 501) {
        await res.body?.cancel().catch(() => undefined);
        res = await fetch(validated.toString(), {
          method: "GET",
          signal: AbortSignal.timeout(LINK_AUDIT_TIMEOUT_MS),
          redirect: "manual",
          headers: {
            Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
            "User-Agent": "ArchiveLens-LinkAudit/1.0 (+https://archive.org)",
          },
        });
      }

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        await res.body?.cancel().catch(() => undefined);
        if (!location || hop === MAX_REDIRECTS) {
          return {
            href: rawUrl,
            status: "redirected",
            httpStatus: res.status,
            finalUrl: validated.toString(),
            waybackFallback: null,
            message: `Redirect chain (${res.status})`,
          };
        }
        hopCount += 1;
        currentUrl = new URL(location, validated).toString();
        continue;
      }

      const finalStatus = res.status;
      await res.body?.cancel().catch(() => undefined);
      const finalUrl = validated.toString();

      if (finalStatus >= 200 && finalStatus < 300) {
        return {
          href: rawUrl,
          status: hopCount > 0 ? "redirected" : "live",
          httpStatus: finalStatus,
          finalUrl,
          waybackFallback: null,
          message:
            hopCount > 0
              ? `Redirected (${hopCount} ${hopCount === 1 ? "hop" : "hops"}) · HTTP ${finalStatus}`
              : `Online · HTTP ${finalStatus}`,
        };
      }

      const waybackFallback = await lookupWaybackFallback(rawUrl);
      return {
        href: rawUrl,
        status: "broken",
        httpStatus: finalStatus,
        finalUrl,
        waybackFallback,
        message: `Returned HTTP ${finalStatus}`,
      };
    }

    return {
      href: rawUrl,
      status: "redirected",
      httpStatus: null,
      finalUrl: currentUrl,
      waybackFallback: null,
      message: "Stopped after 3 redirects",
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === "blocked-private-ip" ||
        error.message === "blocked-host" ||
        error.message === "blocked-protocol" ||
        error.message === "blocked-credentials" ||
        error.message === "invalid-url")
    ) {
      return {
        href: rawUrl,
        status: "blocked",
        httpStatus: null,
        finalUrl: null,
        waybackFallback: null,
        message: "Blocked non-public or invalid target address",
      };
    }

    const waybackFallback = await lookupWaybackFallback(rawUrl);
    return {
      href: rawUrl,
      status: "unreachable",
      httpStatus: null,
      finalUrl: null,
      waybackFallback,
      message: "Timed out or unreachable today",
    };
  }
}
