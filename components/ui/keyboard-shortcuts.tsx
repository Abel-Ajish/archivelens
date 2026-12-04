"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { getSavedFindings, type SavedFinding } from "@/lib/wayback/bookmarks";
import { NOTABLE_ARCHIVES } from "@/lib/wayback/collections";
import { getPinnedSites } from "@/lib/wayback/history";
import { copyTextToClipboard } from "@/lib/wayback/clipboard";
import { toggleThemeMode } from "@/lib/wayback/theme";
import { getUrlValidationError, isValidUrl, normalizeUrl } from "@/lib/wayback/utils";
import { addRecentSearch } from "./recent-searches";
import { showToast } from "./toast";

export const OPEN_SEARCH_EVENT = "archivelens:open-search";
export const OPEN_SHORTCUTS_EVENT = "archivelens:open-shortcuts";

type JumpDestination = "archive" | "timeline" | "compare" | "coverage";

const SHORTCUT_GROUPS = [
  {
    title: "Navigation",
    items: [
      { keys: ["S", "/"], description: "Open Quick Search or focus address bar" },
      { keys: ["E"], description: "Go to Explore home" },
      { keys: ["T"], description: "Open Timeline (for current site if active)" },
      { keys: ["C"], description: "Open Compare (for current site if active)" },
      { keys: ["V"], description: "Open Coverage & live check (for current site)" },
      { keys: ["B"], description: "Open Saved findings & bookmarks" },
      { keys: ["R"], description: "Explore a random notable archive" },
    ],
  },
  {
    title: "Timeline & Snapshots",
    items: [
      { keys: ["←", "→"], description: "Step between older and newer captures" },
      { keys: ["G"], description: "Switch Timeline rail & Year × Month grid" },
      { keys: ["I"], description: "Toggle Snapshot Reader & outline view" },
      { keys: ["1", "2", "3"], description: "Switch Snapshot preview (Desktop / Tablet / Mobile)" },
      { keys: ["F"], description: "Toggle expanded preview height on Snapshot" },
      { keys: ["O"], description: "Open original archived page in a new tab" },
    ],
  },
  {
    title: "Compare & Interface",
    items: [
      { keys: ["M"], description: "Cycle mode (Split / Wipe / Onion skin / Text diff)" },
      { keys: ["X"], description: "Swap Snapshot A and Snapshot B" },
      { keys: ["[" , "]"], description: "Step Snapshot B to older or newer year" },
      { keys: ["L"], description: "Copy current URL to share" },
      { keys: ["D"], description: "Toggle Dark and Light mode" },
      { keys: ["?"], description: "Show or hide keyboard shortcuts" },
    ],
  },
];

function readRecentUrls(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem("archivelens-recent");
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is string => typeof item === "string" && isValidUrl(item),
    );
  } catch {
    return [];
  }
}

function isEditableElement(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT" ||
    el.isContentEditable
  );
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function extractContextUrl(
  pathname: string,
  searchParams: URLSearchParams,
): { domain: string | null; snapshotTimestamp: string | null; provider: string | null } {
  const provider = searchParams.get("provider");
  if (pathname.startsWith("/archive/")) {
    const raw = safeDecodeURIComponent(pathname.slice("/archive/".length));
    return {
      domain: isValidUrl(raw) ? normalizeUrl(raw) : null,
      snapshotTimestamp: null,
      provider,
    };
  }
  if (pathname.startsWith("/timeline/")) {
    const raw = safeDecodeURIComponent(pathname.slice("/timeline/".length));
    return {
      domain: isValidUrl(raw) ? normalizeUrl(raw) : null,
      snapshotTimestamp: null,
      provider,
    };
  }
  if (pathname.startsWith("/snapshot/")) {
    const parts = pathname.slice("/snapshot/".length).split("/").filter(Boolean);
    const ts = parts.length >= 2 ? parts[parts.length - 1] : null;
    const rawDomain = parts.slice(0, -1).map(safeDecodeURIComponent).join("/");
    return {
      domain: isValidUrl(rawDomain) ? normalizeUrl(rawDomain) : null,
      snapshotTimestamp: ts && /^\d{14}$/.test(ts) ? ts : null,
      provider,
    };
  }
  if (pathname.startsWith("/coverage/")) {
    const raw = safeDecodeURIComponent(pathname.slice("/coverage/".length));
    return {
      domain: isValidUrl(raw) ? normalizeUrl(raw) : null,
      snapshotTimestamp: null,
      provider,
    };
  }
  if (pathname.startsWith("/compare")) {
    const qUrl = searchParams.get("url") ?? "";
    return {
      domain: isValidUrl(qUrl) ? normalizeUrl(qUrl) : null,
      snapshotTimestamp: null,
      provider,
    };
  }
  return { domain: null, snapshotTimestamp: null, provider: null };
}

