const HOSTNAME_PATTERN = /^(?!-)([a-z0-9-]{1,63}(?<!-)\.)+[a-z]{2,}$/i;
const PRIVATE_OR_LOCAL_HOST =
  /^(localhost|.*\.local|.*\.localhost|.*\.internal|.*\.arpa)$/i;

export function normalizeUrl(input: string): string {
  let value = input.trim();
  // Strip both standard "scheme://" and Next.js path-collapsed "scheme:/"
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/+/i, "");
  value = value.split(/[?#]/)[0] ?? "";
  value = value.replace(/\/+$/, "");

  const slashIndex = value.indexOf("/");
  if (slashIndex === -1) {
    return value.toLowerCase().replace(/^www\./, "");
  }
  const host = value.slice(0, slashIndex).toLowerCase().replace(/^www\./, "");
  const path = value.slice(slashIndex);
  return `${host}${path}`;
}

function hasUnsafeHostChars(host: string): boolean {
  return /[@\\:\[\]\s\u0000-\u001f]/.test(host);
}

export function isValidUrl(input: string): boolean {
  if (!input || input.length > 2048) return false;
  if (/[\s\u0000-\u001f\\]/.test(input.trim())) return false;
  // Reject explicit non-http(s) schemes like javascript:, data:, file:, ftp:
  const schemeMatch = input.trim().match(/^([a-z][a-z0-9+.-]*):/i);
  if (schemeMatch && !["http", "https"].includes(schemeMatch[1].toLowerCase())) {
    return false;
  }
  const value = normalizeUrl(input);
  if (!value || value.length > 2048) return false;
  const host = value.split("/")[0] ?? "";
  if (!host || host.length > 253) return false;
  if (hasUnsafeHostChars(host)) return false;
  if (!host.includes(".")) return false;
  if (PRIVATE_OR_LOCAL_HOST.test(host)) return false;
  return HOSTNAME_PATTERN.test(host);
}

export function getUrlValidationError(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return "Please enter a website address.";
  if (/[\s\u0000-\u001f\\]/.test(trimmed)) {
    return "The address shouldn't contain spaces or backslashes.";
  }
  const schemeMatch = trimmed.match(/^([a-z][a-z0-9+.-]*):/i);
  if (schemeMatch && !["http", "https"].includes(schemeMatch[1].toLowerCase())) {
    return "Only http and https website addresses are supported.";
  }
  const value = normalizeUrl(trimmed);
  if (value.length > 2048) {
    return "That website address is too long.";
  }
  const host = value.split("/")[0] ?? "";
  if (hasUnsafeHostChars(host)) {
    return "Please enter a standard domain name without ports or credentials.";
  }
  if (!host.includes(".")) {
    return "That doesn't look like a valid website address. Try something like example.com.";
  }
  if (PRIVATE_OR_LOCAL_HOST.test(host) || !HOSTNAME_PATTERN.test(host)) {
    return "That doesn't look like a valid website address. Check the domain and try again.";
  }
  return null;
}

export function isValidTimestamp(timestamp: string): boolean {
  if (!/^\d{14}$/.test(timestamp)) return false;
  const year = Number(timestamp.slice(0, 4));
  const month = Number(timestamp.slice(4, 6));
  const day = Number(timestamp.slice(6, 8));
  const hour = Number(timestamp.slice(8, 10));
  const minute = Number(timestamp.slice(10, 12));
  const second = Number(timestamp.slice(12, 14));
  if (year < 1990 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  if (hour > 23 || minute > 59 || second > 59) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function yearOf(timestamp: string): number {
  return Number(timestamp.slice(0, 4));
}

export function monthOf(timestamp: string): string {
  return timestamp.slice(0, 6);
}

export function dayOf(timestamp: string): string {
  return timestamp.slice(0, 8);
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export function formatDate(timestamp: string): string {
  if (!timestamp || timestamp.length < 8) return timestamp || "Unknown date";
  const year = timestamp.slice(0, 4);
  const month = Number(timestamp.slice(4, 6));
  const day = Number(timestamp.slice(6, 8));
  const monthName = MONTHS[month - 1];
  if (!monthName || Number.isNaN(day) || day < 1 || day > 31) {
    return year || timestamp;
  }
  return `${day} ${monthName} ${year}`;
}

export function formatTime(timestamp: string): string {
  if (!timestamp || timestamp.length < 14) return "—";
  const time = timestamp.slice(8, 14);
  return `${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4, 6)} UTC`;
}

export function formatYearMonth(ym: string): string {
  if (!ym || ym.length < 6) return ym || "Unknown period";
  const year = ym.slice(0, 4);
  const month = Number(ym.slice(4, 6));
  const monthName = MONTHS[month - 1];
  if (!monthName) return year || ym;
  return `${monthName} ${year}`;
}

export function snapshotPreviewUrl(timestamp: string, url: string): string {
  return `https://web.archive.org/web/${timestamp}id_/${url}`;
}

export function snapshotOpenUrl(timestamp: string, url: string): string {
  return `https://web.archive.org/web/${timestamp}/${url}`;
}

function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function triggerFileDownload(
  content: string,
  mimeType: string,
  filename: string,
): boolean {
  if (typeof window === "undefined") return false;
  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

export function exportCaptures(
  captures: {
    timestamp: string;
    original: string;
    statuscode: string;
    mimetype: string;
    provider: string;
  }[],
  format: "json" | "csv",
): void {
  if (captures.length === 0) return;

  if (format === "json") {
    triggerFileDownload(
      JSON.stringify(captures, null, 2),
      "application/json",
      "captures.json",
    );
  } else {
    const header = "timestamp,original,statuscode,mimetype,provider";
    const rows = captures.map((c) =>
      [c.timestamp, c.original, c.statuscode, c.mimetype, c.provider]
        .map(sanitizeCsvCell)
        .join(","),
    );
    triggerFileDownload(
      [header, ...rows].join("\n"),
      "text/csv;charset=utf-8",
      "captures.csv",
    );
  }
}
