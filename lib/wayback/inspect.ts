export interface ExtractedLink {
  href: string;
  text: string;
}

export interface ExtractedHeading {
  level: number;
  text: string;
}

export interface StructuralLandmarkCount {
  tag: "header" | "nav" | "main" | "section" | "article" | "aside" | "footer" | "form";
  label: string;
  count: number;
}

export interface StructuralMetrics {
  h1: number;
  h2: number;
  h3: number;
  links: number;
  images: number;
  forms: number;
  lists: number;
  tables: number;
  scripts: number;
  stylesheets: number;
  wordCount: number;
}

export interface SnapshotStructure {
  landmarks: StructuralLandmarkCount[];
  metrics: StructuralMetrics;
}

export interface SnapshotInspection {
  url: string;
  timestamp: string;
  provider: string;
  title: string;
  description: string;
  lang: string;
  wordCount: number;
  headings: ExtractedHeading[];
  paragraphs: string[];
  links: ExtractedLink[];
  structure?: SnapshotStructure;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  copy: "©",
  reg: "®",
  trade: "™",
};

const LANDMARK_DEFS: {
  tag: StructuralLandmarkCount["tag"];
  label: string;
}[] = [
  { tag: "header", label: "Header" },
  { tag: "nav", label: "Navigation" },
  { tag: "main", label: "Main region" },
  { tag: "section", label: "Sections" },
  { tag: "article", label: "Articles" },
  { tag: "aside", label: "Sidebar / Aside" },
  { tag: "form", label: "Forms" },
  { tag: "footer", label: "Footer" },
];

function safeFromCodePoint(code: number): string {
  if (
    !Number.isFinite(code) ||
    code < 0x20 ||
    code > 0x10ffff ||
    (code >= 0xd800 && code <= 0xdfff)
  ) {
    return "";
  }
  return String.fromCodePoint(code);
}

function decodeEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      safeFromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      safeFromCodePoint(Number.parseInt(dec, 10)),
    )
    .replace(/&([a-zA-Z]+);/g, (match, name: string) => {
      return NAMED_ENTITIES[name.toLowerCase()] ?? match;
    });
}

function cleanText(raw: string): string {
  return decodeEntities(raw.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function stripNonContentHtml(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " ")
    .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, " ");
}

function countTagMatches(html: string, pattern: RegExp): number {
  const matches = html.match(pattern);
  return matches ? matches.length : 0;
}

function extractMetaDescription(html: string): string {
  const metaRegex = /<meta\b([^>]+)>/gi;
  let match: RegExpExecArray | null;
  while ((match = metaRegex.exec(html)) !== null) {
    const attrs = match[1];
    const nameMatch = attrs.match(
      /(?:name|property)\s*=\s*["']([^"']+)["']/i,
    );
    if (
      nameMatch &&
      ["description", "og:description"].includes(nameMatch[1].toLowerCase())
    ) {
      const contentMatch = attrs.match(/content\s*=\s*["']([^"']*)["']/i);
      if (contentMatch && contentMatch[1].trim()) {
        return cleanText(contentMatch[1]);
      }
    }
  }
  return "";
}

