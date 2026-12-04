import type { Metadata } from "next";
import { SourcesDirectory } from "@/components/sources/sources-directory";

export const metadata: Metadata = {
  title: "Archive Sources",
  description:
    "Directory of national libraries, independent archives, and live web preservation initiatives linked to ArchiveLens.",
};

export default function SourcesPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-14 sm:px-10">
      <header className="mb-12">
        <p className="mb-4 text-xs font-medium tracking-[0.2em] text-ink-faint uppercase">
          Global Directory
        </p>
        <h1 className="font-serif text-4xl tracking-tight text-ink sm:text-5xl">
          Web archive sources
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-ink-muted">
          ArchiveLens queries multiple live public web archives in parallel and
          catalogs national libraries, university collections, and independent
          preservation projects around the world with direct links to each
          institution.
        </p>
      </header>

      <SourcesDirectory />
    </div>
  );
}
