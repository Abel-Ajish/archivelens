import Link from "next/link";
import { FooterActions } from "./footer-actions";

export function Footer() {
  return (
    <footer className="border-t border-warmline/60 bg-linen">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-10">
        <div className="flex flex-wrap items-center gap-6">
          <p className="font-serif text-lg text-ink">ArchiveLens</p>
          <nav aria-label="Footer" className="flex flex-wrap items-center gap-5 text-xs text-ink-muted">
            <Link href="/timeline" className="u-link hover:text-ink">
              Timeline
            </Link>
            <Link href="/compare" className="u-link hover:text-ink">
              Compare
            </Link>
            <Link href="/saved" className="u-link hover:text-ink">
              Saved findings
            </Link>
            <Link href="/about" className="u-link hover:text-ink">
              About
            </Link>
            <FooterActions />
          </nav>
        </div>
        <p className="text-sm text-ink-muted">
          Archived content provided by the{" "}
          <a
            href="https://archive.org"
            target="_blank"
            rel="noopener noreferrer"
            className="u-link text-ink"
          >
            Internet Archive
          </a>
          .
        </p>
      </div>
    </footer>
  );
}
