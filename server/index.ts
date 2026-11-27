/**
 * Tuens Mesh server.
 *
 *  • In development: a thin AI proxy on :8787 (Vite proxies /api here).
 *  • In production: also serves the built SPA from ../dist, so the whole app
 *    runs from a single Node process (see Dockerfile).
 *
 * The Anthropic key never leaves the server. Without a key, /api/analyze-camera
 * responds { ok:false, configured:false } and the UI falls back to manual entry.
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import { analyzeCamera, isConfigured, model } from "./analyze";
import { allowRequest } from "./rateLimit";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8787;

const app = express();
app.set("trust proxy", 1); // honor X-Forwarded-For behind a proxy for accurate rate-limit keys
// Same-origin in production (SPA + API share an origin); only allow a specific
// cross-origin via ALLOWED_ORIGIN. Default: no permissive CORS header.
app.use(cors({ origin: process.env.ALLOWED_ORIGIN || false }));
app.use(express.json({ limit: "8mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, configured: isConfigured(), model: model() });
});

app.post("/api/analyze-camera", async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  if (!allowRequest(ip)) {
    res.status(429).json({
      ok: false,
      configured: true,
      error: "Too many requests. Please slow down and try again shortly.",
    });
    return;
  }
  const { status, ...body } = await analyzeCamera(req.body ?? {});
  res.status(status).json(body);
});

// In production, serve the built SPA and fall back to index.html for client routes.
const distDir = path.resolve(__dirname, "..", "dist");
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api/")) {
      res.sendFile(path.join(distDir, "index.html"));
      return;
    }
    next();
  });
}

app.listen(PORT, () => {
  console.log(
    `[tuens-mesh] listening on http://localhost:${PORT}  (model: ${model()}, AI configured: ${isConfigured()}, serving dist: ${fs.existsSync(
      distDir,
    )})`,
  );
});
