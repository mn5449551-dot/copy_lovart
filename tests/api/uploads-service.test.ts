import { describe, expect, it } from "vitest";
import { signAttachmentUpload } from "@/lib/api/uploads-service";
import { InMemoryLovartRepository } from "@/lib/api/test-repository";

describe("uploads service", () => {
  it("signs valid attachment uploads with owner-prefixed private storage paths", async () => {
    const repository = new InMemoryLovartRepository();

    const result = await signAttachmentUpload(repository, "owner-a", {
      fileName: "Hero Image.PNG",
      mimeType: "image/png",
      fileSize: 1024
    });

    expect(result.bucket).toBe("attachments");
    expect(result.path).toMatch(/^owner-a\/attachments\/[a-z0-9-]+-hero-image\.png$/);
    expect(result.expiresIn).toBe(60);
    expect(result.signedUrl).toBeTruthy();
  });

  it("rejects unsupported mime types and oversized uploads", async () => {
    const repository = new InMemoryLovartRepository();

    await expect(
      signAttachmentUpload(repository, "owner-a", {
        fileName: "poster.gif",
        mimeType: "image/gif",
        fileSize: 1024
      })
    ).rejects.toMatchObject({ code: "invalid_upload_type", status: 400 });

    await expect(
      signAttachmentUpload(repository, "owner-a", {
        fileName: "poster.png",
        mimeType: "image/png",
        fileSize: 10 * 1024 * 1024 + 1
      })
    ).rejects.toMatchObject({ code: "invalid_upload_size", status: 400 });
  });
});
