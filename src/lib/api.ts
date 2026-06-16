export interface CameraAnalysis {
  label?: string;
  cameraType: string;
  fov: number;
  rangeFeet: number;
  mount: string;
  directionHint?: string;
  confidence: "low" | "medium" | "high";
  reasoning: string;
}

export interface AnalyzeResult {
  ok: boolean;
  configured: boolean;
  data?: CameraAnalysis;
  error?: string;
}

export interface AnalyzeInput {
  imageBase64: string;
  mediaType: string;
  location: string;
}

const UNREACHABLE: AnalyzeResult = {
  ok: false,
  configured: false,
  error:
    "Couldn't reach the analysis server. Start it with `npm run server` (or run everything with `npm run dev:all`).",
};

export async function analyzeCameraFeed(
  input: AnalyzeInput,
): Promise<AnalyzeResult> {
  let res: Response;
  try {
    res = await fetch("/api/analyze-camera", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  } catch {
    return UNREACHABLE;
  }
  try {
    return (await res.json()) as AnalyzeResult;
  } catch {
    return UNREACHABLE;
  }
}

/** Read a File into a base64 string (no data: prefix) plus its media type. */
export function fileToBase64(
  file: File,
): Promise<{ base64: string; mediaType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.onload = () => {
      const result = String(reader.result);
      const comma = result.indexOf(",");
      resolve({
        base64: comma >= 0 ? result.slice(comma + 1) : result,
        mediaType: file.type || "image/png",
      });
    };
    reader.readAsDataURL(file);
  });
}
