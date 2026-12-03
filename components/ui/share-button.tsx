"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { copyTextToClipboard } from "@/lib/wayback/clipboard";

interface ShareButtonProps {
  path: string;
  label?: string;
  description?: string;
  variant?: "secondary" | "inline";
  align?: "left" | "right";
}

export function ShareButton({
  path,
  label = "Share",
  description = "Copy this link to share this view.",
  variant = "secondary",
  align = "left",
}: ShareButtonProps) {
  const [open, setOpen] = useState(false);
  const [origin, setOrigin] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "manual">("idle");
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const popoverId = useId();

  useEffect(() => {
    setOrigin(window.location.origin);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const shareUrl = origin ? `${origin}${path}` : path;

  const triggerCopy = useCallback(async (urlToCopy: string) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    const ok = await copyTextToClipboard(urlToCopy);
    setCopyState(ok ? "copied" : "manual");
    if (ok) {
      timerRef.current = setTimeout(() => {
        setCopyState("idle");
      }, 2500);
    }
  }, []);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent) {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  async function handleToggle() {
    const next = !open;
    setOpen(next);
    if (next) {
      const full = `${window.location.origin}${path}`;
      await triggerCopy(full);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }

  const triggerClassName =
    variant === "inline"
      ? "u-link inline-flex items-center gap-1.5 text-xs text-sienna-deep"
      : "inline-flex items-center justify-center gap-2 rounded-lg border border-warmline bg-transparent px-5 py-2.5 text-sm font-medium text-ink transition-all duration-150 hover:border-ink-faint hover:bg-sand/40";

  return (
    <div ref={wrapperRef} className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
        aria-controls={popoverId}
        aria-haspopup="dialog"
        className={triggerClassName}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <path
            d="M6.5 9.5L9.5 6.5M7.2 4.4L8.4 3.2a2.6 2.6 0 113.7 3.7l-1.2 1.2M8.8 11.6l-1.2 1.2a2.6 2.6 0 01-3.7-3.7l1.2-1.2"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span>{copyState === "copied" ? "Copied" : label}</span>
      </button>

      {open && (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Share link"
          className={`absolute top-full z-30 mt-2 w-80 max-w-[calc(100vw-3rem)] rounded-xl border border-warmline bg-card p-4 text-left shadow-lift ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium tracking-wide text-ink-faint uppercase">
              Shareable link
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close share dialog"
              className="text-xs text-ink-faint hover:text-ink"
            >
              Close
            </button>
          </div>
          <p className="mt-1 text-xs text-ink-muted">{description}</p>
          <div className="mt-3 flex items-center gap-2">
            <input
              ref={inputRef}
              type="text"
              readOnly
              value={shareUrl}
              aria-label="Shareable URL"
              onFocus={(e) => e.currentTarget.select()}
              onClick={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 rounded-lg border border-warmline bg-linen px-3 py-2 text-xs text-ink tabular-nums focus:border-sienna focus:outline-none"
            />
            <button
              type="button"
              onClick={() => triggerCopy(shareUrl)}
              className="shrink-0 rounded-lg bg-sienna-deep px-3 py-2 text-xs font-medium text-card transition hover:bg-sienna-ink"
            >
              {copyState === "copied" ? "Copied" : "Copy"}
            </button>
          </div>
          <p
            aria-live="polite"
            className="mt-2 text-[11px] text-ink-faint"
          >
            {copyState === "copied"
              ? "Copied to clipboard."
              : copyState === "manual"
                ? "Clipboard unavailable — press Ctrl+C or Cmd+C to copy."
                : "Click Copy to place this URL on your clipboard."}
          </p>
        </div>
      )}
    </div>
  );
}
