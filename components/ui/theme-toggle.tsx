"use client";

import { useEffect, useState } from "react";
import {
  getCurrentTheme,
  setThemeMode,
  THEME_EVENT,
  THEME_STORAGE_KEY,
  toggleThemeMode,
  type ThemeMode,
} from "@/lib/wayback/theme";

export function ThemeToggle() {
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const sync = () => setTheme(getCurrentTheme());
    sync();
    setMounted(true);

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handleMediaChange = (event: MediaQueryListEvent) => {
      try {
        if (!localStorage.getItem(THEME_STORAGE_KEY)) {
          setThemeMode(event.matches ? "dark" : "light", false);
        }
      } catch {
        // Ignore storage access errors
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== THEME_STORAGE_KEY) return;
      try {
        const stored = localStorage.getItem(THEME_STORAGE_KEY);
        if (stored === "dark" || stored === "light") {
          setThemeMode(stored, false);
        } else {
          setThemeMode(media.matches ? "dark" : "light", false);
        }
      } catch {
        // Ignore storage access errors
      }
    };

    window.addEventListener(THEME_EVENT, sync);
    window.addEventListener("storage", handleStorage);
    media.addEventListener("change", handleMediaChange);
    return () => {
      window.removeEventListener(THEME_EVENT, sync);
      window.removeEventListener("storage", handleStorage);
      media.removeEventListener("change", handleMediaChange);
    };
  }, []);

  const isDark = mounted && theme === "dark";

  return (
    <button
      type="button"
      onClick={() => setTheme(toggleThemeMode())}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Switch to light mode (D)" : "Switch to dark mode (D)"}
      className="inline-flex h-9 items-center gap-2 rounded-lg border border-warmline bg-card px-3 text-xs font-medium whitespace-nowrap text-ink transition-colors duration-150 hover:border-ink-faint hover:bg-sand/50 shrink-0"
    >
      {isDark ? (
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          className="shrink-0 text-sienna"
        >
          <circle cx="8" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.4" />
          <path
            d="M8 1.5v1.3M8 13.2v1.3M1.5 8h1.3M13.2 8h1.3M3.4 3.4l.9.9M11.7 11.7l.9.9M12.6 3.4l-.9.9M4.3 11.7l-.9.9"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      ) : (
        <svg
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          className="shrink-0 text-ink-muted"
        >
          <path
            d="M13.3 9.7A5.6 5.6 0 016.3 2.7a5.6 5.6 0 107 7z"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
      <span>{isDark ? "Light" : "Dark"}</span>
    </button>
  );
}
