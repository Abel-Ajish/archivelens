"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("ArchiveLens route error:", error.message);
  }, [error]);

  return (
    <div
      role="alert"
      className="mx-auto flex max-w-2xl flex-col items-center gap-4 px-6 py-24 text-center sm:px-10"
    >
      <p className="text-xs font-medium tracking-[0.2em] text-ink-faint uppercase">
        Unexpected interruption
      </p>
      <h1 className="font-serif text-3xl text-ink sm:text-4xl">
        This view encountered a problem.
      </h1>
      <p className="max-w-md text-sm leading-relaxed text-ink-muted">
        An archive request or rendering step failed unexpectedly. You can try
        loading this page again or return to search.
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
        <Button onClick={reset}>Try again</Button>
        <Button variant="secondary" href="/">
          Return home
        </Button>
      </div>
    </div>
  );
}
