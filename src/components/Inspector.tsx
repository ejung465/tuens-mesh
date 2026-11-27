import { Compass, Eye, Maximize, Ruler, Trash2 } from "lucide-react";
import { polygonArea, bounds } from "@/engine/geometry";
import { CAMERA_COLORS, useStore } from "@/store/useStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export function Inspector() {
  const scene = useStore((s) => s.scene);
  const selectedCameraId = useStore((s) => s.selectedCameraId);
  const selectedObstacleId = useStore((s) => s.selectedObstacleId);
  const updateCamera = useStore((s) => s.updateCamera);
  const removeCamera = useStore((s) => s.removeCamera);
  const updateObstacle = useStore((s) => s.updateObstacle);
  const removeObstacle = useStore((s) => s.removeObstacle);

  const camera = scene.cameras.find((c) => c.id === selectedCameraId) ?? null;
  const obstacle =
    scene.obstacles.find((o) => o.id === selectedObstacleId) ?? null;

  if (!camera && !obstacle) {
    return (
      <section className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
        Select a camera or obstacle to edit it. Drag the body to move, the
        dotted handle to aim.
      </section>
    );
  }

  if (obstacle) {
    const b = bounds(obstacle.points);
    return (
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3">
        <div className="flex items-center justify-between">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Obstacle
          </h2>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 gap-1.5 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => removeObstacle(obstacle.id)}
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </Button>
        </div>
        <Field label="Name">
          <Input
            value={obstacle.label}
            onChange={(e) =>
              updateObstacle(obstacle.id, { label: e.target.value })
            }
          />
        </Field>
        <div className="font-mono text-[11px] text-muted-foreground">
          {b.width.toFixed(1)} × {b.height.toFixed(1)} {scene.unit} ·{" "}
          {polygonArea(obstacle.points).toFixed(1)} {scene.unit}²
        </div>
        <p className="text-[11px] text-muted-foreground">
          Obstacles block line of sight and cast blind shadows behind them.
        </p>
      </section>
    );
  }

  if (!camera) return null;

  return (
    <section className="flex flex-col gap-3.5 rounded-lg border border-border bg-card p-3">
      <div className="flex items-center justify-between">
        <h2 className="font-mono text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Camera
        </h2>
        <Button
          size="sm"
          variant="ghost"
          className="h-7 gap-1.5 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={() => removeCamera(camera.id)}
        >
          <Trash2 className="h-3.5 w-3.5" /> Delete
        </Button>
      </div>

      <Field label="Label">
        <Input
          value={camera.label}
          onChange={(e) => updateCamera(camera.id, { label: e.target.value })}
        />
      </Field>

      <SliderField
        icon={<Compass className="h-3.5 w-3.5" />}
        label="Direction"
        value={camera.direction}
        suffix="°"
        min={0}
        max={359}
        step={1}
        onChange={(v) => updateCamera(camera.id, { direction: v })}
      />

      <SliderField
        icon={<Eye className="h-3.5 w-3.5" />}
        label="Field of view"
        value={camera.fov}
        suffix="°"
        min={20}
        max={360}
        step={1}
        onChange={(v) => updateCamera(camera.id, { fov: v })}
      />

      <SliderField
        icon={<Ruler className="h-3.5 w-3.5" />}
        label="Range"
        value={camera.range}
        suffix={` ${scene.unit}`}
        min={1}
        max={80}
        step={1}
        onChange={(v) => updateCamera(camera.id, { range: v })}
      />

      <Field label="Mounting">
        <Input
          placeholder="e.g. ceiling, wall corner"
          value={camera.mount ?? ""}
          onChange={(e) => updateCamera(camera.id, { mount: e.target.value })}
        />
      </Field>

      <div className="flex flex-col gap-1.5">
        <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <Maximize className="h-3.5 w-3.5" /> Tint
        </span>
        <div className="flex flex-wrap gap-1.5">
          {CAMERA_COLORS.map((col) => (
            <button
              key={col}
              type="button"
              aria-label="Set camera tint"
              aria-pressed={(camera.color ?? CAMERA_COLORS[0]) === col}
              onClick={() => updateCamera(camera.id, { color: col })}
              className={cn(
                "h-6 w-6 rounded-md border-2 transition-transform cursor-pointer hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
                (camera.color ?? CAMERA_COLORS[0]) === col
                  ? "border-foreground"
                  : "border-transparent",
              )}
              style={{ backgroundColor: col }}
            />
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between rounded-md bg-secondary/40 px-3 py-2">
        <Label htmlFor="cam-enabled" className="text-xs cursor-pointer">
          Camera enabled
        </Label>
        <Switch
          id="cam-enabled"
          checked={camera.enabled}
          onCheckedChange={(v) => updateCamera(camera.id, { enabled: v })}
        />
      </div>
    </section>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-foreground">{label}</span>
      {children}
    </div>
  );
}

function SliderField({
  icon,
  label,
  value,
  suffix,
  min,
  max,
  step,
  onChange,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  suffix: string;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          {icon}
          {label}
        </span>
        <span className="font-mono text-xs tabular text-muted-foreground">
          {value}
          {suffix}
        </span>
      </div>
      <Slider
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={(v) => onChange(v[0])}
      />
    </div>
  );
}
