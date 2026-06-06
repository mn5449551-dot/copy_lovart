// Map an internal generation error code to the user-facing Chinese copy defined
// in the PRD "错误与提示口径" table. Keep these strings aligned with
// docs/specs/prd.md and docs/specs/models-api.md §7.1.
const GENERATION_ERROR_TEXT: Record<string, string> = {
  rate_limited: "请求过多，请稍后重试",
  timeout: "生成超时，请重试",
  model_not_found: "当前模型暂不可用，请切换模型后重试",
  forbidden: "当前模型暂不可用，请切换模型后重试",
  provider_unconfigured: "当前模型暂不可用，请切换模型后重试",
  content_policy: "图片未通过内容审核，请调整描述后重试",
  attachment_invalid: "参考图已失效，请重新上传后再试",
  input_too_large: "上传图片过大，请压缩后重试",
  model_unavailable: "当前模型暂不可用，请切换模型后重试"
};

const DEFAULT_GENERATION_ERROR_TEXT = "生成失败，请重试";

export function generationErrorText(code: string | null | undefined): string {
  if (!code) {
    return DEFAULT_GENERATION_ERROR_TEXT;
  }

  return GENERATION_ERROR_TEXT[code] ?? DEFAULT_GENERATION_ERROR_TEXT;
}
