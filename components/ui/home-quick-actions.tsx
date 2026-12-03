"use client";

import { useRouter } from "next/navigation";
import { openShortcutsHelp } from "@/components/ui/keyboard-shortcuts";
import { addRecentSearch } from "@/components/ui/recent-searches";
import { NOTABLE_ARCHIVES } from "@/lib/wayback/collections";

export function HomeQuickActions() {
  const router = useRouter();

  function openSurprise() {
    const pick =
      NOTABLE_ARCHIVES[Math.floor(Math.random() * NOTABLE_ARCHIVES.length)] ??
      NOTABLE_ARCHIVES[0];
    addRecentSearch(pick.domain);
    router.push(`/archive/${pick.domain}`);
  }

  return (
    <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-ink-faint">
      <button
        type="button"
        onClick={openSurprise}
        className="u-link font-medium text-sienna-deep"
      >
        Surprise me (R) →
      </button>
      <span aria-hidden="true">·</span>
      <span className="hidden sm:inline">
        Press{" "}
        <kbd className="rounded border border-warmline bg-card px-1.5 py-0.5 font-mono text-[10px] text-ink">
          S
        </kbd>{" "}
        search ·{" "}
        <kbd className="rounded border border-warmline bg-card px-1.5 py-0.5 font-mono text-[10px] text-ink">
          C
        </kbd>{" "}
        compare ·{" "}
        <kbd className="rounded border border-warmline bg-card px-1.5 py-0.5 font-mono text-[10px] text-ink">
          B
        </kbd>{" "}
        bookmarks
      </span>
      <button
        type="button"
        onClick={openShortcutsHelp}
        className="u-link hover:text-ink"
      >
        All shortcuts (?)
      </button>
    </div>
  );
}
