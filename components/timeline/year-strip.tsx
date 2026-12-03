"use client";

import { useEffect, useMemo, useRef, type KeyboardEvent } from "react";

export interface YearDensity {
  year: number;
  months: string[];
}

interface YearStripProps {
  years: YearDensity[];
  selectedMonth?: string;
  onSelect: (month: string) => void;
}

export function YearStrip({ years, selectedMonth, onSelect }: YearStripProps) {
  const dotRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const flatMonths = useMemo(
    () => years.flatMap((y) => y.months),
    [years],
  );

  useEffect(() => {
    if (selectedMonth) {
      const idx = flatMonths.indexOf(selectedMonth);
      if (idx !== -1 && dotRefs.current[idx]) {
        dotRefs.current[idx]?.scrollIntoView({
          block: "nearest",
          inline: "center",
          behavior: "smooth",
        });
      }
    }
  }, [selectedMonth, flatMonths]);

  function focusMonth(index: number) {
    if (flatMonths.length === 0) return -1;
    const clamped = Math.max(0, Math.min(flatMonths.length - 1, index));
    dotRefs.current[clamped]?.focus();
    return clamped;
  }

  function handleKeyDown(event: KeyboardEvent, monthIndex: number) {
    if (flatMonths.length === 0) return;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      const nextIndex = focusMonth(monthIndex + 1);
      if (nextIndex >= 0) onSelect(flatMonths[nextIndex]);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      const prevIndex = focusMonth(monthIndex - 1);
      if (prevIndex >= 0) onSelect(flatMonths[prevIndex]);
    } else if (event.key === "Home") {
      event.preventDefault();
      const idx = focusMonth(0);
      if (idx >= 0) onSelect(flatMonths[idx]);
    } else if (event.key === "End") {
      event.preventDefault();
      const idx = focusMonth(flatMonths.length - 1);
      if (idx >= 0) onSelect(flatMonths[idx]);
    }
  }

  const hasVisibleSelection = selectedMonth
    ? flatMonths.includes(selectedMonth)
    : false;

  let monthIndex = -1;

  return (
    <div
      className="warm-scroll overflow-x-auto pb-2"
      role="listbox"
      aria-label="Capture timeline by year"
    >
      <div className="flex min-w-max gap-10">
        {years.map(({ year, months }) => (
          <div key={year} className="flex flex-col items-center gap-4">
            <span className="text-sm font-medium text-ink-muted tabular-nums">
              {year}
            </span>
            <div className="flex h-4 flex-wrap items-center gap-1.5">
              {months.map((month) => {
                monthIndex += 1;
                const current = monthIndex;
                const selected = month === selectedMonth;
                return (
                  <button
                    key={month}
                    ref={(el) => {
                      dotRefs.current[current] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    aria-label={`${month.slice(0, 4)}-${month.slice(4, 6)}`}
                    data-selected={selected}
                    className="capture-dot h-2 w-2 rounded-full bg-sienna"
                    onClick={() => onSelect(month)}
                    onKeyDown={(e) => handleKeyDown(e, current)}
                    tabIndex={
                      selected || (!hasVisibleSelection && current === 0)
                        ? 0
                        : -1
                    }
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
