import { Button } from "@/components/ui/button";

export default function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center gap-4 px-6 py-24 text-center sm:px-10">
      <p className="text-xs font-medium tracking-[0.2em] text-ink-faint uppercase">
        404
      </p>
      <h1 className="font-serif text-4xl text-ink sm:text-5xl">
        Page not found.
      </h1>
      <p className="max-w-md text-sm leading-relaxed text-ink-muted">
        The requested route or snapshot address doesn&apos;t match a valid
        archive view.
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
        <Button href="/">Explore archives</Button>
        <Button variant="secondary" href="/timeline">
          Browse examples
        </Button>
      </div>
    </div>
  );
}
