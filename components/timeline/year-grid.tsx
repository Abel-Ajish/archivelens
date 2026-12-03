"use client";

import type { YearDensity } from "./year-strip";

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

interface YearGridProps {
  years: YearDensity[];
  selectedMonth?: string;
  onSelect: (month: string) => void;
}

export function YearGrid({ years, selectedMonth, onSelect }: YearGridProps) {
  if (years.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-ink-muted">
        No capture data available.
      </p>
    );
  }

  return (
    <div className="warm-scroll max-h-[360px] overflow-auto rounded-xl border border-warmline/60 bg-card shadow-whisper">
      <table className="w-full border-collapse text-left text-xs">
        <thead className="sticky top-0 z-10 border-b border-warmline/60 bg-parchment text-ink-faint">
          <tr>
            <th scope="col" className="px-4 py-2.5 font-medium">
              Year
            </th>
            {MONTH_LABELS.map((label) => (
              <th
                key={label}
                scope="col"
                className="px-2 py-2.5 text-center font-medium"
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-warmline/35">
          {[...years].reverse().map(({ year, months }) => {
            const monthSet = new Set(months);
            return (
              <tr key={year} className="hover:bg-sand/25">
                <th
                  scope="row"
                  className="px-4 py-2 font-medium text-ink tabular-nums"
                >
                  {year}
                </th>
                {MONTH_LABELS.map((label, idx) => {
                  const mm = String(idx + 1).padStart(2, "0");
                  const ym = `${year}${mm}`;
                  const hasData = monthSet.has(ym);
                  const isSelected = ym === selectedMonth;
                  return (
                    <td key={mm} className="px-1.5 py-1.5 text-center">
                      {hasData ? (
                        <button
                          type="button"
                          onClick={() => onSelect(ym)}
                          aria-label={`${label} ${year}`}
                          aria-pressed={isSelected}
                          title={`View captures for ${label} ${year}`}
                          className={`mx-auto flex h-6 w-8 items-center justify-center rounded text-[11px] font-medium tabular-nums transition-colors ${
                            isSelected
                              ? "bg-sienna-deep text-card shadow-whisper"
                              : "bg-sienna-soft/75 text-sienna-deep hover:bg-sienna/30"
                          }`}
                        >
                          {mm}
                        </button>
                      ) : (
                        <span
                          aria-hidden="true"
                          className="mx-auto block h-1 w-1 rounded-full bg-warmline/70"
                        />
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
