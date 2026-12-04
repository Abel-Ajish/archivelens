import type { Metadata } from "next";
import Link from "next/link";
import { TimelineSection } from "@/components/timeline/timeline-section";
import { PinSiteButton } from "@/components/ui/pin-site-button";
import { ShareButton } from "@/components/ui/share-button";
import { StateBlock } from "@/components/ui/state-block";
import { isValidUrl, normalizeUrl } from "@/lib/wayback/utils";

interface PageProps {
  params: Promise<{ url: string[] }>;
}

const CURATED_SITES = ["apple.com", "nasa.gov", "wikipedia.org", "archive.org"];

function parseTimelineUrl(segments: string[]): string {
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
  const url = parseTimelineUrl((await params).url);
  return {
    title: isValidUrl(url) ? `Timeline — ${url}` : "Timeline — Invalid address",
  };
}

export default async function TimelinePage({ params }: PageProps) {
  const url = parseTimelineUrl((await params).url);
  const valid = isValidUrl(url);

  return (
    <div className="mx-auto max-w-6xl px-6 py-14 sm:px-10">
      <header className="mb-12 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-4">
            <h1 className="font-serif text-4xl tracking-tight text-ink sm:text-5xl">
              Website history
            </h1>
            {valid && (
              <div className="flex items-center gap-2">
                <PinSiteButton url={url} />
                <ShareButton
                  variant="compact"
                  description={`Direct link to the timeline for ${url}.`}
                />
              </div>
            )}
          </div>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-ink-muted">
            {valid
              ? `Explore captures of ${url} chronologically — by year, by month, and by individual snapshot.`
              : "Explore archived websites chronologically — by year, by month, and by individual snapshot."}
          </p>
        </div>

        <nav
          aria-label="Featured sites"
          className="flex flex-wrap items-center gap-4 text-sm"
        >
          <span className="text-xs text-ink-faint">Switch site</span>
          {CURATED_SITES.map((site) => (
            <Link
              key={site}
              href={`/timeline/${site}`}
              aria-current={site === url ? "page" : undefined}
              className={`u-link ${
                site === url
                  ? "font-medium text-sienna-deep"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              {site}
            </Link>
          ))}
        </nav>
      </header>

      {valid ? (
        <TimelineSection url={url} showMetadata={false} yearFilter preview />
      ) : (
        <StateBlock
          title="That doesn't look like a valid website address."
          actionLabel="Explore apple.com timeline"
          actionHref="/timeline/apple.com"
        >
          Check the address or choose one of the featured sites above.
        </StateBlock>
      )}
    </div>
  );
}
