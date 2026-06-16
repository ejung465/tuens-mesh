import { useCoverage } from "@/hooks/useCoverage";
import { useKeyboard } from "@/hooks/useKeyboard";
import { Header } from "@/components/Header";
import { Toolbar } from "@/components/Toolbar";
import { FloorPlanCanvas } from "@/components/FloorPlanCanvas";
import { CameraList } from "@/components/CameraList";
import { ViewLayers } from "@/components/ViewLayers";
import { SceneActions } from "@/components/SceneActions";
import { Inspector } from "@/components/Inspector";
import { CoverageReport } from "@/components/CoverageReport";
import { ScrollArea } from "@/components/ui/scroll-area";

export default function App() {
  const coverage = useCoverage();
  useKeyboard();

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      <Header coverage={coverage} />

      <div className="flex min-h-0 flex-1">
        {/* Left rail — cameras, layers, scene */}
        <aside className="hidden w-[300px] shrink-0 flex-col border-r border-border bg-card/30 md:flex">
          <ScrollArea className="flex-1">
            <div className="flex flex-col gap-5 p-3">
              <CameraList coverage={coverage} />
              <ViewLayers />
              <SceneActions />
              <KeyboardHints />
            </div>
          </ScrollArea>
        </aside>

        {/* Canvas */}
        <main className="relative min-w-0 flex-1 bg-grid">
          <Toolbar />
          <FloorPlanCanvas coverage={coverage} />
        </main>

        {/* Right rail — inspector + analysis */}
        <aside className="hidden w-[330px] shrink-0 flex-col border-l border-border bg-card/30 lg:flex">
          <ScrollArea className="flex-1">
            <div className="flex flex-col gap-4 p-3">
              <Inspector />
              <CoverageReport coverage={coverage} />
            </div>
          </ScrollArea>
        </aside>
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
    <section className="flex flex-col gap-1.5">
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
