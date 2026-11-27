import * as React from "react";
import { Maximize2, Plus, Minus, Crosshair } from "lucide-react";
import { bounds, rectRing } from "@/engine/geometry";
import type { CoverageResult, Ring, Vec2 } from "@/engine/types";
import { useStore } from "@/store/useStore";
import {
  multiPolygonToPath,
  polygonWithHolesToPath,
  ringToPoints,
} from "@/lib/svg";
import { cn } from "@/lib/utils";

const BODY_R = 13; // camera marker radius (screen px)
const HANDLE_R = 38; // rotation-handle distance (screen px)
const MIN_S = 2;
const MAX_S = 80;

interface View {
  s: number;
  tx: number;
  ty: number;
}

type Drag =
  | { kind: "pan"; sx: number; sy: number; tx: number; ty: number }
  | { kind: "camera"; id: string; off: Vec2 }
  | { kind: "rotate"; id: string }
  | { kind: "obstacle"; id: string; orig: Ring; start: Vec2 }
  | { kind: "newObstacle"; start: Vec2 };

export function FloorPlanCanvas({ coverage }: { coverage: CoverageResult }) {
  const scene = useStore((s) => s.scene);
  const view = useStore((s) => s.view);
  const tool = useStore((s) => s.tool);
  const selectedCameraId = useStore((s) => s.selectedCameraId);
  const selectedObstacleId = useStore((s) => s.selectedObstacleId);
  const addCamera = useStore((s) => s.addCamera);
  const updateCamera = useStore((s) => s.updateCamera);
  const addObstacle = useStore((s) => s.addObstacle);
  const updateObstacle = useStore((s) => s.updateObstacle);
  const selectCamera = useStore((s) => s.selectCamera);
  const selectObstacle = useStore((s) => s.selectObstacle);

  const wrapRef = React.useRef<HTMLDivElement>(null);
  const svgRef = React.useRef<SVGSVGElement>(null);
  const dragRef = React.useRef<Drag | null>(null);
  // Once the user pans/zooms we stop auto-fitting and respect their view.
  const touchedRef = React.useRef(false);

  const [size, setSize] = React.useState({ w: 0, h: 0 });
  const [vt, setVt] = React.useState<View | null>(null);
  const [rubber, setRubber] = React.useState<{ a: Vec2; b: Vec2 } | null>(null);
  const [cursor, setCursor] = React.useState<Vec2 | null>(null);

  const roomBounds = React.useMemo(() => bounds(scene.room), [scene.room]);

  const fit = React.useCallback(() => {
    if (size.w === 0 || size.h === 0) return;
    const pad = 56;
    const w = roomBounds.width || 1;
    const h = roomBounds.height || 1;
    const s = Math.max(
      MIN_S,
      Math.min(MAX_S, Math.min((size.w - pad * 2) / w, (size.h - pad * 2) / h)),
    );
    setVt({
      s,
      tx: (size.w - s * w) / 2 - s * roomBounds.min.x,
      ty: (size.h - s * h) / 2 - s * roomBounds.min.y,
    });
  }, [size, roomBounds]);

  // Measure the wrapper.
  React.useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      setSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Fit to the room whenever the viewport changes — until the user takes over
  // the view by panning/zooming (handles mobile, resize, and orientation).
  React.useEffect(() => {
    if (size.w > 0 && size.h > 0 && !touchedRef.current) fit();
  }, [size, fit]);

  const toWorld = React.useCallback(
    (clientX: number, clientY: number): Vec2 => {
      const rect = svgRef.current?.getBoundingClientRect();
      const v = vt;
      if (!rect || !v) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - v.tx) / v.s,
        y: (clientY - rect.top - v.ty) / v.s,
      };
    },
    [vt],
  );

  const toScreen = React.useCallback(
    (w: Vec2): Vec2 =>
      vt ? { x: vt.tx + vt.s * w.x, y: vt.ty + vt.s * w.y } : { x: 0, y: 0 },
    [vt],
  );

  /* ------------------------------- pointer ------------------------------- */

  const onBackgroundDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!vt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const w = toWorld(e.clientX, e.clientY);
    if (tool === "addCamera") {
      addCamera(w);
      return;
    }
    if (tool === "addObstacle") {
      dragRef.current = { kind: "newObstacle", start: w };
      setRubber({ a: w, b: w });
      return;
    }
    // select tool on empty space → deselect + pan
    selectCamera(null);
    selectObstacle(null);
    touchedRef.current = true;
    dragRef.current = {
      kind: "pan",
      sx: e.clientX,
      sy: e.clientY,
      tx: vt.tx,
      ty: vt.ty,
    };
  };

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const w = toWorld(e.clientX, e.clientY);
    setCursor(w);
    const d = dragRef.current;
    if (!d || !vt) return;
    switch (d.kind) {
      case "pan":
        setVt({
          s: vt.s,
          tx: d.tx + (e.clientX - d.sx),
          ty: d.ty + (e.clientY - d.sy),
        });
        break;
      case "camera":
        updateCamera(d.id, {
          position: { x: w.x + d.off.x, y: w.y + d.off.y },
        });
        break;
      case "rotate": {
        const cam = scene.cameras.find((c) => c.id === d.id);
        if (cam) {
          let deg =
            (Math.atan2(w.y - cam.position.y, w.x - cam.position.x) * 180) /
            Math.PI;
          if (e.shiftKey) deg = Math.round(deg / 15) * 15;
          // Normalize to [0, 359] so it stays within the Inspector slider range.
          updateCamera(d.id, { direction: ((Math.round(deg) % 360) + 360) % 360 });
        }
        break;
      }
      case "obstacle": {
        const dx = w.x - d.start.x;
        const dy = w.y - d.start.y;
        updateObstacle(d.id, {
          points: d.orig.map((p) => ({ x: p.x + dx, y: p.y + dy })),
        });
        break;
      }
      case "newObstacle":
        setRubber({ a: d.start, b: w });
        break;
    }
  };

  const onUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    if (d?.kind === "newObstacle" && rubber) {
      const x = Math.min(rubber.a.x, rubber.b.x);
      const y = Math.min(rubber.a.y, rubber.b.y);
      const w = Math.abs(rubber.a.x - rubber.b.x);
      const h = Math.abs(rubber.a.y - rubber.b.y);
      if (w > 0.4 && h > 0.4) addObstacle(rectRing(x, y, w, h));
    }
    dragRef.current = null;
    setRubber(null);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* capture may already be gone */
    }
  };

  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    if (!vt) return;
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    touchedRef.current = true;
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const factor = Math.exp(-e.deltaY * 0.0015);
    const ns = Math.max(MIN_S, Math.min(MAX_S, vt.s * factor));
    // Keep the point under the cursor fixed.
    setVt({
      s: ns,
      tx: cx - ((cx - vt.tx) / vt.s) * ns,
      ty: cy - ((cy - vt.ty) / vt.s) * ns,
    });
  };

  const zoomBy = (factor: number) => {
    if (!vt) return;
    touchedRef.current = true;
    const cx = size.w / 2;
    const cy = size.h / 2;
    const ns = Math.max(MIN_S, Math.min(MAX_S, vt.s * factor));
    setVt({
      s: ns,
      tx: cx - ((cx - vt.tx) / vt.s) * ns,
      ty: cy - ((cy - vt.ty) / vt.s) * ns,
    });
  };

  /* ------------------------------ rendering ------------------------------ */

  const gridLines = React.useMemo(() => {
    const step = roomBounds.width > 45 || roomBounds.height > 45 ? 5 : 1;
    const lines: {
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      major: boolean;
    }[] = [];
    const x0 = Math.floor(roomBounds.min.x);
    const x1 = Math.ceil(roomBounds.max.x);
    const y0 = Math.floor(roomBounds.min.y);
    const y1 = Math.ceil(roomBounds.max.y);
    for (let x = x0; x <= x1; x += step)
      lines.push({ x1: x, y1: y0, x2: x, y2: y1, major: x % (step * 5) === 0 });
    for (let y = y0; y <= y1; y += step)
      lines.push({ x1: x0, y1: y, x2: x1, y2: y, major: y % (step * 5) === 0 });
    return lines;
  }, [roomBounds]);

  const perCamMap = React.useMemo(
    () => new Map(coverage.perCamera.map((p) => [p.cameraId, p.polygon])),
    [coverage.perCamera],
  );

  const cursorClass =
    tool === "addCamera"
      ? "cursor-copy"
      : tool === "addObstacle"
        ? "cursor-crosshair"
        : "cursor-grab active:cursor-grabbing";

  return (
    <div
      ref={wrapRef}
      className="relative h-full w-full overflow-hidden bg-background"
    >
      <svg
        ref={svgRef}
        className={cn("h-full w-full touch-none select-none", cursorClass)}
        onPointerDown={onBackgroundDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={onWheel}
      >
        <defs>
          <clipPath id="roomClip">
            <polygon points={ringToPoints(scene.room)} />
          </clipPath>
          <radialGradient id="vignette" cx="50%" cy="42%" r="75%">
            <stop offset="60%" stopColor="transparent" />
            <stop offset="100%" stopColor="rgba(0,0,0,0.45)" />
          </radialGradient>
        </defs>

        {vt && (
          <g transform={`translate(${vt.tx},${vt.ty}) scale(${vt.s})`}>
            {/* Floor + grid + coverage, all clipped to the room outline. */}
            <g clipPath="url(#roomClip)">
              <polygon
                points={ringToPoints(scene.room)}
                fill="hsl(222 47% 7%)"
              />

              {view.showGrid &&
                gridLines.map((l, i) => (
                  <line
                    key={i}
                    x1={l.x1}
                    y1={l.y1}
                    x2={l.x2}
                    y2={l.y2}
                    stroke={l.major ? "hsl(217 33% 24%)" : "hsl(217 33% 17%)"}
                    strokeWidth={l.major ? 1.2 : 0.8}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}

              {/* Per-camera view footprints. */}
              {view.showRanges &&
                scene.cameras
                  .filter((c) => c.enabled)
                  .map((c) => {
                    const poly = perCamMap.get(c.id);
                    if (!poly) return null;
                    const active = c.id === selectedCameraId;
                    return (
                      <polygon
                        key={c.id}
                        points={ringToPoints(poly)}
                        fill={c.color ?? "#22c55e"}
                        fillOpacity={active ? 0.16 : 0.07}
                        stroke={c.color ?? "#22c55e"}
                        strokeOpacity={active ? 0.9 : 0.4}
                        strokeWidth={active ? 1.6 : 1}
                        vectorEffect="non-scaling-stroke"
                      />
                    );
                  })}

              {view.showCoverage && coverage.coverage.length > 0 && (
                <path
                  d={multiPolygonToPath(coverage.coverage)}
                  fillRule="evenodd"
                  fill="hsl(142 71% 45%)"
                  fillOpacity={0.16}
                />
              )}

              {view.showRedundant && coverage.redundant.length > 0 && (
                <path
                  d={multiPolygonToPath(coverage.redundant)}
                  fillRule="evenodd"
                  fill="hsl(142 71% 50%)"
                  fillOpacity={0.22}
                />
              )}

              {view.showBlind &&
                coverage.blindSpots.map((poly, i) => (
                  <path
                    key={i}
                    d={polygonWithHolesToPath(poly)}
                    fillRule="evenodd"
                    fill="hsl(0 72% 51%)"
                    fillOpacity={0.26}
                    stroke="hsl(0 72% 60%)"
                    strokeOpacity={0.7}
                    strokeWidth={1.2}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
            </g>

            {/* Obstacles (draggable). */}
            {scene.obstacles.map((o) => (
              <polygon
                key={o.id}
                points={ringToPoints(o.points)}
                fill="hsl(215 28% 26%)"
                fillOpacity={0.95}
                stroke={
                  o.id === selectedObstacleId
                    ? "hsl(142 71% 55%)"
                    : "hsl(215 20% 45%)"
                }
                strokeWidth={o.id === selectedObstacleId ? 2 : 1.2}
                vectorEffect="non-scaling-stroke"
                className="cursor-move"
                onPointerDown={(e) => {
                  if (tool !== "select" || !vt) return;
                  e.stopPropagation();
                  (
                    e.currentTarget.ownerSVGElement as SVGSVGElement
                  )?.setPointerCapture(e.pointerId);
                  selectObstacle(o.id);
                  dragRef.current = {
                    kind: "obstacle",
                    id: o.id,
                    orig: o.points,
                    start: toWorld(e.clientX, e.clientY),
                  };
                }}
              />
            ))}

            {/* Room walls on top for a crisp outline. */}
            <polygon
              points={ringToPoints(scene.room)}
              fill="none"
              stroke="hsl(210 40% 80%)"
              strokeWidth={2.5}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />

            {/* Obstacle rubber-band preview. */}
            {rubber && (
              <rect
                x={Math.min(rubber.a.x, rubber.b.x)}
                y={Math.min(rubber.a.y, rubber.b.y)}
                width={Math.abs(rubber.a.x - rubber.b.x)}
                height={Math.abs(rubber.a.y - rubber.b.y)}
                fill="hsl(215 28% 26%)"
                fillOpacity={0.5}
                stroke="hsl(142 71% 55%)"
                strokeWidth={1.4}
                strokeDasharray="4 3"
                vectorEffect="non-scaling-stroke"
              />
            )}
          </g>
        )}

        <rect
          width="100%"
          height="100%"
          fill="url(#vignette)"
          pointerEvents="none"
        />

        {/* ---- screen-space overlay: blind callouts + camera markers ---- */}
        {vt && (
          <g>
            {view.showBlind &&
              coverage.blindRegions.slice(0, 4).map((r, i) => {
                const p = toScreen(r.centroid);
                if (r.area < coverage.floorArea * 0.01) return null;
                return (
                  <g
                    key={i}
                    transform={`translate(${p.x},${p.y})`}
                    pointerEvents="none"
                  >
                    <rect
                      x={-46}
                      y={-11}
                      width={92}
                      height={22}
                      rx={6}
                      fill="hsl(0 60% 16%)"
                      stroke="hsl(0 72% 55%)"
                      strokeWidth={1}
                    />
                    <text
                      textAnchor="middle"
                      y={4}
                      className="fill-red-200 font-mono"
                      fontSize={11}
                    >
                      blind · {Math.round(r.area)} {scene.unit}²
                    </text>
                  </g>
                );
              })}

            {scene.cameras.map((c) => {
              const p = toScreen(c.position);
              const selected = c.id === selectedCameraId;
              const color = c.color ?? "#22c55e";
              const hx =
                p.x + Math.cos((c.direction * Math.PI) / 180) * HANDLE_R;
              const hy =
                p.y + Math.sin((c.direction * Math.PI) / 180) * HANDLE_R;
              return (
                <g key={c.id}>
                  {selected && (
                    <line
                      x1={p.x}
                      y1={p.y}
                      x2={hx}
                      y2={hy}
                      stroke={color}
                      strokeWidth={1.5}
                      strokeDasharray="3 3"
                    />
                  )}
                  {/* rotation handle */}
                  {selected && (
                    <circle
                      cx={hx}
                      cy={hy}
                      r={7}
                      fill="hsl(222 47% 11%)"
                      stroke={color}
                      strokeWidth={2}
                      className="cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        svgRef.current?.setPointerCapture(e.pointerId);
                        dragRef.current = { kind: "rotate", id: c.id };
                      }}
                    />
                  )}
                  {/* body */}
                  <g
                    transform={`translate(${p.x},${p.y})`}
                    className={c.enabled ? "cursor-move" : "cursor-pointer"}
                    onPointerDown={(e) => {
                      if (tool !== "select") return;
                      e.stopPropagation();
                      svgRef.current?.setPointerCapture(e.pointerId);
                      selectCamera(c.id);
                      const w = toWorld(e.clientX, e.clientY);
                      dragRef.current = {
                        kind: "camera",
                        id: c.id,
                        off: { x: c.position.x - w.x, y: c.position.y - w.y },
                      };
                    }}
                  >
                    {selected && (
                      <circle
                        r={BODY_R + 6}
                        fill="none"
                        stroke={color}
                        strokeWidth={1.5}
                        opacity={0.5}
                      />
                    )}
                    <circle
                      r={BODY_R}
                      fill="hsl(222 47% 11%)"
                      stroke={color}
                      strokeWidth={2.5}
                      opacity={c.enabled ? 1 : 0.4}
                    />
                    {/* direction wedge */}
                    <path
                      d="M0,0 L9,-5 L9,5 Z"
                      fill={color}
                      opacity={c.enabled ? 1 : 0.4}
                      transform={`rotate(${c.direction})`}
                    />
                    {view.showLabels && (
                      <text
                        x={0}
                        y={-BODY_R - 8}
                        textAnchor="middle"
                        fontSize={11}
                        className="fill-foreground font-mono"
                        style={{ paintOrder: "stroke" }}
                        stroke="hsl(222 84% 5%)"
                        strokeWidth={3}
                      >
                        {c.label}
                      </text>
                    )}
                  </g>
                </g>
              );
            })}
          </g>
        )}
      </svg>

      {/* HUD: coordinates */}
      {cursor && (
        <div className="pointer-events-none absolute bottom-3 left-3 rounded-md border border-border bg-card/80 px-2 py-1 font-mono text-[11px] text-muted-foreground backdrop-blur">
          {cursor.x.toFixed(1)}, {cursor.y.toFixed(1)} {scene.unit}
        </div>
      )}

      {/* View controls */}
      <div className="absolute right-3 top-3 flex flex-col gap-1.5">
        <CanvasButton label="Zoom in" onClick={() => zoomBy(1.25)}>
          <Plus className="h-4 w-4" />
        </CanvasButton>
        <CanvasButton label="Zoom out" onClick={() => zoomBy(0.8)}>
          <Minus className="h-4 w-4" />
        </CanvasButton>
        <CanvasButton
          label="Fit to room"
          onClick={() => {
            touchedRef.current = false;
            fit();
          }}
        >
          <Maximize2 className="h-4 w-4" />
        </CanvasButton>
      </div>

      {tool !== "select" && (
        <div className="pointer-events-none absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-2 rounded-full border border-primary/40 bg-card/90 px-3 py-1.5 text-xs text-foreground shadow-lg backdrop-blur">
          <Crosshair className="h-3.5 w-3.5 text-primary" />
          {tool === "addCamera"
            ? "Click inside the room to place a camera"
            : "Drag to draw an obstacle"}
        </div>
      )}
    </div>
  );
}

function CanvasButton({
  children,
  label,
  onClick,
}: {
  children: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex h-9 w-9 items-center justify-center rounded-md border border-border bg-card/80 text-muted-foreground shadow-sm backdrop-blur transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
    >
      {children}
    </button>
  );
}
