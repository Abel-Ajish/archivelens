"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { copyTextToClipboard } from "@/lib/wayback/clipboard";
import { showToast } from "./toast";

interface ShareButtonProps {
  path?: string;
  label?: string;
  description?: string;
  variant?: "secondary" | "inline" | "compact";
  align?: "left" | "right";
}

export function ShareButton({
  path,
  label = "Share",
  description = "Copy this link to share this archive finding.",
  variant = "secondary",
  align = "left",
}: ShareButtonProps) {
  const [open, setOpen] = useState(false);
  const [currentHref, setCurrentHref] = useState(path ?? "");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "manual">("idle");
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const popoverId = useId();

  useEffect(() => {
    setCurrentHref(path ? `${window.location.origin}${path}` : window.location.href);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [path]);

  const resolveShareUrl = useCallback(() => {
    if (typeof window === "undefined") return path ?? "";
    return path ? `${window.location.origin}${path}` : window.location.href;
  }, [path]);

  const triggerCopy = useCallback(async (urlToCopy: string) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    const ok = await copyTextToClipboard(urlToCopy);
    if (ok) {
      setCopyState("copied");
      showToast({ title: "Copied!", detail: urlToCopy });
      timerRef.current = setTimeout(() => {
        setCopyState("idle");
      }, 2400);
      return true;
    }
    setCopyState("manual");
    return false;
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

  async function handleShareClick() {
    const full = resolveShareUrl();
    setCurrentHref(full);
    const ok = await triggerCopy(full);
    if (!ok) {
      setOpen(true);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    } else if (open) {
      setOpen(false);
    }
  }

  const triggerClassName =
    variant === "inline"
      ? "u-link inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-sienna-deep shrink-0"
      : variant === "compact"
        ? "inline-flex items-center gap-2 rounded-lg border border-warmline bg-card px-3.5 py-2 text-xs font-medium whitespace-nowrap text-ink-muted transition-colors hover:border-ink-faint hover:text-ink shrink-0"
        : "inline-flex items-center justify-center gap-2 rounded-lg border border-warmline bg-transparent px-5 py-2.5 text-sm font-medium whitespace-nowrap text-ink transition-all duration-150 hover:border-ink-faint hover:bg-sand/40 shrink-0";

  return (
    <div ref={wrapperRef} className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        onClick={handleShareClick}
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        title="Copy link to clipboard"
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
          {copyState === "copied" ? (
            <path
              d="M3.5 8.5l3 3 6-6.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : (
            <path
              d="M6.5 9.5L9.5 6.5M7.2 4.4L8.4 3.2a2.6 2.6 0 113.7 3.7l-1.2 1.2M8.8 11.6l-1.2 1.2a2.6 2.6 0 01-3.7-3.7l1.2-1.2"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>
        <span>{copyState === "copied" ? "Copied!" : label}</span>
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
              value={currentHref}
              aria-label="Shareable URL"
              onFocus={(e) => e.currentTarget.select()}
              onClick={(e) => e.currentTarget.select()}
              className="min-w-0 flex-1 rounded-lg border border-warmline bg-linen px-3 py-2 text-xs text-ink tabular-nums focus:border-sienna focus:outline-none"
            />
            <button
              type="button"
              onClick={() => triggerCopy(currentHref)}
              className="shrink-0 rounded-lg bg-sienna-deep px-3 py-2 text-xs font-medium text-card transition hover:bg-sienna-ink"
            >
              {copyState === "copied" ? "Copied!" : "Copy"}
            </button>
          </div>
          <p aria-live="polite" className="mt-2 text-[11px] text-ink-faint">
            {copyState === "copied"
              ? "Copied to clipboard."
              : "Clipboard unavailable — press Ctrl+C or Cmd+C to copy."}
          </p>
        </div>
      )}
    </div>
  );
}
