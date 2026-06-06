import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const canvasPageSource = readFileSync(
  new URL("../../components/canvas-page.tsx", import.meta.url),
  "utf8"
);

describe("canvas conversation mode controls", () => {
  it("toggles thinking mode without creating an empty conversation", () => {
    const thinkingToggleSource = sectionSource(
      canvasPageSource,
      "function handleThinkingToggle()",
      "async function handleSend"
    );

    expect(thinkingToggleSource).toContain("setThinkingMode((value) => !value)");
    expect(thinkingToggleSource).not.toContain('kind: "thinking"');
    expect(thinkingToggleSource).not.toContain("handleCreateConversation");
  });

  it("asks for confirmation before the header plus creates a conversation", () => {
    const newConversationSource = sectionSource(
      canvasPageSource,
      "function handleNewConversation()",
      "function handleThinkingToggle"
    );
    const dialogSource = sectionSource(canvasPageSource, "{pendingSwitch ? (", ") : null}");

    expect(newConversationSource).toContain('setPendingSwitch({ kind: "new" })');
    expect(newConversationSource).not.toContain("requestConversationSwitch");
    expect(dialogSource).toContain('"新建对话？"');
    expect(dialogSource).toContain('"创建新的空白对话。画布内容会继续保留。"');
  });

  it("keeps an optimistic local conversation selected until it is persisted", () => {
    expect(canvasPageSource).toMatch(
      /const currentConversationIsLocal =\s*selectedConversationId\?\.startsWith/
    );
    expect(canvasPageSource).toContain("makeLocalConversation");
    expect(canvasPageSource).toContain(
      "const activeConversation = currentConversation ?? optimisticLocalConversation"
    );
  });

  it("uses a stable project-scoped download query for canvas assets", () => {
    expect(canvasPageSource).toContain("const EMPTY_DOWNLOADS");
    expect(canvasPageSource).toContain("const assetIdsKey");
    expect(canvasPageSource).toContain('queryKey: ["asset-downloads", projectId, assetIdsKey]');
    expect(canvasPageSource).toContain("const downloads = downloadsQuery.data ?? EMPTY_DOWNLOADS");
  });

  it("shows a recoverable project-load error instead of an endless canvas spinner", () => {
    expect(canvasPageSource).toContain("projectQuery.isError");
    expect(canvasPageSource).toContain("项目加载失败");
    expect(canvasPageSource).toContain("router.push(\"/projects\")");
  });

  it("clears the native file input after selection so the same file can be reattached", () => {
    expect(canvasPageSource).toContain("event.currentTarget.value = \"\"");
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
