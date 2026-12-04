import type { Metadata } from "next";
import { CompareView } from "@/components/compare/compare-view";
import { StateBlock } from "@/components/ui/state-block";
import { isValidUrl, normalizeUrl } from "@/lib/wayback/utils";

export const metadata: Metadata = { title: "Compare" };

interface PageProps {
  searchParams: Promise<{
    url?: string;
    a?: string;
    b?: string;
    provider?: string;
    pa?: string;
    pb?: string;
  }>;
}

export default async function ComparePage({ searchParams }: PageProps) {
  const { url, a, b, provider, pa, pb } = await searchParams;
  const rawTarget = url ?? "apple.com";
  const valid = isValidUrl(rawTarget);
  const target = valid ? normalizeUrl(rawTarget) : rawTarget;

  return (
    <div className="mx-auto max-w-6xl px-6 py-14 sm:px-10">
      <header className="mb-12">
        <h1 className="font-serif text-4xl tracking-tight text-ink sm:text-5xl">
          Compare snapshots
        </h1>
        <p className="mt-4 max-w-lg text-sm leading-relaxed text-ink-muted">
          Place two moments in {valid ? target : "a website"}&apos;s history side by side. Drag the
          divider to reveal more of either version.
        </p>
      </header>

      {valid ? (
        <CompareView
          url={target}
          initialYearA={a}
          initialYearB={b}
          initialProviderA={pa ?? provider}
          initialProviderB={pb ?? provider}
        />
      ) : (
        <StateBlock
          title="That doesn't look like a valid website address."
          actionLabel="Search another website"
          actionHref="/"
        >
          Check the address and try again.
        </StateBlock>
      )}
    </div>
  );
}
