"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("ArchiveLens root error:", error.message);
  }, [error]);

  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col items-center justify-center bg-[#faf5ee] px-6 text-center font-sans text-[#3a302a]">
        <p className="text-xs font-medium tracking-[0.2em] text-[#7a6d60] uppercase">
          ArchiveLens
        </p>
        <h1 className="mt-3 font-serif text-3xl">Something went wrong.</h1>
        <p className="mt-3 max-w-md text-sm text-[#6b5e52]">
          A critical interface error occurred. Try reloading the application.
        </p>
        <div className="mt-6 flex items-center gap-3">
          <button
            type="button"
            onClick={reset}
            className="rounded-lg bg-[#a5521f] px-5 py-2.5 text-sm font-medium text-[#fffdf9]"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => window.location.assign("/")}
            className="rounded-lg border border-[#d8d0c8] px-5 py-2.5 text-sm font-medium text-[#3a302a]"
          >
            Return home
          </button>
        </div>
      </body>
    </html>
  );
}
