import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import * as canvasWorkspace from "@/components/konva-canvas-workspace";
import type { AssetDownloadResponse } from "@/lib/frontend/api-client";

const canvasWorkspaceSource = readFileSync(
  new URL("../../components/konva-canvas-workspace.tsx", import.meta.url),
  "utf8"
);

type CanvasImageLoadRequest = {
  assetId: string;
  signedUrl: string;
};

type CanvasImageLoadState<TImage> = {
  cache: Map<string, TImage>;
  loading: Map<string, string>;
  currentIds: Set<string>;
};

type CanvasImageLoadHelpers = typeof canvasWorkspace & {
  createCanvasImageLoadState?: <TImage>() => CanvasImageLoadState<TImage>;
  reconcileCanvasImageLoads?: <TImage>(
    state: CanvasImageLoadState<TImage>,
    downloads: Record<string, AssetDownloadResponse>
  ) => CanvasImageLoadRequest[];
  completeCanvasImageLoad?: <TImage>(
    state: CanvasImageLoadState<TImage>,
    request: CanvasImageLoadRequest,
    image: TImage
  ) => boolean;
  failCanvasImageLoad?: <TImage>(
    state: CanvasImageLoadState<TImage>,
    request: CanvasImageLoadRequest
  ) => boolean;
  canvasImageSnapshot?: <TImage>(
    state: CanvasImageLoadState<TImage>
  ) => Record<string, TImage>;
};

const helpers = canvasWorkspace as CanvasImageLoadHelpers;

function assetDownload(assetId: string, signedUrl: string): AssetDownloadResponse {
  return {
    assetId,
    fileName: `${assetId}.png`,
    signedUrl,
    expiresIn: 3600
  };
}

describe("canvas image loading", () => {
  it("starts loading when downloads arrive after the canvas first rendered without URLs", () => {
    expect(helpers.createCanvasImageLoadState).toBeTypeOf("function");
    expect(helpers.reconcileCanvasImageLoads).toBeTypeOf("function");
    expect(helpers.canvasImageSnapshot).toBeTypeOf("function");

    const state = helpers.createCanvasImageLoadState!<unknown>();

    expect(helpers.reconcileCanvasImageLoads!(state, {})).toEqual([]);
    expect(helpers.canvasImageSnapshot!(state)).toEqual({});

    expect(
      helpers.reconcileCanvasImageLoads!(state, {
        "asset-a": assetDownload("asset-a", "https://storage.example/a.png")
      })
    ).toEqual([
      {
        assetId: "asset-a",
        signedUrl: "https://storage.example/a.png"
      }
    ]);
    expect(state.loading.get("asset-a")).toBe("https://storage.example/a.png");
  });

  it("keeps the latest signed URL retry alive when an older image request fails", () => {
    expect(helpers.createCanvasImageLoadState).toBeTypeOf("function");
    expect(helpers.reconcileCanvasImageLoads).toBeTypeOf("function");
    expect(helpers.failCanvasImageLoad).toBeTypeOf("function");
    expect(helpers.completeCanvasImageLoad).toBeTypeOf("function");
    expect(helpers.canvasImageSnapshot).toBeTypeOf("function");

    const state = helpers.createCanvasImageLoadState!<{ decoded: true }>();

    expect(
      helpers.reconcileCanvasImageLoads!(state, {
        "asset-a": assetDownload("asset-a", "https://storage.example/old.png")
      })
    ).toEqual([
      {
        assetId: "asset-a",
        signedUrl: "https://storage.example/old.png"
      }
    ]);

    expect(
      helpers.reconcileCanvasImageLoads!(state, {
        "asset-a": assetDownload("asset-a", "https://storage.example/new.png")
      })
    ).toEqual([
      {
        assetId: "asset-a",
        signedUrl: "https://storage.example/new.png"
      }
    ]);

    expect(
      helpers.failCanvasImageLoad!(state, {
        assetId: "asset-a",
        signedUrl: "https://storage.example/old.png"
      })
    ).toBe(false);
    expect(state.loading.get("asset-a")).toBe("https://storage.example/new.png");

    const decodedImage = { decoded: true };
    expect(
      helpers.completeCanvasImageLoad!(
        state,
        {
          assetId: "asset-a",
          signedUrl: "https://storage.example/new.png"
        },
        decodedImage
      )
    ).toBe(true);
    expect(helpers.canvasImageSnapshot!(state)).toEqual({
      "asset-a": decodedImage
    });
  });

  it("does not force CORS mode for signed storage URLs used only for display", () => {
    expect(canvasWorkspaceSource).not.toContain('image.crossOrigin = "anonymous"');
  });
});
