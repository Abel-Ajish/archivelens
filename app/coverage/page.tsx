import type { Metadata } from "next";
import { CoverageView } from "@/components/coverage/coverage-view";
import { StateBlock } from "@/components/ui/state-block";
import { isValidUrl, normalizeUrl } from "@/lib/wayback/utils";

export const metadata: Metadata = {
  title: "Coverage & Live Check",
  description:
    "Check which global web archives preserve a website and compare archived snapshots directly against the live page.",
};

interface PageProps {
  searchParams: Promise<{ url?: string }>;
}

export default async function CoverageIndexPage({ searchParams }: PageProps) {
  const { url } = await searchParams;
  const rawTarget = url ?? "gov.uk";
  const valid = isValidUrl(rawTarget);
  const target = valid ? normalizeUrl(rawTarget) : rawTarget;

  return (
    <div className="mx-auto max-w-6xl px-6 py-14 sm:px-10">
      <header className="mb-12">
        <p className="mb-3 text-xs font-medium tracking-[0.2em] text-ink-faint uppercase">
          Cross-archive audit
        </p>
        <h1 className="max-w-2xl font-serif text-4xl tracking-tight text-ink sm:text-5xl">
          Archive coverage &amp; live check
        </h1>
        <p className="mt-4 max-w-xl text-sm leading-relaxed text-ink-muted">
          See which of our connected global archives hold captures for {valid ? target : "a site"}, export a holdings report, and compare historical copy against today&apos;s live page.
        </p>
      </header>

      {valid ? (
        <CoverageView url={target} />
      ) : (
        <StateBlock
          title="That doesn't look like a valid website address."
          actionLabel="Try gov.uk"
          actionHref="/coverage/gov.uk"
        >
          Enter a public domain name such as nasa.gov or example.com.
        </StateBlock>
      )}
    </div>
  );
}
