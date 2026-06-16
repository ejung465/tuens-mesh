/**
 * Tuens Mesh — AI camera-feed analysis proxy.
 *
 * A thin Express server that keeps ANTHROPIC_API_KEY server-side (never shipped
 * to the browser) and turns an uploaded camera still into structured camera
 * parameters via Claude vision + a forced tool call. The frontend posts a
 * base64 image; we return { fov, range, mount, ... } to prefill a camera.
 *
 * The app is fully usable without this server — if no API key is configured,
 * the endpoint responds with { ok:false, configured:false } and the UI falls
 * back to manual camera entry.
 */
import "dotenv/config";
import express from "express";
import cors from "cors";
import Anthropic from "@anthropic-ai/sdk";

const PORT = Number(process.env.PORT) || 8787;
const MODEL = process.env.TUENS_MODEL || "claude-opus-4-8";
const apiKey = process.env.ANTHROPIC_API_KEY;

const ALLOWED_MEDIA = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

const app = express();
app.use(cors());
app.use(express.json({ limit: "16mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, configured: Boolean(apiKey), model: MODEL });
});

/** Tool that forces Claude to return structured camera parameters. */
const CAMERA_TOOL: Anthropic.Tool = {
  name: "report_camera",
  description:
    "Report the estimated physical parameters of a security camera, inferred from a still of its feed and a free-text location.",
  input_schema: {
    type: "object",
    properties: {
      label: {
        type: "string",
        description: "Short human label, e.g. 'Entry dome' or 'Hallway bullet'.",
      },
      cameraType: {
        type: "string",
        description:
          "One of: dome, bullet, ptz, fisheye, turret, box, other.",
      },
      fov: {
        type: "number",
        description:
          "Estimated horizontal field of view in degrees. Typical: bullet 60-90, dome 90-110, wide 110-150, fisheye 180-360.",
      },
      rangeFeet: {
        type: "number",
        description:
          "Estimated useful identification/detection range in feet (typically 15-60 for fixed indoor cameras).",
      },
      mount: {
        type: "string",
        description: "How it appears mounted, e.g. 'ceiling', 'wall corner', 'high wall'.",
      },
      directionHint: {
        type: "string",
        description:
          "Plain-language guess of where it points relative to the described location (e.g. 'toward the entrance').",
      },
      confidence: { type: "string", enum: ["low", "medium", "high"] },
      reasoning: {
        type: "string",
        description: "One or two sentences justifying the estimate.",
      },
    },
    required: ["cameraType", "fov", "rangeFeet", "mount", "confidence", "reasoning"],
  },
};

app.post("/api/analyze-camera", async (req, res) => {
  if (!apiKey) {
    return res.json({
      ok: false,
      configured: false,
      error:
        "AI analysis isn't configured. Add ANTHROPIC_API_KEY to a .env file and restart `npm run server`.",
    });
  }

  const { imageBase64, mediaType, location } = req.body ?? {};
  if (typeof imageBase64 !== "string" || !imageBase64) {
    return res
      .status(400)
      .json({ ok: false, configured: true, error: "imageBase64 is required." });
  }
  if (!ALLOWED_MEDIA.has(mediaType)) {
    return res.status(400).json({
      ok: false,
      configured: true,
      error: `Unsupported image type "${mediaType}". Use PNG, JPEG, WebP, or GIF.`,
    });
  }

  try {
    const client = new Anthropic({ apiKey });
    const message = await client.messages.create({
      model: MODEL,
      max_tokens: 1024,
      tools: [CAMERA_TOOL],
      tool_choice: { type: "tool", name: "report_camera" },
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text:
                "You are a CCTV / physical-security specialist. From this camera feed image" +
                (location ? ` (location: "${location}")` : "") +
                ", estimate the camera's type, horizontal field of view in degrees, useful range in feet, how it is mounted, and which way it points. Base estimates on typical specs for the apparent camera type. Call report_camera with your best single estimate.",
            },
            {
              type: "image",
              source: {
                type: "base64",
                media_type: mediaType as
                  | "image/png"
                  | "image/jpeg"
                  | "image/webp"
                  | "image/gif",
                data: imageBase64,
              },
            },
          ],
        },
      ],
    });

    const block = message.content.find((b) => b.type === "tool_use");
    if (!block || block.type !== "tool_use") {
      return res.json({
        ok: false,
        configured: true,
        error: "The model did not return structured camera data. Try another image.",
      });
    }

    return res.json({ ok: true, configured: true, data: block.input });
  } catch (err) {
    const e = err as { status?: number; message?: string };
    // eslint-disable-next-line no-console
    console.error("[tuens-mesh] analyze-camera failed:", e.message);
    return res.status(502).json({
      ok: false,
      configured: true,
      error: e.message ?? "Analysis request failed.",
    });
  }
});

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(
    `[tuens-mesh] AI proxy on http://localhost:${PORT}  (model: ${MODEL}, configured: ${Boolean(
      apiKey,
    )})`,
  );
});
