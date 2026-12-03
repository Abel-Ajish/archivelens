"use client";

import { openQuickSearch, openShortcutsHelp } from "@/components/ui/keyboard-shortcuts";

export function FooterActions() {
  return (
    <span className="flex flex-wrap items-center gap-4 text-xs text-ink-muted">
      <button
        type="button"
        onClick={openQuickSearch}
        className="u-link hover:text-ink"
      >
        Quick search (S)
      </button>
      <button
        type="button"
        onClick={openShortcutsHelp}
        className="u-link hover:text-ink"
      >
        Shortcuts (?)
      </button>
    </span>
  );
}
