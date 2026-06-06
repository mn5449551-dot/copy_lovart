import { describe, expect, it } from "vitest";
import {
  SupabaseGeneratedImageStorage,
  resolveGeneratedImageBytes
} from "@/lib/api/generated-image-storage";
import type { SupabaseClient } from "@supabase/supabase-js";

const onePixelPng =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p94AAAAASUVORK5CYII=";

describe("generated image storage", () => {
  it("resolves base64 provider images with metadata", async () => {
    const image = await resolveGeneratedImageBytes({
      kind: "base64",
      base64: onePixelPng,
      mimeType: "image/png",
      raw: {}
    });

    expect(image).toMatchObject({
      mimeType: "image/png",
      width: 1,
      height: 1
    });
    expect(image.bytes.byteLength).toBeGreaterThan(0);
  });

  it("rejects unsafe provider image URLs before server-side fetching", async () => {
    await expect(
      resolveGeneratedImageBytes(
        {
          kind: "url",
          url: "http://169.254.169.254/latest/meta-data",
          raw: {}
        },
        async () => {
          throw new Error("unsafe URL should not be fetched");
        }
      )
    ).rejects.toMatchObject({
      code: "invalid_generated_image_url",
      status: 502
    });
  });

  it("rejects oversized provider image downloads before buffering", async () => {
    await expect(
      resolveGeneratedImageBytes(
        {
          kind: "url",
          url: "https://cdn.example.test/huge.png",
          raw: {}
        },
        async () =>
          new Response("not read", {
            status: 200,
            headers: {
              "content-type": "image/png",
              "content-length": String(26 * 1024 * 1024)
            }
          })
      )
    ).rejects.toMatchObject({
      code: "generated_image_too_large",
      status: 502
    });
  });

  it("stores generated images in the generated bucket with owner-prefixed paths", async () => {
    const uploads: Array<{
      bucket: string;
      path: string;
      options: { contentType?: string; upsert?: boolean };
    }> = [];
    const supabase = {
      storage: {
        from(bucket: string) {
          return {
            async upload(
              path: string,
              _body: Uint8Array,
              options: { contentType?: string; upsert?: boolean }
            ) {
              uploads.push({ bucket, path, options });
              return { data: { path }, error: null };
            }
          };
        }
      }
    } as unknown as SupabaseClient;
    const storage = new SupabaseGeneratedImageStorage(supabase, {
      now: () => new Date("2026-06-05T10:00:00.000Z")
    });

    const stored = await storage.storeGeneratedImage({
      ownerId: "owner-a",
      projectId: "project-a",
      taskId: "task-a",
      result: {
        kind: "base64",
        base64: onePixelPng,
        mimeType: "image/png",
        raw: {}
      }
    });

    expect(stored).toMatchObject({
      storagePath: "owner-a/project-a/generated/task-a-20260605100000.png",
      mimeType: "image/png",
      width: 1,
      height: 1
    });
    expect(uploads).toEqual([
      {
        bucket: "generated",
        path: "owner-a/project-a/generated/task-a-20260605100000.png",
        options: { contentType: "image/png", upsert: false }
      }
    ]);
  });

  it("removes generated storage objects by path for compensation", async () => {
    const removed: Array<{ bucket: string; paths: string[] }> = [];
    const supabase = {
      storage: {
        from(bucket: string) {
          return {
            async remove(paths: string[]) {
              removed.push({ bucket, paths });
              return { data: paths, error: null };
            }
          };
        }
      }
    } as unknown as SupabaseClient;
    const storage = new SupabaseGeneratedImageStorage(supabase);

    await storage.deleteGeneratedImage("owner-a/project-a/generated/task-a.png");

    expect(removed).toEqual([
      {
        bucket: "generated",
        paths: ["owner-a/project-a/generated/task-a.png"]
      }
    ]);
  });
});
