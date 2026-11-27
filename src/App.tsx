import { useState } from "react";
import { BarChart3, Video } from "lucide-react";
import { useCoverage } from "@/hooks/useCoverage";
import { useKeyboard } from "@/hooks/useKeyboard";
import type { CoverageResult } from "@/engine/types";
import { coverageTone, pctOf, toneText } from "@/lib/format";
import { Header } from "@/components/Header";
import { Toolbar } from "@/components/Toolbar";
import { FloorPlanCanvas } from "@/components/FloorPlanCanvas";
import { CameraList } from "@/components/CameraList";
import { ViewLayers } from "@/components/ViewLayers";
import { SceneActions } from "@/components/SceneActions";
import { Inspector } from "@/components/Inspector";
import { CoverageReport } from "@/components/CoverageReport";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";

export default function App() {
  const coverage = useCoverage();
  useKeyboard();
  const [leftOpen, setLeftOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(false);

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-background text-foreground">
      <Header coverage={coverage} />

      <div className="flex min-h-0 flex-1">
        {/* Left rail — desktop */}
        <aside className="hidden w-[300px] shrink-0 flex-col border-r border-border bg-card/30 md:flex">
          <ScrollArea className="flex-1">
            <LeftPanel coverage={coverage} />
          </ScrollArea>
        </aside>

        {/* Canvas */}
        <main className="relative min-w-0 flex-1 bg-grid">
          <Toolbar />
          <FloorPlanCanvas coverage={coverage} />
          <MobileBar
            coverage={coverage}
            onCameras={() => setLeftOpen(true)}
            onAnalysis={() => setRightOpen(true)}
          />
        </main>

        {/* Right rail — desktop */}
        <aside className="hidden w-[330px] shrink-0 flex-col border-l border-border bg-card/30 lg:flex">
          <ScrollArea className="flex-1">
            <RightPanel coverage={coverage} />
          </ScrollArea>
        </aside>
      </div>

      {/* Mobile drawers reuse the same panel content */}
      <Sheet open={leftOpen} onOpenChange={setLeftOpen}>
        <SheetContent side="left" className="p-0">
          <SheetTitle className="sr-only">Cameras and scene</SheetTitle>
          <SheetDescription className="sr-only">
            Manage cameras, layers, and the room.
          </SheetDescription>
          <ScrollArea className="h-full">
            <LeftPanel coverage={coverage} />
          </ScrollArea>
        </SheetContent>
      </Sheet>

      <Sheet open={rightOpen} onOpenChange={setRightOpen}>
        <SheetContent side="right" className="p-0">
          <SheetTitle className="sr-only">Coverage analysis</SheetTitle>
          <SheetDescription className="sr-only">
            Selected item and coverage report.
          </SheetDescription>
          <ScrollArea className="h-full">
            <RightPanel coverage={coverage} />
          </ScrollArea>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function LeftPanel({ coverage }: { coverage: CoverageResult }) {
  return (
    <div className="flex flex-col gap-5 p-3">
      <CameraList coverage={coverage} />
      <ViewLayers />
      <SceneActions />
      <KeyboardHints />
    </div>
  );
}

function RightPanel({ coverage }: { coverage: CoverageResult }) {
  return (
    <div className="flex flex-col gap-4 p-3">
      <Inspector />
      <CoverageReport coverage={coverage} />
    </div>
  );
}

/** Bottom control bar, shown only when the side rails are hidden (mobile/tablet). */
function MobileBar({
  coverage,
  onCameras,
  onAnalysis,
}: {
  coverage: CoverageResult;
  onCameras: () => void;
  onAnalysis: () => void;
}) {
  const pct = pctOf(coverage.coveragePct);
  const tone = coverageTone(coverage.coveragePct);
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center lg:hidden">
      <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-border bg-card/90 p-1 shadow-lg backdrop-blur">
        <button
          type="button"
          onClick={onCameras}
          className="flex items-center gap-1.5 min-h-11 rounded-full px-4 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
        >
          <Video className="h-4 w-4" />
          Cameras
        </button>
        <span className="px-2 font-mono text-xs font-semibold tabular">
          <span className={toneText[tone]}>{pct}%</span>
          <span className="text-muted-foreground"> covered</span>
        </span>
        <button
          type="button"
          onClick={onAnalysis}
          className="flex items-center gap-1.5 min-h-11 rounded-full px-4 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BarChart3 className="h-4 w-4" />
          Analysis
        </button>
      </div>
    </div>
  );
}

function KeyboardHints() {
  const rows: [string, string][] = [
    ["V", "Select / move"],
    ["C", "Add camera"],
    ["O", "Draw obstacle"],
    ["Del", "Remove selected"],
    ["Esc", "Deselect"],
  ];
  return (
    <section className="hidden flex-col gap-1.5 md:flex">
      <h2 className="px-1 font-mono text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Shortcuts
      </h2>
      <ul className="flex flex-col gap-1 rounded-lg border border-border bg-secondary/20 p-2.5">
        {rows.map(([k, label]) => (
          <li key={k} className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">{label}</span>
            <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-foreground">
              {k}
            </kbd>
          </li>
        ))}
      </ul>
    </section>
  );
}
