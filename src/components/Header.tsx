import { ShieldCheck, TriangleAlert } from "lucide-react";
import type { CoverageResult } from "@/engine/types";
import { coverageTone, fmtArea, pctOf, toneBg, toneText } from "@/lib/format";
import { useStore } from "@/store/useStore";
import { cn } from "@/lib/utils";
import { Logo } from "./Logo";
import { CameraFeedAnalyzer } from "./CameraFeedAnalyzer";

export function Header({ coverage }: { coverage: CoverageResult }) {
  const scene = useStore((s) => s.scene);
  const pct = pctOf(coverage.coveragePct);
  const tone = coverageTone(coverage.coveragePct);
  const activeCams = scene.cameras.filter((c) => c.enabled).length;

  return (
    <header className="flex items-center justify-between gap-4 border-b border-border bg-card/40 px-4 py-2.5 backdrop-blur">
      <div className="flex items-center gap-3">
        <Logo className="h-8 w-8" />
        <div className="leading-tight">
          <div className="font-mono text-sm font-semibold tracking-tight">
            Tuens<span className="text-primary">Mesh</span>
          </div>
          <div className="hidden text-[11px] text-muted-foreground sm:block">
            Camera coverage &amp; blind-spot mapping
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Metric
          label="Coverage"
          value={`${pct}%`}
          className={toneText[tone]}
          icon={
            tone === "good" ? (
              <ShieldCheck className="h-3.5 w-3.5" />
            ) : (
              <TriangleAlert className="h-3.5 w-3.5" />
            )
          }
        />
        <div className="hidden h-8 w-px bg-border md:block" />
        <Metric
          label="Blind area"
          value={`${fmtArea(coverage.blindArea)} ${scene.unit}²`}
          className="text-muted-foreground"
          wrapperClassName="hidden md:flex"
        />
        <Metric
          label="Blind zones"
          value={String(coverage.blindRegions.length)}
          className="text-muted-foreground"
          wrapperClassName="hidden md:flex"
        />
        <Metric
          label="Cameras"
          value={String(activeCams)}
          className="text-muted-foreground"
          wrapperClassName="hidden sm:flex"
        />

        <span
          className={cn(
            "ml-1 hidden rounded-md px-2 py-1 font-mono text-xs font-medium lg:inline-block",
            toneBg[tone],
          )}
        >
          {tone === "good"
            ? "Well covered"
            : tone === "warn"
              ? "Gaps present"
              : "Major gaps"}
        </span>

        <div className="ml-1">
          <CameraFeedAnalyzer />
        </div>
      </div>
    </header>
  );
}

function Metric({
  label,
  value,
  className,
  wrapperClassName,
  icon,
}: {
  label: string;
  value: string;
  className?: string;
  wrapperClassName?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-col items-end", wrapperClassName)}>
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <span
        className={cn(
          "flex items-center gap-1 font-mono text-sm font-semibold tabular",
          className,
        )}
      >
        {icon}
        {value}
      </span>
    </div>
  );
}
