import { useStore } from "@/store/useStore";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";

type LayerKey =
  | "showCoverage"
  | "showBlind"
  | "showRedundant"
  | "showRanges"
  | "showGrid"
  | "showLabels";

const ROWS: { key: LayerKey; label: string; swatch?: string }[] = [
  { key: "showCoverage", label: "Coverage", swatch: "hsl(142 71% 45% / 0.6)" },
  { key: "showBlind", label: "Blind spots", swatch: "hsl(0 72% 51% / 0.6)" },
  {
    key: "showRedundant",
    label: "Overlap (2+ cams)",
    swatch: "hsl(142 71% 55% / 0.7)",
  },
  { key: "showRanges", label: "Camera views" },
  { key: "showGrid", label: "Grid" },
  { key: "showLabels", label: "Labels" },
];

export function ViewLayers() {
  const view = useStore((s) => s.view);
  const toggleView = useStore((s) => s.toggleView);

  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 font-mono text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Layers
      </h2>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg border border-border bg-secondary/30 p-2.5">
        {ROWS.map((row) => (
          <div
            key={row.key}
            className="flex items-center justify-between gap-2"
          >
            <Label
              htmlFor={row.key}
              className="flex items-center gap-1.5 text-xs text-foreground cursor-pointer"
            >
              {row.swatch && (
                <span
                  className="h-2.5 w-2.5 rounded-sm"
                  style={{ backgroundColor: row.swatch }}
                />
              )}
              {row.label}
            </Label>
            <Switch
              id={row.key}
              checked={view[row.key]}
              onCheckedChange={() => toggleView(row.key)}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