export function openQuickSearch() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_SEARCH_EVENT));
  }
}

export function openShortcutsHelp() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_SHORTCUTS_EVENT));
  }
}

export function KeyboardShortcuts() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [destination, setDestination] = useState<JumpDestination>("archive");
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [savedDomains, setSavedDomains] = useState<string[]>([]);
  const [pinnedDomains, setPinnedDomains] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const context = useMemo(
    () => extractContextUrl(pathname, searchParams),
    [pathname, searchParams],
  );

  const syncModalData = useCallback(() => {
    setRecent(readRecentUrls());
    const findings: SavedFinding[] = getSavedFindings();
    setSavedDomains([...new Set(findings.map((f) => f.url))].slice(0, 5));
    setPinnedDomains(getPinnedSites().slice(0, 5));
  }, []);

  const openSearchModal = useCallback(() => {
    setHelpOpen(false);
    setError(null);
    setQuery(context.domain ?? "");
    syncModalData();
    setSearchOpen(true);
  }, [context.domain, syncModalData]);

  useEffect(() => {
    const open = searchOpen || helpOpen;
    document.body.dataset.modalOpen = open ? "true" : "false";
    if (searchOpen) {
      const id = window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
      return () => window.clearTimeout(id);
    }
    return () => {
      document.body.dataset.modalOpen = "false";
    };
  }, [searchOpen, helpOpen]);

  useEffect(() => {
    const onOpenSearch = () => openSearchModal();
    const onOpenHelp = () => {
      setSearchOpen(false);
      setHelpOpen((prev) => !prev);
    };
    window.addEventListener(OPEN_SEARCH_EVENT, onOpenSearch);
    window.addEventListener(OPEN_SHORTCUTS_EVENT, onOpenHelp);
    return () => {
      window.removeEventListener(OPEN_SEARCH_EVENT, onOpenSearch);
      window.removeEventListener(OPEN_SHORTCUTS_EVENT, onOpenHelp);
    };
  }, [openSearchModal]);

  // Close overlays when route changes
  useEffect(() => {
    setSearchOpen(false);
    setHelpOpen(false);
  }, [pathname, searchParams]);

  useEffect(() => {
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        if (searchOpen || helpOpen) {
          event.preventDefault();
          setSearchOpen(false);
          setHelpOpen(false);
        }
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (searchOpen) {
          setSearchOpen(false);
        } else {
          openSearchModal();
        }
        return;
      }

      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableElement(event.target)) return;
      if (searchOpen || helpOpen) return;

      const key = event.key.toLowerCase();

      if (key === "?") {
        event.preventDefault();
        setHelpOpen(true);
        return;
      }

      if (key === "s" || event.key === "/") {
        event.preventDefault();
        const inlineInput = document.getElementById(
          "archive-url",
        ) as HTMLInputElement | null;
        if (inlineInput && inlineInput.offsetParent !== null) {
          inlineInput.focus();
          inlineInput.select();
          inlineInput.scrollIntoView({ behavior: "smooth", block: "center" });
        } else {
          openSearchModal();
        }
        return;
      }

      if (key === "e") {
        event.preventDefault();
        router.push("/");
        return;
      }

      if (key === "t") {
        event.preventDefault();
        router.push(context.domain ? `/timeline/${context.domain}` : "/timeline");
        return;
      }

      if (key === "c") {
        event.preventDefault();
        if (context.domain && context.snapshotTimestamp) {
          const qs = new URLSearchParams({
            url: context.domain,
            a: context.snapshotTimestamp,
          });
          if (context.provider) qs.set("provider", context.provider);
          router.push(`/compare?${qs.toString()}`);
        } else if (context.domain) {
          router.push(`/compare?url=${encodeURIComponent(context.domain)}`);
        } else {
          router.push("/compare");
        }
        return;
      }

      if (key === "v") {
        event.preventDefault();
        router.push(context.domain ? `/coverage/${context.domain}` : "/coverage");
        return;
      }

      if (key === "b") {
        event.preventDefault();
        router.push("/saved");
        return;
      }

      if (key === "d") {
        event.preventDefault();
        toggleThemeMode();
        return;
      }

      if (key === "l") {
        event.preventDefault();
        const currentUrl = window.location.href;
        void copyTextToClipboard(currentUrl).then((ok) => {
          if (ok) {
            showToast({ title: "Copied!", detail: currentUrl });
          }
        });
        return;
      }

      if (key === "r") {
        event.preventDefault();
        const pool = NOTABLE_ARCHIVES.filter((item) => item.domain !== context.domain);
        const pick = pool[Math.floor(Math.random() * pool.length)] ?? NOTABLE_ARCHIVES[0];
        addRecentSearch(pick.domain);
        router.push(`/archive/${pick.domain}`);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [context, helpOpen, openSearchModal, router, searchOpen]);

  function navigateToTarget(rawDomain: string, dest: JumpDestination = destination) {
    const validation = getUrlValidationError(rawDomain);
    if (validation) {
      setError(validation);
      return;
    }
    const normalized = normalizeUrl(rawDomain);
    addRecentSearch(normalized);
    setSearchOpen(false);
    if (dest === "timeline") {
      router.push(`/timeline/${normalized}`);
    } else if (dest === "compare") {
      router.push(`/compare?url=${encodeURIComponent(normalized)}`);
    } else if (dest === "coverage") {
      router.push(`/coverage/${normalized}`);
    } else {
      router.push(`/archive/${normalized}`);
    }
  }

  function handleSearchSubmit(event: FormEvent) {
    event.preventDefault();
    navigateToTarget(query, destination);
  }

  return (
    <>
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-ink/40 px-4 pt-20 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-search-title"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-xl rounded-xl border border-warmline bg-card p-6 shadow-lift"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4">
              <h2
                id="quick-search-title"
                className="font-serif text-2xl text-ink"
              >
                Jump to an archive
              </h2>
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="u-link text-xs text-ink-faint hover:text-ink"
              >
                Close (Esc)
              </button>
            </div>

            <form onSubmit={handleSearchSubmit} noValidate className="mt-4">
              <div className="flex flex-col gap-3 sm:flex-row">
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Enter a website URL (e.g. nasa.gov)"
                  aria-label="Website address"
                  autoComplete="url"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  className="flex-1 rounded-lg border border-warmline bg-linen px-4 py-2.5 text-base text-ink placeholder:text-ink-faint focus:border-sienna focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-sienna-deep px-5 py-2.5 text-sm font-medium whitespace-nowrap text-card shadow-whisper transition-colors hover:bg-sienna-ink"
                >
                  Open
                </button>
              </div>
              {error && (
                <p role="alert" className="mt-2 text-xs text-rose">
                  {error}
                </p>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div
                  className="inline-flex items-center gap-1 rounded-lg border border-warmline bg-parchment p-1"
                  role="tablist"
                  aria-label="Destination view"
                >
                  {(
                    [
                      { id: "archive", label: "Archive overview" },
                      { id: "timeline", label: "Timeline" },
                      { id: "compare", label: "Compare" },
                      { id: "coverage", label: "Coverage" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={destination === item.id}
                      onClick={() => setDestination(item.id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                        destination === item.id
                          ? "bg-card text-ink shadow-whisper"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const pick =
                      NOTABLE_ARCHIVES[
                        Math.floor(Math.random() * NOTABLE_ARCHIVES.length)
                      ];
                    navigateToTarget(pick.domain, destination);
                  }}
                  className="u-link text-xs text-sienna-deep"
                >
                  Surprise me →
                </button>
              </div>
            </form>

            {(recent.length > 0 || savedDomains.length > 0 || pinnedDomains.length > 0) && (
              <div className="mt-5 grid gap-5 border-t border-warmline/60 pt-4 sm:grid-cols-3">
                {pinnedDomains.length > 0 && (
                  <div>
                    <p className="text-xs font-medium tracking-wide text-ink-faint uppercase">
                      Pinned sites
                    </p>
                    <ul className="mt-2 flex flex-col gap-1.5">
                      {pinnedDomains.map((domain) => (
                        <li key={domain}>
                          <button
                            type="button"
                            onClick={() => navigateToTarget(domain, destination)}
                            className="u-link text-sm text-ink-muted hover:text-ink"
                          >
                            {domain}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {recent.length > 0 && (
                  <div>
                    <p className="text-xs font-medium tracking-wide text-ink-faint uppercase">
                      Recent searches
                    </p>
                    <ul className="mt-2 flex flex-col gap-1.5">
                      {recent.map((domain) => (
                        <li key={domain}>
                          <button
                            type="button"
                            onClick={() => navigateToTarget(domain, destination)}
                            className="u-link text-sm text-ink-muted hover:text-ink"
                          >
                            {domain}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {savedDomains.length > 0 && (
                  <div>
                    <p className="text-xs font-medium tracking-wide text-ink-faint uppercase">
                      From saved findings
                    </p>
                    <ul className="mt-2 flex flex-col gap-1.5">
                      {savedDomains.map((domain) => (
                        <li key={domain}>
                          <button
                            type="button"
                            onClick={() => navigateToTarget(domain, destination)}
                            className="u-link text-sm text-ink-muted hover:text-ink"
                          >
                            {domain}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <div className="mt-5 border-t border-warmline/60 pt-3">
              <p className="text-xs font-medium tracking-wide text-ink-faint uppercase">
                Notable archives
              </p>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
                {NOTABLE_ARCHIVES.slice(0, 6).map((site) => (
                  <button
                    key={site.domain}
                    type="button"
                    onClick={() => navigateToTarget(site.domain, destination)}
                    className="u-link text-xs text-ink-muted hover:text-ink"
                  >
                    {site.domain}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {helpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 px-4 py-8 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="shortcuts-help-title"
          onClick={() => setHelpOpen(false)}
        >
          <div
            className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-warmline bg-card p-6 shadow-lift sm:p-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-warmline/60 pb-4">
              <div>
                <h2
                  id="shortcuts-help-title"
                  className="font-serif text-2xl text-ink sm:text-3xl"
                >
                  Keyboard shortcuts
                </h2>
                <p className="mt-1 text-sm text-ink-muted">
                  Navigate timelines, snapshots, and comparisons without leaving the keyboard.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="u-link text-xs text-ink-faint hover:text-ink"
              >
                Close (Esc)
              </button>
            </div>

            <div className="mt-6 grid gap-8 sm:grid-cols-2">
              {SHORTCUT_GROUPS.map((group) => (
                <section key={group.title}>
                  <h3 className="text-xs font-medium tracking-[0.15em] text-ink-faint uppercase">
                    {group.title}
                  </h3>
                  <dl className="mt-3 flex flex-col gap-2.5">
                    {group.items.map((item) => (
                      <div
                        key={item.description}
                        className="flex items-center justify-between gap-4 text-sm"
                      >
                        <dt className="text-ink-muted">{item.description}</dt>
                        <dd className="flex shrink-0 items-center gap-1">
                          {item.keys.map((k) => (
                            <kbd
                              key={k}
                              className="min-w-6 rounded border border-warmline bg-linen px-1.5 py-0.5 text-center font-mono text-xs text-ink"
                            >
                              {k}
                            </kbd>
                          ))}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}

              <section>
                <h3 className="text-xs font-medium tracking-[0.15em] text-ink-faint uppercase">
                  Quick links
                </h3>
                <div className="mt-3 flex flex-col gap-2 text-sm">
                  <Link href="/" className="u-link w-fit text-sienna-deep">
                    Explore home
                  </Link>
                  <Link href="/timeline" className="u-link w-fit text-sienna-deep">
                    Historical timelines
                  </Link>
                  <Link href="/compare" className="u-link w-fit text-sienna-deep">
                    Compare snapshots
                  </Link>
                  <Link href="/coverage" className="u-link w-fit text-sienna-deep">
                    Coverage &amp; live check
                  </Link>
                  <Link href="/saved" className="u-link w-fit text-sienna-deep">
                    Saved findings
                  </Link>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
