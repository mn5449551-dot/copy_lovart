import { describe, expect, it } from "vitest";
import { shouldScheduleGenerationBackground } from "@/lib/api/generation-config";

describe("generation config", () => {
  it("allows smoke tests to disable background image provider calls", () => {
    expect(shouldScheduleGenerationBackground({})).toBe(true);
    expect(
      shouldScheduleGenerationBackground({ LOVART_DISABLE_GENERATION_BACKGROUND: "1" })
    ).toBe(false);
  });
});
