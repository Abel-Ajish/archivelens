export class ResponseSizeLimitError extends Error {
  constructor(limitBytes: number) {
    super(`Upstream response exceeded ${limitBytes} byte limit`);
    this.name = "ResponseSizeLimitError";
  }
}

export async function readResponseTextBounded(
  res: Response,
  maxBytes: number,
  options: { throwOnExceed?: boolean } = {},
): Promise<string> {
  const { throwOnExceed = false } = options;

  const contentLengthHeader = res.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (throwOnExceed && Number.isFinite(contentLength) && contentLength > maxBytes) {
      await res.body?.cancel().catch(() => undefined);
      throw new ResponseSizeLimitError(maxBytes);
    }
  }

  if (!res.body) {
    const text = await res.text();
    if (throwOnExceed && text.length > maxBytes) {
      throw new ResponseSizeLimitError(maxBytes);
    }
    return text.slice(0, maxBytes);
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done || !value) break;

      const remaining = maxBytes - total;
      if (value.byteLength > remaining) {
        if (throwOnExceed) {
          throw new ResponseSizeLimitError(maxBytes);
        }
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        break;
      }

      chunks.push(value);
      total += value.byteLength;
      if (total >= maxBytes) {
        if (!throwOnExceed) break;
      }
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(combined);
}
