import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type {
  CanvasElementRow,
  GeneratedAssetRow,
  GenerationTaskRow
} from "@/lib/api/types";
import {
  SELECTION_BLUE,
  computeLayerReorderAvailability,
  computeSelectedOverlayLayout,
  computeTaskPlaceholderVisual,
  formatSelectedAssetLabel
} from "@/components/konva-canvas-workspace";

const canvasWorkspaceSource = readFileSync(
  new URL("../../components/konva-canvas-workspace.tsx", import.meta.url),
  "utf8"
);
const canvasPageSource = readFileSync(
  new URL("../../components/canvas-page.tsx", import.meta.url),
  "utf8"
);

function element(partial: Partial<CanvasElementRow> = {}): CanvasElementRow {
  return {
    id: "element-a",
    owner_id: "owner-a",
    project_id: "project-a",
    asset_id: "asset-a",
    x: 100,
    y: 200,
    width: 320,
    height: 180,
    z_index: 0,
    created_at: "2026-06-05T00:00:00.000Z",
    updated_at: "2026-06-05T00:00:00.000Z",
    ...partial
  };
}

function asset(partial: Partial<GeneratedAssetRow> = {}): GeneratedAssetRow {
  return {
    id: "asset-a",
    owner_id: "owner-a",
    project_id: "project-a",
    task_id: null,
    name: "小狗",
    storage_path: "owner/project/generated/dog.png",
    mime_type: "image/png",
    width: 1060,
    height: 1060,
    file_size: 1200,
    created_at: "2026-06-05T00:00:00.000Z",
    ...partial
  };
}

function task(partial: Partial<GenerationTaskRow> = {}): GenerationTaskRow {
  return {
    id: "task-a",
    owner_id: "owner-a",
    project_id: "project-a",
    conversation_id: "conversation-a",
    message_id: "message-a",
    status: "running",
    model: "gpt-image-2-vip",
    thinking_mode: false,
    prompt: "生成一只小狗",
    input_refs: { modelParams: { size: "1536x1024" } },
    provider: "laozhang",
    provider_request_id: null,
    estimated_seconds: 120,
    error_code: null,
    error_message: null,
    result_asset_id: null,
    started_at: null,
    finished_at: null,
    created_at: "2026-06-05T00:00:00.000Z",
    updated_at: "2026-06-05T00:00:00.000Z",
    ...partial
  };
}

