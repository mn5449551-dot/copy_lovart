const MAX_ATTACHMENTS = 5;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export type UploadValidationError = {
  fileName: string;
  message: string;
};

export function validateImageAttachments(files: File[]) {
  const accepted: File[] = [];
  const errors: UploadValidationError[] = [];

  for (const file of files) {
    if (!ALLOWED_TYPES.has(file.type)) {
      errors.push({
        fileName: file.name,
        message: "仅支持 jpg / png / webp 图片"
      });
      continue;
    }

    if (file.size > MAX_FILE_SIZE) {
      errors.push({
        fileName: file.name,
        message: "单张图片不能超过 10MB"
      });
      continue;
    }

    if (accepted.length >= MAX_ATTACHMENTS) {
      errors.push({
        fileName: file.name,
        message: "一次最多上传 5 张图片"
      });
      continue;
    }

    accepted.push(file);
  }

  return { accepted, errors };
}
