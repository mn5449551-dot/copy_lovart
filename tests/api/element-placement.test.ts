import { describe, expect, it } from "vitest";
import { computeElementPlacement } from "@/lib/api/generation-background-service";
import type { CanvasElementRow } from "@/lib/api/types";

function element(partial: Partial<CanvasElementRow>): CanvasElementRow {
  return {
    id: partial.id ?? "element",
    owner_id: "owner-a",
    project_id: "project-a",
    asset_id: partial.asset_id ?? "asset",
    x: partial.x ?? 0,
    y: partial.y ?? 0,
    width: partial.width ?? 100,
    height: partial.height ?? 100,
    z_index: partial.z_index ?? 0,
    created_at: "2026-06-05T00:00:00.000Z",
    updated_at: "2026-06-05T00:00:00.000Z"
  };
}

describe("computeElementPlacement", () => {
  it("centers the first element on the origin and caps the display size by ratio", () => {
    const placement = computeElementPlacement([], 2048, 1024);

    // longest edge 2048 -> scale 640/2048 -> 640x320, centered on origin
    expect(placement).toEqual({ x: -320, y: -160, width: 640, height: 320, zIndex: 0 });
  });

  it("keeps natural size when smaller than the display cap", () => {
    const placement = computeElementPlacement([], 480, 360);

    expect(placement).toMatchObject({ width: 480, height: 360, zIndex: 0 });
  });

  it("places later elements to the right of existing content without overlap", () => {
    const existing = [
      element({ x: -320, y: -240, width: 640, height: 480, z_index: 0 })
    ];
    const placement = computeElementPlacement(existing, 640, 480);

    // maxRight = 320, gap 48 -> x 368; aligned to existing top; z bumped
    expect(placement).toEqual({ x: 368, y: -240, width: 640, height: 480, zIndex: 1 });
  });

  it("wraps to a new row once the current row gets too wide", () => {
    const existing = [element({ x: 2360, y: 0, width: 100, height: 100, z_index: 2 })];
    const placement = computeElementPlacement(existing, 100, 100);

    // maxRight 2460 > 2400 -> wrap below the lowest element
    expect(placement).toEqual({ x: 0, y: 148, width: 100, height: 100, zIndex: 3 });
  });
});
