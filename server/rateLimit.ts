/**
 * Minimal in-memory sliding-window rate limiter, shared by the Express route
 * and the Vercel function so a cost-incurring AI endpoint isn't wide open.
 *
 * Limit is per-key (IP) per minute; set RATE_LIMIT_PER_MIN=0 to disable.
 *
 * NOTE: in-memory state is per-process. For Express (single long-lived
 * process) this is effective. On serverless (Vercel) it is best-effort per
 * warm instance — front a public deployment with a real gateway/auth or a
 * shared store (see DEPLOY.md) for hard guarantees.
 */
const WINDOW_MS = 60_000;
const MAX = Number(process.env.RATE_LIMIT_PER_MIN ?? 20);

const hits = new Map<string, number[]>();

export function allowRequest(key: string): boolean {
  if (MAX <= 0) return true; // disabled
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);

  // Opportunistic cleanup so the map can't grow unbounded.
  if (hits.size > 5000) {
    for (const [k, v] of hits) {
      if (!v.some((t) => now - t < WINDOW_MS)) hits.delete(k);
    }
  }
  return true;
}
