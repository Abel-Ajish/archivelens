import type { Metadata } from "next";
import Link from "next/link";
import { TimelineSection } from "@/components/timeline/timeline-section";
import { PinSiteButton } from "@/components/ui/pin-site-button";
import { RecentSearchTracker } from "@/components/ui/recent-searches";
import { SearchForm } from "@/components/ui/search-form";
import { ShareButton } from "@/components/ui/share-button";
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
  return { title: isValidUrl(url) ? url : "Invalid website address" };
}

export default async function ArchivePage({ params }: PageProps) {
  const url = parseArchiveUrl((await params).url);
  const valid = isValidUrl(url);

  return (
    <div className="mx-auto max-w-6xl px-6 py-14 sm:px-10">
      {valid && <RecentSearchTracker url={url} />}
      <nav aria-label="Breadcrumb" className="mb-10 text-sm text-ink-faint">
        <Link href="/" className="u-link hover:text-ink">
          ArchiveLens
        </Link>
        <span aria-hidden="true"> / </span>
        <span className="text-ink-muted" aria-current="page">
          {valid ? url : "Invalid address"}
        </span>
      </nav>

      {valid ? (
        <>
          <div className="mb-12 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex flex-wrap items-center gap-4">
              <h1 className="font-serif text-4xl tracking-tight text-ink sm:text-5xl">
                {url}
              </h1>
              <div className="flex items-center gap-2">
                <PinSiteButton url={url} />
                <ShareButton
                  variant="compact"
                  description={`Direct link to the archive history for ${url}.`}
                />
              </div>
            </div>
            <div className="w-full max-w-md">
              <SearchForm initialValue={url} compact />
            </div>
          </div>

          <TimelineSection url={url} />
        </>
      ) : (
        <StateBlock
          title="That doesn't look like a valid website address."
          actionLabel="Search another website"
          actionHref="/"
        >
          Check the address and try again with a domain such as example.com.
        </StateBlock>
      )}
    </div>
  );
}
