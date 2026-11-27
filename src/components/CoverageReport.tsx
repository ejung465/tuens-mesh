import { Layers, ShieldAlert, ShieldCheck } from "lucide-react";
import type { CoverageResult } from "@/engine/types";
import { coverageTone, fmtArea, pctOf, toneBg, toneText } from "@/lib/format";
import { useStore } from "@/store/useStore";
import { cn } from "@/lib/utils";

export function CoverageReport({ coverage }: { coverage: CoverageResult }) {
  const unit = useStore((s) => s.scene.unit);
  const pct = pctOf(coverage.coveragePct);
  const tone = coverageTone(coverage.coveragePct);
  const blindPct = coverage.floorArea
    ? pctOf(coverage.blindArea / coverage.floorArea)
    : 0;
  const redundantPct = coverage.floorArea
    ? pctOf(coverage.redundantArea / coverage.floorArea)
    : 0;

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3">
      <div className="flex items-center justify-between">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Coverage analysis
        </h2>
        <span
          className={cn("font-mono text-lg font-bold tabular", toneText[tone])}
        >
          {pct}%
        </span>
      </div>

      {/* Coverage / blind bar */}
      <div className="flex h-2.5 overflow-hidden rounded-full bg-secondary">
        <div
          className="bg-primary transition-all"
          style={{ width: `${pct}%` }}
          title={`Covered ${pct}%`}
        />
        <div
          className="bg-destructive/80 transition-all"
          style={{ width: `${100 - pct}%` }}
          title={`Blind ${100 - pct}%`}
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Stat
          label="Floor area"
          value={`${fmtArea(coverage.floorArea)} ${unit}²`}
        />
        <Stat
          label="Covered"
          value={`${fmtArea(coverage.coveredArea)} ${unit}²`}
          className="text-primary"
        />
        <Stat
          label="Blind area"
          value={`${fmtArea(coverage.blindArea)} ${unit}²`}
          className="text-destructive"
        />
        <Stat
          label="Overlap (2+)"
          value={`${fmtArea(coverage.redundantArea)} ${unit}²`}
        />
      </div>

      <div
        className={cn(
          "flex items-start gap-2 rounded-md px-3 py-2 text-xs",
          toneBg[tone],
        )}
      >
        {tone === "good" ? (
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
        ) : (
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
        )}
        <span className="leading-snug">
          {recommendation(coverage, blindPct, redundantPct)}
        </span>
      </div>

      {/* Blind region breakdown */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5 px-1 text-xs font-medium text-foreground">
          <Layers className="h-3.5 w-3.5" />
          Blind zones · {coverage.blindRegions.length}
        </div>
        {coverage.blindRegions.length === 0 ? (
          <p className="rounded-md bg-primary/10 px-3 py-2 text-xs text-primary">
            No blind spots — every reachable area is covered.
          </p>
        ) : (
          <ul className="flex max-h-44 flex-col gap-1 overflow-y-auto pr-1">
            {coverage.blindRegions.map((r, i) => {
              const share = coverage.floorArea
                ? pctOf(r.area / coverage.floorArea)
                : 0;
              return (
                <li
                  key={i}
                  className="flex items-center justify-between gap-2 rounded-md bg-secondary/40 px-2.5 py-1.5 text-xs"
                >
                  <span className="flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded bg-destructive/20 font-mono text-[10px] text-destructive">
                      {i + 1}
                    </span>
                    <span className="text-muted-foreground">
                      at {r.centroid.x.toFixed(1)}, {r.centroid.y.toFixed(1)}
                    </span>
                  </span>
                  <span className="font-mono tabular text-foreground">
                    {fmtArea(r.area)} {unit}² · {share}%
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

function recommendation(
  c: CoverageResult,
  blindPct: number,
  redundantPct: number,
): string {
  if (c.floorArea === 0) return "Draw or size a room to begin the analysis.";
  if (c.perCamera.length === 0)
    return "No active cameras. Add a camera to start mapping coverage.";
  if (blindPct <= 2)
    return `Excellent coverage. ${redundantPct}% of the floor has overlapping cameras for redundancy.`;
  const biggest = c.blindRegions[0];
  if (biggest)
    return `Largest blind zone is ${fmtArea(biggest.area)} sq units near (${biggest.centroid.x.toFixed(
      0,
    )}, ${biggest.centroid.y.toFixed(0)}). Aim a camera there or add one to close it.`;
  return `${blindPct}% of the floor is uncovered. Adjust camera angles or add coverage.`;
}

function Stat({
  label,
  value,
  className,
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div className="rounded-md bg-secondary/40 px-2.5 py-1.5">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className={cn("font-mono text-sm font-semibold tabular", className)}>
        {value}
      </div>
    </div>
  );
}
