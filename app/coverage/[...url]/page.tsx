import type { Metadata } from "next";
import Link from "next/link";
import { CoverageView } from "@/components/coverage/coverage-view";
import { StateBlock } from "@/components/ui/state-block";
import { isValidUrl, normalizeUrl } from "@/lib/wayback/utils";

interface PageProps {
  params: Promise<{ url: string[] }>;
}

function parseArchiveUrl(segments: string[]): string {
  const joined = segments
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    })
    .join("/");
  return isValidUrl(joined) ? normalizeUrl(joined) : joined;
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const url = parseArchiveUrl((await params).url);
  return {
    title: isValidUrl(url) ? `${url} · Coverage` : "Invalid website address",
  };
}

export default async function CoverageUrlPage({ params }: PageProps) {
  const url = parseArchiveUrl((await params).url);
  const valid = isValidUrl(url);

  return (
    <div className="mx-auto max-w-6xl px-6 py-14 sm:px-10">
      <nav aria-label="Breadcrumb" className="mb-10 text-sm text-ink-faint">
        <Link href="/" className="u-link hover:text-ink">
          ArchiveLens
        </Link>
        <span aria-hidden="true"> / </span>
        <Link href="/coverage" className="u-link hover:text-ink">
          Coverage
        </Link>
        <span aria-hidden="true"> / </span>
        <span className="text-ink-muted" aria-current="page">
          {valid ? url : "Invalid address"}
        </span>
      </nav>

      <header className="mb-10">
        <h1 className="max-w-2xl font-serif text-4xl tracking-tight text-ink sm:text-5xl">
          {valid ? url : "Invalid website address"}
        </h1>
        {valid && (
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-ink-muted">
            Holdings across 12 live archive indexes and comparison with today&apos;s live page.
          </p>
        )}
      </header>

      {valid ? (
        <CoverageView url={url} />
      ) : (
        <StateBlock
          title="That doesn't look like a valid website address."
          actionLabel="Check gov.uk instead"
          actionHref="/coverage/gov.uk"
        >
          Check the address and try again with a public domain name such as nasa.gov.
        </StateBlock>
      )}
    </div>
  );
}
