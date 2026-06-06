import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const files = {
  globals: readFileSync("app/globals.css", "utf8"),
  ui: readFileSync("components/lovart-ui.tsx", "utf8"),
  home: readFileSync("components/lovart-home.tsx", "utf8"),
  projects: readFileSync("components/projects-page.tsx", "utf8"),
  canvasPage: readFileSync("components/canvas-page.tsx", "utf8"),
  canvasWorkspace: readFileSync("components/konva-canvas-workspace.tsx", "utf8")
};

const sharedUi = [files.ui, files.home, files.projects].join("\n");
const appUi = [
  files.ui,
  files.home,
  files.projects,
  files.canvasPage,
  files.canvasWorkspace
].join("\n");

describe("Lovart visual token system", () => {
  it("defines the design.md color tokens with spec-aligned values", () => {
    expect(files.globals).toContain("--canvas-bg: #f7f7f5");
    expect(files.globals).toContain("--surface: #ffffff");
    expect(files.globals).toContain("--surface-muted: #f2f1ee");
    expect(files.globals).toContain("--line-soft: #ebe7df");
    expect(files.globals).toContain("--selection-blue: #3f7cff");
    expect(files.globals).toContain("--danger: #a33224");
    expect(files.globals).toContain("--ink: #1f1f1d");
    expect(files.globals).toContain("--foreground: #1f1f1d");
    expect(files.globals).toContain("--canvas: #f7f7f5");
    expect(files.globals).not.toContain("--accent-warm");
  });

  it("keeps home, project list, and shared UI on neutral/blue/danger tokens", () => {
    expect(sharedUi).not.toMatch(/rgba\(18,\s*108,\s*87/i);
    expect(sharedUi).not.toMatch(/rgba\(215,\s*110,\s*61/i);
    expect(sharedUi).not.toMatch(/#8a2d1c|#8a3d24|#e4c2b7|#fff8f4/i);
    expect(files.ui).toContain("bg-[var(--surface-muted)]");
    expect(files.ui).toContain("var(--selection-blue)");
    expect(sharedUi).toContain("var(--danger)");
  });

  it("keeps the full app free of deprecated green/orange and legacy danger colors", () => {
    expect(appUi).not.toMatch(/rgba\(18,\s*108,\s*87/i);
    expect(appUi).not.toMatch(/rgba\(215,\s*110,\s*61/i);
    expect(appUi).not.toMatch(/#8a2d1c|#8a3d24|#e4c2b7|#fff8f4|#fff5f1/i);
  });
});
