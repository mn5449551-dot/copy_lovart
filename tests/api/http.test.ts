import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { jsonOk, parseIdsBody, parseProjectListParams } from "@/lib/api/http";

describe("API HTTP helpers", () => {
  it("serializes successful JSON responses", async () => {
    const response = jsonOk({ id: "project-1" }, 201);

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ id: "project-1" });
  });

  it("parses and clamps project list query params", () => {
    const params = new URLSearchParams({
      limit: "999",
      cursor: "2026-06-05T00:00:00.000Z|project-1"
    });

    expect(parseProjectListParams(params)).toEqual({
      limit: 50,
      cursor: "2026-06-05T00:00:00.000Z|project-1"
    });
  });

  it("rejects malformed project list cursors before repository queries", () => {
    expect(() =>
      parseProjectListParams(new URLSearchParams({ cursor: "bad" }))
    ).toThrow(new ApiError("invalid_cursor", "Project list cursor is invalid", 400));
    expect(() =>
      parseProjectListParams(
        new URLSearchParams({ cursor: "2026-06-05T00:00:00.000Z|not a uuid" })
      )
    ).toThrow(new ApiError("invalid_cursor", "Project list cursor is invalid", 400));
  });

  it("requires ids arrays for batch operations", () => {
    expect(parseIdsBody({ ids: ["a", "b", "a", ""] })).toEqual(["a", "b"]);
    expect(() => parseIdsBody({ ids: [] })).toThrow(
      new ApiError("invalid_ids", "At least one id is required", 400)
    );
  });
});
