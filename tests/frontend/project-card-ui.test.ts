import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const uiSource = readFileSync("components/lovart-ui.tsx", "utf8");
const homeSource = readFileSync("components/lovart-home.tsx", "utf8");
const projectsSource = readFileSync("components/projects-page.tsx", "utf8");

describe("project card visual behavior", () => {
  it("uses the same cover-based anatomy for project and new-project cards", () => {
    expect(uiSource).toContain("project-card-cover");
    expect(uiSource).toContain("project-card-menu-button");
    expect(uiSource).not.toContain("border-t border-[var(--line)]");
    expect(uiSource).not.toContain("min-h-60");
    expect(homeSource).toContain("<EmptyProjectCard onClick={handleCreateBlankProject} />");
    expect(homeSource).not.toContain("h-[168px] w-56");
  });

  it("keeps project menus inside the viewport instead of always opening downward", () => {
    expect(uiSource).toContain("function projectMenuPosition");
    expect(uiSource).toContain("anchor.top - menuHeight - gap");
    expect(homeSource).toContain("projectMenuPosition(menuAnchor");
    expect(projectsSource).toContain("projectMenuPosition(menuAnchor");
  });

  it("merges batch-restore rows from the API instead of stale deleted cards", () => {
    expect(projectsSource).toContain("mergeProjectsByRecency");
    expect(projectsSource).toContain("const restored = await batchRestoreProjects");
    expect(projectsSource).toContain("restored.restoredProjects");
    expect(projectsSource).toContain("mergeProjectsByRecency(items, restored.restoredProjects)");
  });

  it("guards projects-page creation until auth is ready and surfaces failures", () => {
    const createSource = sectionSource(
      projectsSource,
      "async function handleCreateBlankProject()",
      "async function handleDeleteConfirm"
    );

    expect(createSource).toContain('if (authState !== "ready")');
    expect(createSource).toContain("try {");
    expect(createSource).toContain("catch (createError)");
    expect(createSource).toContain("setError(");
  });

  it("clears the home native file input after selection so the same file can be reattached", () => {
    expect(homeSource).toContain("event.currentTarget.value = \"\"");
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
