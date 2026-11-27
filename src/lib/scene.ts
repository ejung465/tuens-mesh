import type { Camera, Obstacle, Ring, Scene } from "@/engine/types";

/**
 * Defensive scene validation/coercion for untrusted input (imported JSON,
 * rehydrated localStorage). Drops garbage and clamps numerics so a malformed
 * scene can never reach the engine and render as "NaN". Returns null if the
 * scene is unsalvageable (no valid room).
 */

function rec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
}

const isFiniteNum = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

const num = (v: unknown, fallback: number): number =>
  isFiniteNum(v) ? v : fallback;

const clamp = (n: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, n));

const str = (v: unknown, fallback: string): string =>
  typeof v === "string" ? v : fallback;

let idSeq = 0;
const newId = (): string =>
  `imp-${(idSeq++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function sanitizeRing(raw: unknown): Ring | null {
  if (!Array.isArray(raw)) return null;
  const pts: Ring = [];
  for (const p of raw) {
    const o = rec(p);
    if (o && isFiniteNum(o.x) && isFiniteNum(o.y)) pts.push({ x: o.x, y: o.y });
  }
  return pts.length >= 3 ? pts : null;
}

export function sanitizeScene(raw: unknown): Scene | null {
  const r = rec(raw);
  if (!r) return null;

  const room = sanitizeRing(r.room);
  if (!room) return null;

  const obstacles: Obstacle[] = Array.isArray(r.obstacles)
    ? r.obstacles
        .map((o): Obstacle | null => {
          const oo = rec(o);
          const points = sanitizeRing(oo?.points);
          return points
            ? {
                id: str(oo?.id, newId()),
                label: str(oo?.label, "Obstacle"),
                points,
              }
            : null;
        })
        .filter((o): o is Obstacle => o !== null)
    : [];

  const cameras: Camera[] = Array.isArray(r.cameras)
    ? r.cameras
        .map((c): Camera | null => {
          const cc = rec(c);
          const pos = rec(cc?.position);
          if (!cc || !pos || !isFiniteNum(pos.x) || !isFiniteNum(pos.y))
            return null;
          return {
            id: str(cc.id, newId()),
            label: str(cc.label, "Camera"),
            position: { x: pos.x, y: pos.y },
            direction: clamp(num(cc.direction, 90), 0, 359),
            fov: clamp(num(cc.fov, 90), 1, 360),
            range: clamp(num(cc.range, 22), 0.1, 1000),
            mount: typeof cc.mount === "string" ? cc.mount : undefined,
            color: typeof cc.color === "string" ? cc.color : undefined,
            enabled: cc.enabled !== false,
          };
        })
        .filter((c): c is Camera => c !== null)
    : [];

  return { unit: str(r.unit, "ft"), room, obstacles, cameras };
}
