import type { VercelRequest, VercelResponse } from "@vercel/node";
import { analyzeCamera } from "../server/analyze";
import { allowRequest } from "../server/rateLimit";

/**
 * Vercel serverless entry point for AI camera-feed analysis.
 * Shares logic with the Express proxy via server/analyze.ts, so deploying to
 * Vercel needs no separate server — the static SPA + this function are enough.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res
      .status(405)
      .json({ ok: false, configured: false, error: "Method not allowed." });
    return;
  }
  const fwd = req.headers["x-forwarded-for"];
  const ip =
    (Array.isArray(fwd) ? fwd[0] : fwd?.split(",")[0])?.trim() ||
    req.socket?.remoteAddress ||
    "unknown";
  if (!allowRequest(ip)) {
    res.status(429).json({
      ok: false,
      configured: true,
      error: "Too many requests. Please slow down and try again shortly.",
    });
    return;
  }
  const { status, ...body } = await analyzeCamera(
    (req.body ?? {}) as Record<string, unknown>,
  );
  res.status(status).json(body);
}
