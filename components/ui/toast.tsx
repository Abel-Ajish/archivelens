"use client";

import { useEffect, useRef, useState } from "react";

export const TOAST_EVENT = "archivelens:toast";

export interface ToastPayload {
  title: string;
  detail?: string;
  durationMs?: number;
}

interface ActiveToast extends ToastPayload {
  id: number;
}

export function showToast(payload: string | ToastPayload) {
  if (typeof window === "undefined") return;
  const normalized: ToastPayload =
    typeof payload === "string" ? { title: payload } : payload;
  window.dispatchEvent(new CustomEvent<ToastPayload>(TOAST_EVENT, { detail: normalized }));
}

export function ToastRegion() {
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idRef = useRef(0);

  useEffect(() => {
    function handleToast(event: Event) {
      const custom = event as CustomEvent<ToastPayload>;
      const payload = custom.detail;
      if (!payload || !payload.title) return;

      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }

      const id = ++idRef.current;
      setToast({ ...payload, id });

      const timeout = payload.durationMs ?? 2600;
      timerRef.current = setTimeout(() => {
        setToast((current) => (current?.id === id ? null : current));
      }, timeout);
    }

    window.addEventListener(TOAST_EVENT, handleToast);
    return () => {
      window.removeEventListener(TOAST_EVENT, handleToast);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!toast) return null;

  return (
    <div
      className="pointer-events-none fixed right-6 bottom-6 left-6 z-50 flex justify-end sm:left-auto"
      aria-live="polite"
      aria-atomic="true"
    >
      <div
        role="status"
        className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-warmline bg-ink px-4 py-3 text-card shadow-lift transition-all duration-150"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          className="mt-0.5 shrink-0 text-sienna"
        >
          <path
            d="M3.5 8.5l3 3 6-6.5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium leading-snug text-card">{toast.title}</p>
          {toast.detail && (
            <p className="mt-0.5 truncate text-xs text-card/75 tabular-nums">
              {toast.detail}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => setToast(null)}
          aria-label="Dismiss notification"
          className="shrink-0 text-xs text-card/70 transition-colors hover:text-card"
        >
          Close
        </button>
      </div>
    </div>
  );
}
