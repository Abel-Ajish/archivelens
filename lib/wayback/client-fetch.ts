export type ClientErrorKind =
  | "invalid"
  | "empty"
  | "unsupported"
  | "rate_limited"
  | "timeout"
  | "offline"
  | "unreachable";

export class ApiClientError extends Error {
  readonly kind: ClientErrorKind;
  readonly status: number;
  readonly retryable: boolean;
  readonly retryAfterSeconds?: number;

  constructor(
    kind: ClientErrorKind,
    message: string,
    status: number,
    retryable: boolean,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.kind = kind;
    this.status = status;
    this.retryable = retryable;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function describeClientError(
  error: unknown,
  fallback = "Couldn't load archive data right now.",
): {
  kind: ClientErrorKind;
  message: string;
  retryable: boolean;
  retryAfterSeconds?: number;
} {
  if (error instanceof ApiClientError) {
    return {
      kind: error.kind,
      message: error.message,
      retryable: error.retryable,
      retryAfterSeconds: error.retryAfterSeconds,
    };
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return {
      kind: "offline",
      message: "You appear to be offline. Check your connection and retry.",
      retryable: true,
    };
  }
  return {
    kind: "unreachable",
    message: fallback,
    retryable: true,
  };
}

interface RawApiErrorPayload {
  error?: string;
  message?: string;
  retryable?: boolean;
  retryAfterSeconds?: number;
}

function mapStatusToKind(status: number, serverCode?: string): ClientErrorKind {
  if (serverCode === "rate_limited" || status === 429) return "rate_limited";
  if (serverCode === "invalid" || status === 400) return "invalid";
  if (serverCode === "empty" || status === 404) return "empty";
  if (serverCode === "unsupported" || status === 422) return "unsupported";
  if (serverCode === "timeout" || status === 504) return "timeout";
  return "unreachable";
}

export async function fetchApiJson<T>(
  url: string,
  options: {
    signal?: AbortSignal;
    timeoutMs?: number;
    method?: "GET" | "POST";
    body?: string;
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new ApiClientError(
      "offline",
      "You appear to be offline. Reconnect to reach the archive.",
      0,
      true,
    );
  }

  const timeoutMs = options.timeoutMs ?? 22_000;
  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }

  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const res = await fetch(url, {
      method: options.method ?? "GET",
      body: options.body,
      headers: options.headers,
      signal: controller.signal,
    });

    const rawText = await res.text();
    let parsed: unknown = null;
    if (rawText.trim()) {
      try {
        parsed = JSON.parse(rawText) as unknown;
      } catch {
        parsed = null;
      }
    }

    if (!res.ok) {
      const payload =
        parsed && typeof parsed === "object"
          ? (parsed as RawApiErrorPayload)
          : null;
      const kind = mapStatusToKind(res.status, payload?.error);
      const retryHeader = res.headers.get("retry-after");
      const parsedRetry = retryHeader ? Number.parseInt(retryHeader, 10) : NaN;
      const retryAfterSeconds =
        payload?.retryAfterSeconds ??
        (Number.isFinite(parsedRetry) && parsedRetry > 0 ? parsedRetry : undefined);

      let defaultMessage = "The archive service couldn't complete this request.";
      if (kind === "rate_limited") {
        defaultMessage = retryAfterSeconds
          ? `Too many requests in a short window. Try again in ${retryAfterSeconds}s.`
          : "Too many requests in a short window. Pause briefly and retry.";
      } else if (kind === "timeout") {
        defaultMessage = "The archive index took too long to respond. Try again.";
      } else if (kind === "empty") {
        defaultMessage = "No archived captures matched this request.";
      } else if (kind === "invalid") {
        defaultMessage = "Invalid website address or request parameters.";
      } else if (kind === "unsupported") {
        defaultMessage = "This snapshot cannot be inspected as HTML.";
      }

      throw new ApiClientError(
        kind,
        payload?.message || defaultMessage,
        res.status,
        payload?.retryable ?? res.status >= 500,
        retryAfterSeconds,
      );
    }

    if (parsed === null) {
      throw new ApiClientError(
        "unreachable",
        "The server returned an unexpected non-JSON response.",
        res.status,
        true,
      );
    }

    return parsed as T;
  } catch (error) {
    if (error instanceof ApiClientError) {
      throw error;
    }
    if (options.signal?.aborted && !timedOut) {
      throw error;
    }
    if (timedOut) {
      throw new ApiClientError(
        "timeout",
        "The request timed out before the archive responded.",
        504,
        true,
      );
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      throw new ApiClientError(
        "offline",
        "Connection dropped while contacting the archive.",
        0,
        true,
      );
    }
    throw new ApiClientError(
      "unreachable",
      "Couldn't reach the archive service. Please try again.",
      502,
      true,
    );
  } finally {
    clearTimeout(timeoutId);
    options.signal?.removeEventListener("abort", onCallerAbort);
  }
}
