export const pctOf = (x: number): number => Math.round(x * 100);

/** Compact area readout: integers above 100, one decimal below. */
export const fmtArea = (x: number): string =>
  x >= 100 ? Math.round(x).toLocaleString() : x.toFixed(1);

export type Tone = "good" | "warn" | "bad";

export function coverageTone(p: number): Tone {
  if (p >= 0.85) return "good";
  if (p >= 0.6) return "warn";
  return "bad";
}

export const toneText: Record<Tone, string> = {
  good: "text-primary",
  warn: "text-warning",
  bad: "text-destructive",
};

export const toneBg: Record<Tone, string> = {
  good: "bg-primary/15 text-primary",
  warn: "bg-warning/15 text-warning",
  bad: "bg-destructive/15 text-destructive",
};
