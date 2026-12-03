import type { Metadata } from "next";
import { SavedFindingsView } from "@/components/saved/saved-findings-view";

export const metadata: Metadata = { title: "Saved findings" };

export default function SavedPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-14 sm:px-10">
      <header className="mb-12">
        <p className="mb-3 text-xs font-medium tracking-[0.2em] text-ink-faint uppercase">
          Collection
        </p>
        <h1 className="font-serif text-4xl tracking-tight text-ink sm:text-5xl">
          Saved findings
        </h1>
        <p className="mt-4 max-w-lg text-sm leading-relaxed text-ink-muted">
          Your bookmarked snapshots and side-by-side comparisons, stored locally
          in this browser with editable research notes.
        </p>
      </header>

      <SavedFindingsView />
    </div>
  );
}
