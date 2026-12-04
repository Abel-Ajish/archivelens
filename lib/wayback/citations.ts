import type { SnapshotInspection } from "./inspect";
import { getProvider } from "./providers";
import { formatDate } from "./utils";

export type CitationStyle = "APA" | "MLA" | "Chicago" | "BibTeX";

const STOP_WORDS = new Set([
  "about",
  "after",
  "all",
  "also",
  "an",
  "and",
  "any",
  "are",
  "as",
  "at",
  "be",
  "because",
  "been",
  "before",
  "being",
  "between",
  "both",
  "but",
  "by",
  "can",
  "could",
  "did",
  "do",
  "does",
  "doing",
  "down",
  "during",
  "each",
  "few",
  "for",
  "from",
  "further",
  "had",
  "has",
  "have",
  "having",
  "her",
  "here",
  "hers",
  "him",
  "his",
  "how",
  "http",
  "https",
  "into",
  "its",
  "just",
  "like",
  "make",
  "many",
  "more",
  "most",
  "much",
  "must",
  "new",
  "not",
  "now",
  "off",
  "once",
  "only",
  "other",
  "our",
  "out",
  "over",
  "own",
  "page",
  "same",
  "see",
  "she",
  "should",
  "site",
  "some",
  "such",
  "than",
  "that",
  "the",
  "their",
  "them",
  "then",
  "there",
  "these",
  "they",
  "this",
  "those",
  "through",
  "under",
  "until",
  "very",
  "was",
  "way",
  "were",
  "what",
  "when",
  "where",
  "which",
  "while",
  "who",
  "why",
  "will",
  "with",
  "would",
  "www",
  "you",
  "your",
]);

function monthName(ts: string): string {
  const names = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const idx = Number(ts.slice(4, 6)) - 1;
  return names[idx] ?? "January";
}

function fullLongDate(ts: string): string {
  if (ts.length < 8) return ts;
  const year = ts.slice(0, 4);
  const day = Number(ts.slice(6, 8));
  return `${monthName(ts)} ${day}, ${year}`;
}

function mlaDate(ts: string): string {
  if (ts.length < 8) return ts;
  const year = ts.slice(0, 4);
  const day = Number(ts.slice(6, 8));
  return `${day} ${monthName(ts).slice(0, 3)}. ${year}`;
}

function sanitizeBibtexText(text: string): string {
  return text.replace(/[{}]/g, "").trim();
}

export function formatSnapshotCitation(
  input: {
    url: string;
    timestamp: string;
    providerId: string;
    pageTitle?: string;
  },
  style: CitationStyle,
): string {
  const provider = getProvider(input.providerId);
  const replay = provider.replayUrl(input.timestamp, input.url);
  const year = input.timestamp.slice(0, 4);
  const title = input.pageTitle?.trim() || input.url;
  const host = input.url.split("/")[0] ?? input.url;
  const today = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  if (style === "APA") {
    return `${host}. (${fullLongDate(input.timestamp)}). ${title}. Preserved by ${provider.name}. ${replay}`;
  }
  if (style === "MLA") {
    return `"${title}." ${host}, ${mlaDate(input.timestamp)}, ${provider.name}, ${replay}. Accessed ${today}.`;
  }
  if (style === "Chicago") {
    return `${host}. "${title}." Captured ${fullLongDate(input.timestamp)}. Archived by ${provider.name}. Accessed ${today}. ${replay}.`;
  }

  const key = `${host.replace(/[^a-z0-9]/gi, "")}_${input.timestamp.slice(0, 8)}`;
  return [
    `@misc{${key},`,
    `  title = {${sanitizeBibtexText(title)}},`,
    `  author = {{${sanitizeBibtexText(host)}}},`,
    `  year = {${year}},`,
    `  howpublished = {Archived by ${sanitizeBibtexText(provider.name)} on ${formatDate(input.timestamp)}},`,
    `  url = {${replay}},`,
    `  note = {Original URL: https://${input.url}}`,
    `}`,
  ].join("\n");
}

