import type { CoverageReport } from "@/app/api/wayback/coverage/route";
import type { DiffLine } from "./diff";
import type { SnapshotInspection } from "./inspect";
import type { AuditedLinkResult, LiveCheckOutcome } from "./live-guard";
import { getProvider } from "./providers";
import { formatDate, formatTime, triggerFileDownload } from "./utils";

function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function exportLinkAuditCsv(
  domain: string,
  timestamp: string,
  results: AuditedLinkResult[],
) {
  const header = "href,status,http_status,final_url,wayback_fallback,note";
  const rows = results.map((r) =>
    [
      r.href,
      r.status,
      r.httpStatus ?? "",
      r.finalUrl ?? "",
      r.waybackFallback ?? "",
      r.message,
    ]
      .map(sanitizeCsvCell)
      .join(","),
  );
  const safeName = domain.replace(/[^a-z0-9.-]/gi, "_");
  triggerFileDownload(
    [header, ...rows].join("\n"),
    "text/csv;charset=utf-8",
    `${safeName}-${timestamp.slice(0, 8)}-link-audit.csv`,
  );
}

export function exportComparisonReport(input: {
  url: string;
  timestampA: string;
  timestampB: string;
  providerIdA: string;
  providerIdB: string;
  inspectA: SnapshotInspection | null;
  inspectB: SnapshotInspection | null;
  diffLines: DiffLine[];
  format: "markdown" | "json";
}) {
  const provA = getProvider(input.providerIdA);
  const provB = getProvider(input.providerIdB);
  const safeName = input.url.replace(/[^a-z0-9.-]/gi, "_");

  if (input.format === "json") {
    const payload = {
      url: input.url,
      generatedAt: new Date().toISOString(),
      snapshotA: {
        timestamp: input.timestampA,
        provider: provA.id,
        providerName: provA.name,
        replayUrl: provA.replayUrl(input.timestampA, input.url),
        inspection: input.inspectA,
      },
      snapshotB: {
        timestamp: input.timestampB,
        provider: provB.id,
        providerName: provB.name,
        replayUrl: provB.replayUrl(input.timestampB, input.url),
        inspection: input.inspectB,
      },
      textDiff: input.diffLines,
    };
    triggerFileDownload(
      JSON.stringify(payload, null, 2),
      "application/json",
      `${safeName}-comparison-${input.timestampA.slice(0, 8)}-vs-${input.timestampB.slice(0, 8)}.json`,
    );
    return;
  }

  const labelA =
    input.timestampA.length >= 8
      ? `${formatDate(input.timestampA)} (${formatTime(input.timestampA)})`
      : input.timestampA;
  const labelB =
    input.timestampB.length >= 8
      ? `${formatDate(input.timestampB)} (${formatTime(input.timestampB)})`
      : input.timestampB;

  const added = input.diffLines.filter((d) => d.kind === "added").length;
  const removed = input.diffLines.filter((d) => d.kind === "removed").length;

  const lines = [
    `# ArchiveLens Comparison Report — ${input.url}`,
    "",
    `- Generated: ${new Date().toISOString().slice(0, 10)}`,
    `- Snapshot A: ${labelA} · ${provA.name}`,
    `  - Replay: ${provA.replayUrl(input.timestampA, input.url)}`,
    `- Snapshot B: ${labelB} · ${provB.name}`,
    `  - Replay: ${provB.replayUrl(input.timestampB, input.url)}`,
    "",
  ];

  if (input.inspectA && input.inspectB) {
    lines.push("## Extracted Document Summary");
    lines.push(
      `- Snapshot A: "${input.inspectA.title}" (${input.inspectA.wordCount.toLocaleString()} words, ${input.inspectA.headings.length} headings)`,
    );
    lines.push(
      `- Snapshot B: "${input.inspectB.title}" (${input.inspectB.wordCount.toLocaleString()} words, ${input.inspectB.headings.length} headings)`,
    );
    lines.push(`- Copy diff summary: +${added} added / -${removed} removed`);
    lines.push("");
    lines.push("## Line Diff");
    for (const line of input.diffLines) {
      const prefix =
        line.kind === "added" ? "+ " : line.kind === "removed" ? "- " : "  ";
      lines.push(`${prefix}${line.text}`);
    }
  } else {
    lines.push(
      "_Switch to Text diff before exporting to include line-by-line extracted copy differences._",
    );
  }

  triggerFileDownload(
    lines.join("\n"),
    "text/markdown;charset=utf-8",
    `${safeName}-comparison-${input.timestampA.slice(0, 8)}-vs-${input.timestampB.slice(0, 8)}.md`,
  );
}

