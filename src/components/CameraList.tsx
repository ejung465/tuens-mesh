import { Plus, Video, VideoOff } from "lucide-react";
import type { CoverageResult } from "@/engine/types";
import { fmtArea } from "@/lib/format";
import { useStore } from "@/store/useStore";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

export function CameraList({ coverage }: { coverage: CoverageResult }) {
  const cameras = useStore((s) => s.scene.cameras);
  const unit = useStore((s) => s.scene.unit);
  const selectedId = useStore((s) => s.selectedCameraId);
  const selectCamera = useStore((s) => s.selectCamera);
  const updateCamera = useStore((s) => s.updateCamera);
  const setTool = useStore((s) => s.setTool);
  const tool = useStore((s) => s.tool);

  const areaById = new Map(
    coverage.perCamera.map((p) => {
      // Approximate per-camera footprint area for a quick readout.
      let a = 0;
      const poly = p.polygon;
      for (let i = 0; i < poly.length; i++) {
        const u = poly[i];
        const v = poly[(i + 1) % poly.length];
        a += u.x * v.y - v.x * u.y;
      }
      return [p.cameraId, Math.abs(a) / 2];
    }),
  );

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between px-1">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Cameras · {cameras.length}
        </h2>
        <Button
          size="sm"
          variant={tool === "addCamera" ? "default" : "secondary"}
          className="h-7 gap-1.5 px-2 text-xs"
          onClick={() => setTool(tool === "addCamera" ? "select" : "addCamera")}
        >
          <Plus className="h-3.5 w-3.5" />
          Add
        </Button>
      </div>

      {cameras.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
          No cameras yet.
          <br />
          Click <span className="text-foreground">Add</span> then click inside
          the room.
        </div>
      ) : (
        <ul className="flex flex-col gap-1">
          {cameras.map((c) => {
            const active = c.id === selectedId;
            return (
              <li key={c.id}>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => selectCamera(c.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      selectCamera(c.id);
                    }
                  }}
                  className={cn(
                    "group flex items-center gap-2.5 rounded-md border px-2.5 py-2 transition-colors cursor-pointer",
                    active
                      ? "border-primary/50 bg-primary/10"
                      : "border-transparent bg-secondary/40 hover:bg-secondary/70",
                  )}
                >
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                    style={{
                      backgroundColor: `${c.color ?? "#22c55e"}22`,
                      color: c.color ?? "#22c55e",
                    }}
                  >
                    {c.enabled ? (
                      <Video className="h-4 w-4" />
                    ) : (
                      <VideoOff className="h-4 w-4" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">
                      {c.label}
                    </div>
                    <div className="font-mono text-[11px] text-muted-foreground">
                      {c.fov}° · {c.range} {unit}
                      {areaById.get(c.id) != null && c.enabled
                        ? ` · ${fmtArea(areaById.get(c.id) as number)} ${unit}²`
                        : ""}
                    </div>
                  </div>
                  <Switch
                    checked={c.enabled}
                    onClick={(e) => e.stopPropagation()}
                    onCheckedChange={(v) => updateCamera(c.id, { enabled: v })}
                    aria-label={`Toggle ${c.label}`}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
