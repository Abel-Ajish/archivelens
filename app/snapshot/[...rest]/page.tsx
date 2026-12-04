import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SnapshotViewer } from "@/components/snapshot/snapshot-viewer";
import { StateBlock } from "@/components/ui/state-block";
import { getProvider } from "@/lib/wayback/providers";
import { verifyCapture } from "@/lib/wayback/server";
import {
  formatDate,
  formatTime,
  isValidTimestamp,
  isValidUrl,
  normalizeUrl,
} from "@/lib/wayback/utils";

interface PageProps {
  params: Promise<{ rest: string[] }>;
  searchParams: Promise<{ provider?: string }>;
}

function parseSnapshotParams(rest: string[]): { url: string; timestamp: string } {
  const timestamp = rest[rest.length - 1] ?? "";
  const rawUrl = rest
    .slice(0, -1)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    })
    .join("/");
  const url = isValidUrl(rawUrl) ? normalizeUrl(rawUrl) : rawUrl;
  return { url, timestamp };
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { url, timestamp } = parseSnapshotParams((await params).rest);
  if (!isValidUrl(url) || !isValidTimestamp(timestamp)) {
    return { title: "Archived snapshot" };
  }
  return { title: `${url} — ${formatDate(timestamp)}` };
}

export default async function SnapshotPage({
  params,
  searchParams,
}: PageProps) {
  const { rest } = await params;
  const { provider } = await searchParams;
  const { url, timestamp } = parseSnapshotParams(rest);

  if (!isValidTimestamp(timestamp) || !url) {
    notFound();
  }

  if (!isValidUrl(url)) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-14 sm:px-10">
        <StateBlock
          title="That doesn't look like a valid website address."
          actionLabel="Search another website"
          actionHref="/"
        >
          Check the address and try again.
        </StateBlock>
      </div>
    );
  }

  const resolvedProvider = getProvider(provider ?? null).id;
  const available = await verifyCapture(url, timestamp, resolvedProvider);
  if (available === false) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-14 sm:px-10">
        <StateBlock
          title="This snapshot isn't available."
          actionLabel="Choose another capture"
          actionHref={`/archive/${url}`}
        >
          The selected web archive doesn&apos;t have a capture at this exact
          moment.
        </StateBlock>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-6 py-14 sm:px-10">
      <nav aria-label="Breadcrumb" className="mb-10 text-sm text-ink-faint">
        <Link href="/" className="u-link hover:text-ink">
          ArchiveLens
        </Link>
        <span aria-hidden="true"> / </span>
        <Link href={`/archive/${url}`} className="u-link hover:text-ink">
          {url}
        </Link>
        <span aria-hidden="true"> / </span>
        <span className="text-ink-muted" aria-current="page">
          {formatDate(timestamp)}
        </span>
      </nav>

      <header className="mb-10 flex flex-col gap-2">
        <p className="text-xs font-medium tracking-[0.2em] text-ink-faint uppercase">
          Archived snapshot
        </p>
        <p className="font-serif text-2xl text-ink sm:text-3xl">
          {formatDate(timestamp)}
        </p>
        <p className="text-sm text-ink-muted tabular-nums">
          {formatTime(timestamp)}
        </p>
      </header>

      <SnapshotViewer
        url={url}
        timestamp={timestamp}
        provider={resolvedProvider}
      />
    </div>
  );
}
