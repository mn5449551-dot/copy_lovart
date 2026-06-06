import { describe, expect, it } from "vitest";
import {
  clampScale,
  fitViewToElements,
  normalizeResize,
  normalizeUniformResize,
  zoomAtPoint
} from "@/lib/frontend/canvas-math";

describe("canvas math", () => {
  it("fits visible elements into a viewport with padding", () => {
    expect(
      fitViewToElements(
        [
          { x: 100, y: 50, width: 400, height: 300 },
          { x: 700, y: 500, width: 200, height: 100 }
        ],
        { width: 1000, height: 700 },
        80
      )
    ).toEqual({
      x: 9,
      y: 31,
      scale: 0.9818
    });
  });

  it("zooms around the cursor without moving the world point under it", () => {
    const next = zoomAtPoint(
      { x: 20, y: -10, scale: 1 },
      { x: 500, y: 300 },
      2
    );

    expect(next).toEqual({ x: -460, y: -320, scale: 2 });
  });

  it("clamps scale and normalizes flipped resize boxes", () => {
    expect(clampScale(0.01)).toBe(0.1);
    expect(clampScale(10)).toBe(4);
    expect(
      normalizeResize({ x: 100, y: 100, width: -40, height: -30 }, 24)
    ).toEqual({
      x: 60,
      y: 70,
      width: 40,
      height: 30
    });
    expect(normalizeResize({ x: 5, y: 6, width: 2, height: 3 }, 24)).toEqual({
      x: 5,
      y: 6,
      width: 24,
      height: 24
    });
  });

  it("keeps resize operations proportional for canvas images", () => {
    expect(
      normalizeUniformResize({ x: 100, y: 80, width: 200, height: 100 }, 1.5, 0.75)
    ).toEqual({
      x: 100,
      y: 80,
      width: 300,
      height: 150
    });
  });
});
