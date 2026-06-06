import { describe, expect, it } from "vitest";
import {
  ApiError,
  badRequest,
  jsonError,
  requireString,
  trimOptionalString
} from "@/lib/api/errors";

describe("API errors", () => {
  it("serializes errors with a stable code and message shape", async () => {
    const response = jsonError(new ApiError("invalid_title", "Title is invalid", 400));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "invalid_title",
        message: "Title is invalid"
      }
    });
  });

  it("rejects blank required strings with the given error code", () => {
    expect(() => requireString("   ", "invalid_title", "Title is required")).toThrow(
      badRequest("invalid_title", "Title is required")
    );
  });

  it("trims optional strings and returns null for blank values", () => {
    expect(trimOptionalString("  Hello  ")).toBe("Hello");
    expect(trimOptionalString("   ")).toBeNull();
    expect(trimOptionalString(undefined)).toBeNull();
  });
});