export function exportCoverageDossierMarkdown(input: {
  coverage: CoverageReport;
  live: LiveCheckOutcome | null;
  archivedInspect: SnapshotInspection | null;
  baselineTimestamp: string | null;
  baselineProviderName: string | null;
}) {
  const { coverage, live, archivedInspect, baselineTimestamp, baselineProviderName } =
    input;
  const safeName = coverage.url.replace(/[^a-z0-9.-]/gi, "_");

  const lines = [
    `# ArchiveLens Cross-Archive Dossier — ${coverage.url}`,
    "",
    `- Generated: ${new Date().toISOString().slice(0, 10)}`,
    `- Archives holding copies: ${coverage.archivesWithCaptures} of ${coverage.totalArchivesChecked}`,
    `- Preserved span: ${coverage.combinedFirstCapture ? `${coverage.combinedFirstCapture.slice(0, 4)}–${coverage.combinedLastCapture?.slice(0, 4)}` : "None"}`,
    `- Indexed daily captures: ${coverage.combinedTotalCaptures.toLocaleString()}`,
    "",
    "## Provider Holdings Matrix",
    "",
    "| Archive | Country | Status | Captures | First | Last | Replay |",
    "| --- | --- | --- | ---: | --- | --- | --- |",
  ];

  for (const p of coverage.providers) {
    lines.push(
      `| ${p.name} | ${p.country} | ${p.status} | ${p.captureCount.toLocaleString()} | ${p.firstCapture ? formatDate(p.firstCapture) : "—"} | ${p.lastCapture ? formatDate(p.lastCapture) : "—"} | ${p.supportsPreview ? "Inline" : "External index"} |`,
    );
  }

  lines.push("");
  lines.push("## Live Website Check");
  lines.push("");

  if (!live) {
    lines.push("- Status: Not checked yet");
  } else if (live.status === "live") {
    lines.push(`- Status: Online (HTTP ${live.httpStatus}, ${live.latencyMs ?? 0} ms)`);
    lines.push(`- Final URL: ${live.finalUrl}`);
    lines.push(`- Live Title: ${live.inspection.title}`);
    lines.push(`- Live Word Count: ${live.inspection.wordCount.toLocaleString()}`);
  } else {
    lines.push(`- Status: ${live.status} (${live.message})`);
  }

  if (live?.status === "live" && archivedInspect && baselineTimestamp) {
    lines.push("");
    lines.push(
      `## Structural Comparison (${formatDate(baselineTimestamp)} · ${baselineProviderName ?? "Archive"} vs. Live)`,
    );
    lines.push("");
    lines.push(
      `- Archived title: ${archivedInspect.title} (${archivedInspect.wordCount.toLocaleString()} words)`,
    );
    lines.push(
      `- Live title: ${live.inspection.title} (${live.inspection.wordCount.toLocaleString()} words)`,
    );
    if (archivedInspect.structure && live.inspection.structure) {
      lines.push("");
      lines.push("| Structural element | Archived | Live | Delta |");
      lines.push("| --- | ---: | ---: | ---: |");
      for (const l of archivedInspect.structure.landmarks) {
        const liveVal =
          live.inspection.structure.landmarks.find((x) => x.tag === l.tag)
            ?.count ?? 0;
        const delta = liveVal - l.count;
        if (l.count > 0 || liveVal > 0) {
          lines.push(
            `| <${l.tag}> (${l.label}) | ${l.count} | ${liveVal} | ${delta > 0 ? `+${delta}` : delta} |`,
          );
        }
      }
      const metricPairs: [string, keyof typeof archivedInspect.structure.metrics][] = [
        ["H1 headings", "h1"],
        ["H2 headings", "h2"],
        ["Links", "links"],
        ["Images", "images"],
        ["Lists", "lists"],
        ["Tables", "tables"],
        ["Stylesheets", "stylesheets"],
        ["Scripts", "scripts"],
      ];
      for (const [label, key] of metricPairs) {
        const aVal = archivedInspect.structure.metrics[key];
        const lVal = live.inspection.structure.metrics[key];
        const delta = lVal - aVal;
        if (aVal > 0 || lVal > 0) {
          lines.push(
            `| ${label} | ${aVal} | ${lVal} | ${delta > 0 ? `+${delta}` : delta} |`,
          );
        }
      }
    }
  }

  triggerFileDownload(
    lines.join("\n"),
    "text/markdown;charset=utf-8",
    `${safeName}-archive-dossier.md`,
  );
}
