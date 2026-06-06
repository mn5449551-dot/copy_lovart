import { describe, expect, it } from "vitest";
import {
  assertEnabledImageModel,
  getDefaultImageModel,
  getEnabledImageModels,
  IMAGE_MODELS
} from "@/lib/image-provider/models";

describe("image model config", () => {
  it("exposes only enabled image models and keeps text models out", () => {
    const enabled = getEnabledImageModels();
    const enabledIds = enabled.map((model) => model.id) as string[];

    expect(enabledIds).toEqual(["gpt-image-2-vip", "gemini-3-pro-image-preview"]);
    expect(enabledIds.includes("gemini-3.5-flash")).toBe(false);
    expect(IMAGE_MODELS["gpt-image-1.5"].enabled).toBe(false);
    expect(IMAGE_MODELS["seedream-5-0-260128"].enabled).toBe(false);
  });

  it("uses gpt-image-2-vip as the default and rejects disabled models", () => {
    expect(getDefaultImageModel().id).toBe("gpt-image-2-vip");
    expect(assertEnabledImageModel("gpt-image-2-vip").id).toBe("gpt-image-2-vip");
    expect(() => assertEnabledImageModel("seedream-5-0-260128")).toThrow(
      /image_model_disabled/
    );
  });
});
