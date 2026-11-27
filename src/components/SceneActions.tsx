import * as React from "react";
import { Download, RotateCcw, Sparkles, Trash2, Upload } from "lucide-react";
import { bounds, rectRing } from "@/engine/geometry";
import type { Scene } from "@/engine/types";
import { useStore } from "@/store/useStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function SceneActions() {
  const scene = useStore((s) => s.scene);
  const setRoom = useStore((s) => s.setRoom);
  const setUnit = useStore((s) => s.setUnit);
  const loadDemo = useStore((s) => s.loadDemo);
  const clearScene = useStore((s) => s.clearScene);
  const loadScene = useStore((s) => s.loadScene);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const b = bounds(scene.room);

  const resizeRoom = (w: number, h: number) => {
    const width = Math.max(2, Math.min(400, w || 0));
    const height = Math.max(2, Math.min(400, h || 0));
    setRoom(rectRing(b.min.x, b.min.y, width, height));
  };

  const exportScene = () => {
    const blob = new Blob([JSON.stringify(scene, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "tuens-mesh-scene.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const importScene = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result)) as Partial<Scene>;
        if (
          Array.isArray(data.room) &&
          Array.isArray(data.cameras) &&
          Array.isArray(data.obstacles)
        ) {
          loadScene({
            unit: data.unit ?? "ft",
            room: data.room,
            obstacles: data.obstacles,
            cameras: data.cameras,
          });
        } else {
          alert("That file does not look like a Tuens Mesh scene.");
        }
      } catch {
        alert("Could not parse that file as JSON.");
      }
    };
    reader.readAsText(file);
  };

  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 font-mono text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Room
      </h2>
      <div className="flex items-end gap-2 rounded-lg border border-border bg-secondary/30 p-2.5">
        <NumField
          label="Width"
          value={Math.round(b.width)}
          onCommit={(v) => resizeRoom(v, b.height)}
        />
        <span className="pb-2 text-muted-foreground">×</span>
        <NumField
          label="Height"
          value={Math.round(b.height)}
          onCommit={(v) => resizeRoom(b.width, v)}
        />
        <NumField
          label="Unit"
          text
          value={scene.unit}
          onCommitText={(v) => setUnit(v || "ft")}
        />
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <Button
          variant="secondary"
          size="sm"
          className="gap-1.5 text-xs"
          onClick={loadDemo}
        >
          <Sparkles className="h-3.5 w-3.5" /> Demo
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className="gap-1.5 text-xs"
          onClick={() => {
            if (confirm("Clear all cameras and obstacles?")) clearScene();
          }}
        >
          <Trash2 className="h-3.5 w-3.5" /> Clear
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className="gap-1.5 text-xs"
          onClick={exportScene}
        >
          <Download className="h-3.5 w-3.5" /> Export
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className="gap-1.5 text-xs"
          onClick={() => fileRef.current?.click()}
        >
          <Upload className="h-3.5 w-3.5" /> Import
        </Button>
      </div>

      <Button
        variant="ghost"
        size="sm"
        className="gap-1.5 text-xs text-muted-foreground"
        onClick={() => {
          if (confirm("Reset the room to the demo layout?")) loadDemo();
        }}
      >
        <RotateCcw className="h-3.5 w-3.5" /> Reset layout
      </Button>

      <input
        ref={fileRef}
        type="file"
        accept="application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) importScene(f);
          e.target.value = "";
        }}
      />
    </section>
  );
}

function NumField({
  label,
  value,
  onCommit,
  onCommitText,
  text,
}: {
  label: string;
  value: number | string;
  onCommit?: (v: number) => void;
  onCommitText?: (v: string) => void;
  text?: boolean;
}) {
  const [draft, setDraft] = React.useState(String(value));
  React.useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    if (text) onCommitText?.(draft);
    else onCommit?.(parseFloat(draft));
  };
  return (
    <label className="flex flex-1 flex-col gap-1">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <Input
        className="h-8 px-2 text-sm"
        value={draft}
        inputMode={text ? "text" : "numeric"}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            commit();
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
    </label>
  );
}