function validateResolvedHttpUrl(candidate: string): string | null {
  if (!candidate || candidate.length > 2048) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function cleanArchivedHref(rawHref: string, baseUrl: string): string | null {
  const trimmed = rawHref.trim();
  if (
    !trimmed ||
    trimmed.startsWith("#") ||
    /^(?:javascript|data|vbscript|file|blob|mailto|tel):/i.test(trimmed)
  ) {
    return null;
  }

  const waybackMatch = trimmed.match(
    /^(?:https?:\/\/web\.archive\.org)?\/web\/\d+(?:[a-z_]+)?\/(.+)$/i,
  );
  if (waybackMatch) {
    const inner = waybackMatch[1].trim();
    if (/^[a-z][a-z0-9+.-]*:/i.test(inner) && !/^https?:/i.test(inner)) {
      return null;
    }
    return validateResolvedHttpUrl(
      /^https?:\/\//i.test(inner) ? inner : `https://${inner}`,
    );
  }

  const arquivoMatch = trimmed.match(
    /^(?:https?:\/\/arquivo\.pt)?\/wayback\/\d+(?:[a-z_]+)?\/(.+)$/i,
  );
  if (arquivoMatch) {
    const inner = arquivoMatch[1].trim();
    if (/^[a-z][a-z0-9+.-]*:/i.test(inner) && !/^https?:/i.test(inner)) {
      return null;
    }
    return validateResolvedHttpUrl(
      /^https?:\/\//i.test(inner) ? inner : `https://${inner}`,
    );
  }

  try {
    const base = new URL(`https://${baseUrl}`);
    return validateResolvedHttpUrl(new URL(trimmed, base).toString());
  } catch {
    return null;
  }
}

export function inspectSnapshotHtml(
  html: string,
  meta: { url: string; timestamp: string; provider: string },
): SnapshotInspection {
  const truncated = html.slice(0, 1_500_000);
  const langMatch = truncated.match(/<html\b[^>]*\blang\s*=\s*["']([^"']+)["']/i);
  const lang = langMatch ? cleanText(langMatch[1]) : "";

  const titleMatch = truncated.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? cleanText(titleMatch[1]) : meta.url;
  const description = extractMetaDescription(truncated);

  const scriptCount = countTagMatches(truncated, /<script\b/gi);
  const stylesheetCount = countTagMatches(
    truncated,
    /<link\b[^>]*rel\s*=\s*["'][^"']*stylesheet[^"']*["'][^>]*>/gi,
  );

  const sanitized = stripNonContentHtml(truncated);

  const headings: ExtractedHeading[] = [];
  const headingSeen = new Set<string>();
  const headingRegex = /<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let hMatch: RegExpExecArray | null;
  while ((hMatch = headingRegex.exec(sanitized)) !== null && headings.length < 40) {
    const text = cleanText(hMatch[2]);
    if (text && text.length >= 2 && !headingSeen.has(text)) {
      headingSeen.add(text);
      headings.push({ level: Number(hMatch[1]), text });
    }
  }

  const paragraphs: string[] = [];
  const paraSeen = new Set<string>();
  const blockRegex = /<(p|li|blockquote|td)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let bMatch: RegExpExecArray | null;
  while ((bMatch = blockRegex.exec(sanitized)) !== null && paragraphs.length < 80) {
    const text = cleanText(bMatch[2]);
    if (text.length >= 24 && !paraSeen.has(text)) {
      paraSeen.add(text);
      paragraphs.push(text);
    }
  }

  if (paragraphs.length === 0) {
    const bodyMatch = sanitized.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
    const fallbackText = cleanText(bodyMatch ? bodyMatch[1] : sanitized);
    if (fallbackText) {
      for (const chunk of fallbackText.split(/(?<=[.!?])\s+/)) {
        const trimmed = chunk.trim();
        if (trimmed.length >= 20 && !paraSeen.has(trimmed)) {
          paraSeen.add(trimmed);
          paragraphs.push(trimmed);
          if (paragraphs.length >= 40) break;
        }
      }
    }
  }

  const links: ExtractedLink[] = [];
  const linkSeen = new Set<string>();
  const linkRegex = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let lMatch: RegExpExecArray | null;
  while ((lMatch = linkRegex.exec(sanitized)) !== null && links.length < 40) {
    const href = cleanArchivedHref(lMatch[1], meta.url);
    const text = cleanText(lMatch[2]);
    if (href && text && !linkSeen.has(href)) {
      linkSeen.add(href);
      links.push({ href, text: text.slice(0, 120) });
    }
  }

  const bodyOnly = sanitized.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? sanitized;
  const allBodyWords = cleanText(bodyOnly)
    .split(/\s+/)
    .filter(Boolean);

  const landmarks: StructuralLandmarkCount[] = LANDMARK_DEFS.map(({ tag, label }) => ({
    tag,
    label,
    count: countTagMatches(sanitized, new RegExp(`<${tag}\\b`, "gi")),
  }));

  const structure: SnapshotStructure = {
    landmarks,
    metrics: {
      h1: countTagMatches(sanitized, /<h1\b/gi),
      h2: countTagMatches(sanitized, /<h2\b/gi),
      h3: countTagMatches(sanitized, /<h3\b/gi),
      links: countTagMatches(sanitized, /<a\b[^>]*href\s*=/gi),
      images: countTagMatches(sanitized, /<img\b/gi),
      forms: countTagMatches(sanitized, /<form\b/gi),
      lists: countTagMatches(sanitized, /<(?:ul|ol)\b/gi),
      tables: countTagMatches(sanitized, /<table\b/gi),
      scripts: scriptCount,
      stylesheets: stylesheetCount,
      wordCount: allBodyWords.length,
    },
  };

  return {
    url: meta.url,
    timestamp: meta.timestamp,
    provider: meta.provider,
    title: title || meta.url,
    description,
    lang,
    wordCount: allBodyWords.length,
    headings,
    paragraphs,
    links,
    structure,
  };
}
