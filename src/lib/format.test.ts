import { describe, expect, it } from "vitest";
import { coverageTone, fmtArea, pctOf } from "./format";

describe("format helpers", () => {
  it("pctOf rounds a 0..1 ratio to a percentage", () => {
    expect(pctOf(0.8097)).toBe(81);
    expect(pctOf(0)).toBe(0);
    expect(pctOf(1)).toBe(100);
  });

  it("fmtArea: one decimal below 100, rounded with separators above", () => {
    expect(fmtArea(12.34)).toBe("12.3");
    expect(fmtArea(99.9)).toBe("99.9");
    expect(fmtArea(1500)).toBe((1500).toLocaleString());
  });

  it("coverageTone maps ratios to tones", () => {
    expect(coverageTone(0.9)).toBe("good");
    expect(coverageTone(0.85)).toBe("good");
    expect(coverageTone(0.7)).toBe("warn");
    expect(coverageTone(0.6)).toBe("warn");
    expect(coverageTone(0.4)).toBe("bad");
  });
});
