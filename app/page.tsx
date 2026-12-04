import Link from "next/link";
import { Button } from "@/components/ui/button";
import { HomeQuickActions } from "@/components/ui/home-quick-actions";
import { PinnedSites } from "@/components/ui/pinned-sites";
import { SearchForm } from "@/components/ui/search-form";
import { RecentSearches } from "@/components/ui/recent-searches";
import { CURATED_COMPARISONS } from "@/lib/wayback/collections";

const EXAMPLES = ["apple.com", "nasa.gov", "wikipedia.org", "archive.org"];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-6xl px-6 sm:px-10">
      <section className="flex flex-col items-center py-24 text-center sm:py-36">
        <p className="mb-6 text-xs font-medium tracking-[0.2em] text-ink-faint uppercase">
          A visual interface for web history
        </p>
        <h1 className="max-w-3xl font-serif text-5xl leading-[1.08] tracking-tight text-ink sm:text-7xl">
          See the web through time.
        </h1>
        <p className="mt-8 max-w-xl text-lg leading-relaxed text-ink-muted">
          Explore, revisit, and compare historical versions of websites
          preserved across global web archives.
        </p>

        <div className="mt-10">
          <Button href="#explore" ariaLabel="Explore an archive">
            Explore an archive
          </Button>
        </div>

        <div id="explore" className="mt-10 w-full max-w-xl scroll-mt-10">
          <SearchForm />
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
          <span className="text-sm text-ink-faint">Try an example</span>
          {EXAMPLES.map((domain) => (
            <Link
              key={domain}
              href={`/archive/${domain}`}
              className="u-link text-sm text-ink-muted hover:text-ink"
            >
              {domain}
            </Link>
          ))}
        </div>

        <HomeQuickActions />

        <RecentSearches />
      </section>

      <PinnedSites />

      <section className="border-t border-warmline/60 py-20">
        <div className="grid gap-12 sm:grid-cols-3">
          <div>
            <p className="font-serif text-xl text-ink">Explore</p>
            <p className="mt-3 text-sm leading-relaxed text-ink-muted">
              Search global web archives for any website and see its full
              capture history at a glance.
            </p>
          </div>
          <div>
            <p className="font-serif text-xl text-ink">Revisit</p>
            <p className="mt-3 text-sm leading-relaxed text-ink-muted">
              Open preserved snapshots exactly as they appeared — through the
              preserving archives&apos; own archived copies.
            </p>
          </div>
          <div>
            <p className="font-serif text-xl text-ink">Compare</p>
            <p className="mt-3 text-sm leading-relaxed text-ink-muted">
              Place two moments in a site&apos;s history side by side and watch
              the web change.
            </p>
          </div>
        </div>
        <div className="mt-14 flex justify-center">
          <Button href="/timeline" variant="secondary">
            Browse examples
          </Button>
        </div>
      </section>

      <section className="border-t border-warmline/60 py-20" aria-labelledby="curated-eras">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <p className="text-xs font-medium tracking-[0.2em] text-ink-faint uppercase">
              Curated exhibitions
            </p>
            <h2 id="curated-eras" className="mt-2 font-serif text-3xl text-ink">
              Decades side by side
            </h2>
          </div>
          <Link href="/compare" className="u-link text-sm text-sienna-deep">
            Open comparison studio →
          </Link>
        </div>

        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {CURATED_COMPARISONS.map((item) => (
            <Link
              key={item.domain}
              href={`/compare?url=${encodeURIComponent(item.domain)}&a=${item.a}&b=${item.b}`}
              className="group rounded-xl border border-warmline/70 bg-card p-6 shadow-whisper transition-colors hover:border-sienna/50"
            >
              <p className="font-serif text-xl text-ink group-hover:text-sienna-deep">
                {item.label}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                {item.detail}
              </p>
              <p className="mt-4 text-xs text-sienna-deep">Compare eras →</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
