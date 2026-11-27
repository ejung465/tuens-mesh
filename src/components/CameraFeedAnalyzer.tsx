import * as React from "react";
import { ImagePlus, Loader2, ScanSearch, Sparkles, Wand2 } from "lucide-react";
import {
  analyzeCameraFeed,
  fileToBase64,
  type CameraAnalysis,
} from "@/lib/api";
import { useStore } from "@/store/useStore";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

type Phase = "idle" | "loading" | "done" | "error";

export function CameraFeedAnalyzer() {
  const setPendingCameraDraft = useStore((s) => s.setPendingCameraDraft);
  const setTool = useStore((s) => s.setTool);

  const [open, setOpen] = React.useState(false);
  const [file, setFile] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState<string | null>(null);
  const [location, setLocation] = React.useState("");
  const [phase, setPhase] = React.useState<Phase>("idle");
  const [error, setError] = React.useState<string | null>(null);
  const [notConfigured, setNotConfigured] = React.useState(false);
  const [result, setResult] = React.useState<CameraAnalysis | null>(null);

  const reset = () => {
    setFile(null);
    setPreview((p) => {
      if (p) URL.revokeObjectURL(p);
      return null;
    });
    setLocation("");
    setPhase("idle");
    setError(null);
    setNotConfigured(false);
    setResult(null);
  };

  const onPick = (f: File | undefined) => {
    if (!f) return;
    setResult(null);
    setError(null);
    setPhase("idle");
    setFile(f);
    setPreview((p) => {
      if (p) URL.revokeObjectURL(p);
      return URL.createObjectURL(f);
    });
  };

  const analyze = async () => {
    if (!file) return;
    setPhase("loading");
    setError(null);
    setNotConfigured(false);
    try {
      const { base64, mediaType } = await fileToBase64(file);
      const res = await analyzeCameraFeed({
        imageBase64: base64,
        mediaType,
        location,
      });
      if (res.ok && res.data) {
        setResult(res.data);
        setPhase("done");
      } else {
        setNotConfigured(!res.configured);
        setError(res.error ?? "Analysis failed.");
        setPhase("error");
      }
    } catch {
      setError("Something went wrong reading the image.");
      setPhase("error");
    }
  };

  const useResult = () => {
    if (!result) return;
    setPendingCameraDraft({
      label: result.label ?? `${cap(result.cameraType)} camera`,
      fov: clamp(result.fov, 20, 360),
      range: clamp(result.rangeFeet, 1, 80),
      mount: result.mount,
    });
    setTool("addCamera");
    setOpen(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1.5">
          <Sparkles className="h-4 w-4" />
          <span className="hidden sm:inline">Analyze feed</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScanSearch className="h-5 w-5 text-primary" />
            Analyze a camera feed
          </DialogTitle>
          <DialogDescription>
            Upload a still from a camera's feed. AI estimates its type, field of
            view, range, and mounting to pre-fill a new camera.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          {/* Dropzone / file picker */}
          <label className="group relative flex h-40 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-dashed border-border bg-secondary/30 transition-colors hover:border-primary/50 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring">
            {preview ? (
              <img
                src={preview}
                alt="Selected camera feed preview"
                className="h-full w-full object-contain"
              />
            ) : (
              <div className="flex flex-col items-center gap-1.5 text-muted-foreground">
                <ImagePlus className="h-7 w-7" />
                <span className="text-xs">Click to choose an image</span>
              </div>
            )}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="absolute inset-0 cursor-pointer opacity-0"
              onChange={(e) => onPick(e.target.files?.[0])}
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="loc">Location / notes (optional)</Label>
            <Input
              id="loc"
              placeholder="e.g. front entrance, ceiling-mounted by the door"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>

          {phase === "error" && error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
              {notConfigured && (
                <div className="mt-1 text-muted-foreground">
                  You can still add cameras manually and set their parameters by
                  hand.
                </div>
              )}
            </div>
          )}

          {phase === "done" && result && (
            <div className="flex flex-col gap-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-sm font-medium">
                  <Wand2 className="h-4 w-4 text-primary" />
                  {cap(result.cameraType)} camera
                </span>
                <Badge
                  variant={
                    result.confidence === "high"
                      ? "default"
                      : result.confidence === "medium"
                        ? "warning"
                        : "secondary"
                  }
                >
                  {result.confidence} confidence
                </Badge>
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono text-xs">
                <Estimate label="FOV" value={`${Math.round(result.fov)}°`} />
                <Estimate
                  label="Range"
                  value={`${Math.round(result.rangeFeet)} ft`}
                />
                <Estimate label="Mount" value={result.mount} />
              </div>
              {result.reasoning && (
                <p className="text-xs leading-snug text-muted-foreground">
                  {result.reasoning}
                </p>
              )}
            </div>
          )}

          <div className="flex gap-2">
            {phase === "done" ? (
              <Button className="flex-1 gap-1.5" onClick={useResult}>
                <Sparkles className="h-4 w-4" />
                Place this camera
              </Button>
            ) : (
              <Button
                className="flex-1 gap-1.5"
                disabled={!file || phase === "loading"}
                onClick={analyze}
              >
                {phase === "loading" ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Analyzing…
                  </>
                ) : (
                  <>
                    <ScanSearch className="h-4 w-4" />
                    Analyze
                  </>
                )}
              </Button>
            )}
          </div>

          <p className="text-center text-[11px] text-muted-foreground">
            After placing, click inside the room to drop the camera, then aim
            it.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Estimate({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-background/60 px-2 py-1.5">
      <div className="text-[10px] uppercase text-muted-foreground">{label}</div>
      <div className="truncate font-semibold">{value}</div>
    </div>
  );
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const clamp = (n: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : lo));
