"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Capture } from "@/lib/wayback/types";
import { formatDate, formatTime } from "@/lib/wayback/utils";
import { ProviderTag } from "@/components/ui/provider-tag";

interface CaptureListProps {
  url: string;
  captures: Capture[];
  selectedTimestamp?: string;
  onSelect?: (capture: Capture) => void;
  onPickCompare?: (capture: Capture) => void;
  compareTimestamps?: string[];
  preview?: boolean;
}

function CaptureRow({
  url,
  capture,
  selected,
  isComparePicked,
  onSelect,
  onPickCompare,
  preview,
}: {
  url: string;
  capture: Capture;
  selected: boolean;
  isComparePicked: boolean;
  onSelect?: (capture: Capture) => void;
  onPickCompare?: (capture: Capture) => void;
  preview: boolean;
}) {
  const [thumbOk, setThumbOk] = useState(true);
  const rowRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    if (selected) {
      rowRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [selected]);

  return (
    <li ref={rowRef} className="group relative">
      <div
        className={`flex w-full flex-wrap items-center justify-between gap-4 rounded-lg px-4 py-3.5 transition-colors ${
          selected
            ? "bg-sienna-soft/70 ring-1 ring-inset ring-sienna/35"
            : "hover:bg-sand/40"
        }`}
      >
        <button
          type="button"
          onClick={() => onSelect?.(capture)}
          className="flex min-w-0 flex-1 flex-col text-left focus:outline-none"
          aria-current={selected ? "true" : undefined}
        >
          <span className="flex items-center gap-2 text-sm font-medium text-ink">
            <span>{formatDate(capture.timestamp)}</span>
            {selected && (
              <span className="text-xs font-normal text-sienna-deep">
                · Active
              </span>
            )}
          </span>
          <span className="text-xs text-ink-muted tabular-nums">
            {formatTime(capture.timestamp)}
            {capture.mimetype ? ` · ${capture.mimetype}` : ""}
          </span>
        </button>

        <span className="flex flex-wrap items-center gap-4">
          <ProviderTag providerId={capture.provider} />
          {onPickCompare && (
            <button
              type="button"
              onClick={() => onPickCompare(capture)}
              className={`u-link text-xs whitespace-nowrap ${
                isComparePicked
                  ? "font-medium text-sienna-deep"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              {isComparePicked ? "Queued for compare" : "Compare"}
            </button>
          )}
          <Link
            href={`/snapshot/${url}/${capture.timestamp}?provider=${capture.provider}`}
            className="u-link text-sm whitespace-nowrap text-sienna-deep"
          >
            View snapshot →
          </Link>
        </span>
      </div>

      {preview && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-full left-1/2 z-20 hidden w-56 -translate-x-1/2 translate-y-2 rounded-lg border border-warmline/60 bg-card p-3 shadow-lift group-hover:block"
        >
          {thumbOk ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`https://web.archive.org/web/${capture.timestamp}im_/${url}`}
              alt=""
              referrerPolicy="no-referrer"
              className="h-28 w-full rounded-md bg-sand object-cover"
              onError={() => setThumbOk(false)}
            />
          ) : (
            <div className="flex h-28 w-full items-center justify-center rounded-md bg-sand text-xs text-ink-faint">
              No preview
            </div>
          )}
          <p className="mt-2 text-xs font-medium text-ink">
            {formatDate(capture.timestamp)}
          </p>
          <p className="text-xs text-ink-muted tabular-nums">
            {formatTime(capture.timestamp)}
          </p>
          <p className="mt-1 text-xs text-sienna-deep">Open →</p>
        </div>
      )}
    </li>
  );
}

export function CaptureList({
  url,
  captures,
  selectedTimestamp,
  onSelect,
  onPickCompare,
  compareTimestamps = [],
  preview = false,
}: CaptureListProps) {
  if (captures.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-ink-muted">
        No captures found for this period.
      </p>
    );
  }

  return (
    <ul className="divide-y divide-warmline/40" aria-label="Captures">
      {captures.map((capture) => (
        <CaptureRow
          key={`${capture.provider}-${capture.timestamp}`}
          url={url}
          capture={capture}
          selected={capture.timestamp === selectedTimestamp}
          isComparePicked={compareTimestamps.includes(capture.timestamp)}
          onSelect={onSelect}
          onPickCompare={onPickCompare}
          preview={preview}
        />
      ))}
    </ul>
  );
}
