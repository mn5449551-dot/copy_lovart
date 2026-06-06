import { describe, expect, it } from "vitest";
import { validateImageAttachments } from "@/lib/frontend/upload-validation";

describe("upload validation", () => {
  it("accepts up to five jpg/png/webp images at 10MB or less", () => {
    const files = [
      file("a.png", "image/png", 1024),
      file("b.jpg", "image/jpeg", 1024),
      file("c.webp", "image/webp", 10 * 1024 * 1024)
    ];

    expect(validateImageAttachments(files)).toEqual({
      accepted: files,
      errors: []
    });
  });

  it("rejects unsupported, oversized, and overflow files with stable messages", () => {
    const files = [
      file("a.png", "image/png", 1024),
      file("b.gif", "image/gif", 1024),
      file("c.png", "image/png", 11 * 1024 * 1024),
      file("d.png", "image/png", 1024),
      file("e.png", "image/png", 1024),
      file("f.png", "image/png", 1024),
      file("g.png", "image/png", 1024)
    ];

    expect(validateImageAttachments(files)).toEqual({
      accepted: [files[0], files[3], files[4], files[5], files[6]],
      errors: [
        { fileName: "b.gif", message: "仅支持 jpg / png / webp 图片" },
        { fileName: "c.png", message: "单张图片不能超过 10MB" }
      ]
    });

    expect(validateImageAttachments([...files, file("h.png", "image/png", 1024)])).toMatchObject({
      errors: expect.arrayContaining([
        { fileName: "h.png", message: "一次最多上传 5 张图片" }
      ])
    });
  });
});

function file(name: string, type: string, size: number): File {
  return { name, type, size } as File;
}