export function formatCompareCitation(
  input: {
    url: string;
    timestampA: string;
    timestampB: string;
    providerIdA: string;
    providerIdB: string;
  },
  style: CitationStyle,
): string {
  const provA = getProvider(input.providerIdA);
  const provB = getProvider(input.providerIdB);
  const labelA =
    input.timestampA.length >= 8 ? formatDate(input.timestampA) : input.timestampA;
  const labelB =
    input.timestampB.length >= 8 ? formatDate(input.timestampB) : input.timestampB;
  const host = input.url.split("/")[0] ?? input.url;
  const replayA = provA.replayUrl(input.timestampA, input.url);
  const replayB = provB.replayUrl(input.timestampB, input.url);

  if (style === "BibTeX") {
    const key = `${host.replace(/[^a-z0-9]/gi, "")}_cmp_${input.timestampA.slice(0, 4)}_${input.timestampB.slice(0, 4)}`;
    return [
      `@misc{${key},`,
      `  title = {Historical comparison of ${sanitizeBibtexText(input.url)} (${labelA} vs. ${labelB})},`,
      `  author = {{${sanitizeBibtexText(host)}}},`,
      `  year = {${input.timestampB.slice(0, 4)}},`,
      `  howpublished = {${sanitizeBibtexText(provA.name)} & ${sanitizeBibtexText(provB.name)}},`,
      `  note = {Snapshot A: ${replayA} ; Snapshot B: ${replayB}}`,
      `}`,
    ].join("\n");
  }
  if (style === "MLA") {
    return `"${input.url} — Comparison (${labelA} vs. ${labelB})." ${provA.name} (${replayA}) and ${provB.name} (${replayB}).`;
  }
  if (style === "Chicago") {
    return `${host}. Comparison of snapshots from ${labelA} (${provA.name}: ${replayA}) and ${labelB} (${provB.name}: ${replayB}).`;
  }
  return `${host}. (${input.timestampA.slice(0, 4)}–${input.timestampB.slice(0, 4)}). Historical snapshot comparison (${labelA} vs. ${labelB}). ${provA.name}: ${replayA} | ${provB.name}: ${replayB}`;
}

export interface ReadingMetrics {
  readingMinutes: number;
  avgWordsPerParagraph: number;
  internalLinkCount: number;
  externalLinkCount: number;
  topKeywords: { word: string; count: number }[];
}

export function analyzeReadingMetrics(
  inspection: SnapshotInspection,
): ReadingMetrics {
  const readingMinutes = Math.max(1, Math.round(inspection.wordCount / 220));
  const paraWords = inspection.paragraphs.reduce(
    (sum, p) => sum + p.split(/\s+/).filter(Boolean).length,
    0,
  );
  const avgWordsPerParagraph =
    inspection.paragraphs.length > 0
      ? Math.round(paraWords / inspection.paragraphs.length)
      : 0;

  const baseHost = (inspection.url.split("/")[0] ?? inspection.url)
    .toLowerCase()
    .replace(/^www\./, "");
  let internalLinkCount = 0;
  let externalLinkCount = 0;
  for (const link of inspection.links) {
    try {
      const h = new URL(link.href).hostname.toLowerCase().replace(/^www\./, "");
      if (h === baseHost || h.endsWith(`.${baseHost}`)) {
        internalLinkCount += 1;
      } else {
        externalLinkCount += 1;
      }
    } catch {
      externalLinkCount += 1;
    }
  }

  const corpus = [
    inspection.title,
    inspection.description,
    ...inspection.headings.map((h) => h.text),
    ...inspection.paragraphs,
  ]
    .join(" ")
    .toLowerCase();

  const counts = new Map<string, number>();
  for (const token of corpus.match(/[a-z][a-z0-9'-]{3,24}/g) ?? []) {
    const clean = token.replace(/^['-]+|['-]+$/g, "");
    if (clean.length < 4 || STOP_WORDS.has(clean)) continue;
    counts.set(clean, (counts.get(clean) ?? 0) + 1);
  }

  const topKeywords = [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([word, count]) => ({ word, count }));

  return {
    readingMinutes,
    avgWordsPerParagraph,
    internalLinkCount,
    externalLinkCount,
    topKeywords,
  };
}