describe("canvas visual UI helpers", () => {
  it("keeps canvas selection accents on Lovart blue instead of the old green", () => {
    expect(canvasWorkspaceSource).not.toMatch(/rgba\(18,\s*108,\s*87/i);
    expect(canvasWorkspaceSource).toContain("rgba(63,124,255,0.08)");
    expect(canvasWorkspaceSource).toContain("rgba(63,124,255,0.12)");
    expect(canvasWorkspaceSource).toContain("rgba(63,124,255,0.3)");
  });

  it("does not render the canvas empty hint when a task placeholder is present", () => {
    expect(canvasWorkspaceSource).toContain(
      "elements.length === 0 && !taskPlaceholder"
    );
    expect(canvasWorkspaceSource).toContain("输入你的想法开始创作，或按 C 开始对话");
  });

  it("keeps selected toolbar limited to real operations, not fake quick action entry points", () => {
    expect(canvasWorkspaceSource).not.toContain("快捷编辑 Tab");
    expect(canvasWorkspaceSource).not.toMatch(/>\s*快捷编辑\s*</);
    expect(canvasWorkspaceSource).not.toContain("快捷操作");
    expect(canvasWorkspaceSource).not.toContain('aria-label="已选图片快捷操作"');
    expect(canvasWorkspaceSource).toContain('aria-label="复制"');
    expect(canvasWorkspaceSource).toContain('aria-label="下载"');
    expect(canvasWorkspaceSource).toContain('aria-label="预览"');
    expect(canvasWorkspaceSource).toContain('aria-label="删除"');
  });

  it("wires C from the focused canvas to the prompt without hijacking text editing", () => {
    expect(canvasWorkspaceSource).toMatch(
      /key === "c" && !event\.metaKey && !event\.ctrlKey/
    );
    expect(canvasWorkspaceSource).toContain("onFocusPrompt();");
    expect(canvasWorkspaceSource).toContain("isTextEditingTarget(target)");
    expect(canvasWorkspaceSource).toContain("isContentEditable");
    expect(canvasPageSource).toContain("setPanelCollapsed(false)");
    expect(canvasPageSource).toContain("requestAnimationFrame(() =>");
    expect(canvasPageSource).toContain("promptInputRef.current?.focus();");
  });

  it("uses Lovart blue selection and labels selected assets with original dimensions", () => {
    expect(SELECTION_BLUE).toBe("#3f7cff");
    expect(formatSelectedAssetLabel(element(), asset())).toEqual({
      name: "小狗",
      dimensions: "1060 x 1060",
      text: "小狗 1060 x 1060"
    });
    expect(formatSelectedAssetLabel(element(), null)).toEqual({
      name: "生成图片",
      dimensions: "320 x 180",
      text: "生成图片 320 x 180"
    });
  });

  it("positions selected asset info and toolbar against the selected image", () => {
    const layout = computeSelectedOverlayLayout(
      element(),
      asset(),
      { x: 10, y: 20, scale: 0.5 },
      { width: 800, height: 600 }
    );

    expect(layout.rect).toEqual({ left: 60, top: 120, width: 160, height: 90 });
    expect(layout.info.text).toBe("小狗 1060 x 1060");
    expect(layout.info.top).toBeLessThan(layout.rect.top);
    expect(layout.toolbar.top).toBeLessThan(layout.info.top);
  });

  it("uses a gray in-canvas placeholder sized from model params", () => {
    const placeholder = computeTaskPlaceholderVisual(task(), []);

    expect(placeholder).toMatchObject({
      kind: "running",
      title: "Generating",
      message: "生成中",
      action: "cancel",
      box: { x: -280, y: -187, width: 560, height: 373 }
    });
  });

  it("keeps the active generation timer and cancel action in the bottom status row only", () => {
    const messageBubbleSource = sectionSource(canvasPageSource, "function MessageBubble");
    const statusRowSource = sectionSource(
      canvasPageSource,
      "function GenerationStatusRow",
      "function mergeVisibleMessages"
    );

    expect(messageBubbleSource).not.toContain("formatElapsed(elapsed)");
    expect(messageBubbleSource).not.toContain("formatEstimate(task?.estimated_seconds");
    expect(messageBubbleSource).not.toContain("onClick={() => onCancel(task.id)}");
    expect(statusRowSource).toContain("formatElapsed(elapsed)");
    expect(statusRowSource).toContain("onClick={() => onCancel(task.id)}");
  });

  it("refreshes shared canvas data when a project-level task completes in another conversation", () => {
    expect(canvasPageSource).toContain("previousProjectActiveTaskRef");
    expect(canvasPageSource).toContain('queryKey: ["project-active-task", projectId]');
    expect(canvasPageSource).toContain('queryKey: ["project", projectId]');
    expect(canvasPageSource).toContain('queryKey: ["assets", projectId]');
    expect(canvasPageSource).toContain('queryKey: ["messages", previous.conversationId]');
    expect(canvasPageSource).toContain(
      'queryKey: ["conversation-tasks", previous.conversationId]'
    );
  });

  it("catches cancel/retry request failures with PRD-friendly copy", () => {
    const cancelSource = sectionSource(
      canvasPageSource,
      "async function handleCancelTask",
      "async function handleRetryTask"
    );
    const retrySource = sectionSource(
      canvasPageSource,
      "async function handleRetryTask",
      "function handleFileSelect"
    );

    expect(canvasPageSource).toContain("function displayApiError");
    expect(canvasPageSource).toContain("task_in_progress");
    expect(cancelSource).toContain("catch (error)");
    expect(cancelSource).toContain("setNotice(displayApiError(error))");
    expect(retrySource).toContain("catch (error)");
    expect(retrySource).toContain("setNotice(displayApiError(error))");
  });

  it("uses a plus upload menu instead of opening the native picker directly", () => {
    expect(canvasPageSource).toContain("uploadMenuOpen");
    expect(canvasPageSource).toContain("setUploadMenuOpen((value) => !value)");
    expect(canvasPageSource).toContain("上传文件");
    expect(canvasPageSource).toContain("fileInputRef.current?.click();");
  });

  it("keeps a transient canceled status row and wraps long user messages", () => {
    const messageBubbleSource = sectionSource(canvasPageSource, "function MessageBubble");
    const statusRowSource = sectionSource(
      canvasPageSource,
      "function GenerationStatusRow",
      "function mergeVisibleMessages"
    );

    expect(canvasPageSource).toContain("recentCanceledTask");
    expect(statusRowSource).toContain('task.status === "canceled"');
    expect(messageBubbleSource).toContain("break-words");
    expect(messageBubbleSource).toContain("[overflow-wrap:anywhere]");
  });

  it("confirms put-back from generated history before creating a canvas element", () => {
    expect(canvasWorkspaceSource).toContain("putBackTarget");
    expect(canvasWorkspaceSource).toContain("ConfirmDialog");
    expect(canvasWorkspaceSource).toContain("confirmPutBack");
    expect(canvasWorkspaceSource).toContain("放回画布");
  });

  it("fits image previews inside the current viewport by default", () => {
    const messagePreviewSource = sectionSource(
      canvasPageSource,
      "{preview ? (",
      ") : null}"
    );
    const canvasPreviewSource = sectionSource(
      canvasWorkspaceSource,
      "{previewAssetId ? (",
      ") : null}"
    );

    expect(messagePreviewSource).toContain("max-h-[calc(100vh-180px)]");
    expect(messagePreviewSource).toContain("max-w-[calc(100vw-160px)]");
    expect(canvasPreviewSource).toContain("max-h-[calc(100vh-180px)]");
    expect(canvasPreviewSource).toContain("max-w-[calc(100vw-160px)]");
    expect(messagePreviewSource).not.toContain("overflow-auto");
    expect(canvasPreviewSource).not.toContain("overflow-auto");
  });

  it("places failed placeholders beside existing content and exposes retry", () => {
    const placeholder = computeTaskPlaceholderVisual(
      task({
        status: "failed",
        error_code: "provider_error",
        input_refs: { modelParams: { aspectRatio: "16:9" } }
      }),
      [element({ x: -280, y: -157, width: 560, height: 315 })]
    );

    expect(placeholder).toMatchObject({
      kind: "failed",
      title: "生成失败",
      action: "retry",
      box: { x: 328, y: -157, width: 560, height: 315 }
    });
  });

  it("disables impossible layer reorder directions at stack boundaries", () => {
    const bottom = element({ id: "bottom", z_index: 0 });
    const top = element({ id: "top", z_index: 1 });

    expect(computeLayerReorderAvailability([bottom], bottom.id)).toEqual({
      canMoveUp: false,
      canMoveDown: false
    });
    expect(computeLayerReorderAvailability([bottom, top], top.id)).toEqual({
      canMoveUp: false,
      canMoveDown: true
    });
    expect(computeLayerReorderAvailability([bottom, top], bottom.id)).toEqual({
      canMoveUp: true,
      canMoveDown: false
    });
  });

  it("clears space-to-pan state when focus leaves the canvas or the keyup lands globally", () => {
    expect(canvasWorkspaceSource).toContain("function resetPanGesture");
    expect(canvasWorkspaceSource).toContain('window.addEventListener("keyup"');
    expect(canvasWorkspaceSource).toContain("onBlur={resetPanGesture}");
  });

  it("renders generated-file put-back as a real sibling button, not a nested role button", () => {
    const assetsPanelSource = sectionSource(
      canvasWorkspaceSource,
      '{panel === "layers" ? (',
      "{previewAssetId ? ("
    );

    expect(assetsPanelSource).not.toContain('role="button"');
    expect(assetsPanelSource).not.toContain("tabIndex={0}");
    expect(assetsPanelSource).toContain('title="放回画布"');
  });
});

function sectionSource(source: string, signature: string, endSignature?: string) {
  const start = source.indexOf(signature);
  expect(start).toBeGreaterThanOrEqual(0);

  if (endSignature) {
    const end = source.indexOf(endSignature, start + signature.length);
    expect(end).toBeGreaterThan(start);
    return source.slice(start, end);
  }

  return source.slice(start);
}
