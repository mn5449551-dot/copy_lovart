"use client";

import { ListChecks, Loader2, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  batchDeleteProjects,
  batchRestoreProjects,
  createBlankProject,
  deleteProject,
  listProjects,
  renameProject,
  restoreProject
} from "@/lib/frontend/api-client";
import type { ProjectRow } from "@/lib/api/types";
import {
  AppRail,
  ConfirmDialog,
  EmptyProjectCard,
  projectMenuPosition,
  ProjectCard,
  ProjectCardSkeleton
} from "./lovart-ui";
import { useAnonymousSession } from "./use-anonymous-session";

const PAGE_SIZE = 12;

// Merge restored projects back into the loaded grid, dedupe by id, and keep the
// update-time-descending order the list is sorted by.
function mergeProjectsByRecency(current: ProjectRow[], restored: ProjectRow[]) {
  const byId = new Map(current.map((project) => [project.id, project]));

  for (const project of restored) {
    byId.set(project.id, project);
  }

  return [...byId.values()].sort(
    (a, b) => b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id)
  );
}

export function ProjectsPage() {
  const router = useRouter();
  const authState = useAnonymousSession();
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [initialLoaded, setInitialLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Dedupe overlapping loads (React Strict Mode double-invoke, rapid sentinel
  // intersections) so we never fire two concurrent page requests.
  const loadingRef = useRef(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [menuProject, setMenuProject] = useState<ProjectRow | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<DOMRect | null>(null);
  const [renameTarget, setRenameTarget] = useState<ProjectRow | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ProjectRow | null>(null);
  const [confirmBatch, setConfirmBatch] = useState(false);
  const [undoProjects, setUndoProjects] = useState<ProjectRow[]>([]);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  function scheduleUndo(removed: ProjectRow[]) {
    setUndoProjects(removed);

    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
    }

    undoTimerRef.current = setTimeout(() => setUndoProjects([]), 5000);
  }

  useEffect(() => {
    if (authState !== "ready") {
      return;
    }

    void loadFirstPage();
  }, [authState]);

  async function loadFirstPage() {
    if (loadingRef.current) {
      return;
    }

    loadingRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const result = await listProjects({ limit: PAGE_SIZE });
      setProjects(result.items);
      setNextCursor(result.nextCursor);
      setInitialLoaded(true);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "加载失败");
    } finally {
      setLoading(false);
      loadingRef.current = false;
    }
  }

  async function loadMore() {
    if (!nextCursor || loadingRef.current) {
      return;
    }

    loadingRef.current = true;
    setLoading(true);
    setError(null);

    try {
      const result = await listProjects({ limit: PAGE_SIZE, cursor: nextCursor });
      setProjects((items) => [...items, ...result.items]);
      setNextCursor(result.nextCursor);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "加载失败");
    } finally {
      setLoading(false);
      loadingRef.current = false;
    }
  }

  // Infinite scroll: auto-load the next page when the sentinel scrolls into view.
  useEffect(() => {
    const node = sentinelRef.current;

    if (!node || !nextCursor) {
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) {
        void loadMore();
      }
    });

    observer.observe(node);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextCursor, loading]);

  async function handleCreateBlankProject() {
    if (authState !== "ready") {
      setError("连接尚未就绪，请稍后重试");
      return;
    }

    try {
      setError(null);
      const project = await createBlankProject();
      router.push(`/projects/${project.id}`);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "创建失败，请重试");
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) {
      return;
    }

    const target = deleteTarget;
    setDeleteTarget(null);
    await deleteProject(target.id);
    setProjects((items) => items.filter((item) => item.id !== target.id));
    scheduleUndo([target]);
  }

  async function handleBatchDeleteConfirm() {
    const removed = projects.filter((project) => selectedIds.has(project.id));
    setConfirmBatch(false);

    if (removed.length === 0) {
      return;
    }

    await batchDeleteProjects(removed.map((project) => project.id));
    setProjects((items) => items.filter((item) => !selectedIds.has(item.id)));
    scheduleUndo(removed);
    setSelectedIds(new Set());
    setSelectionMode(false);
  }

  async function handleUndo() {
    const removed = undoProjects;

    if (removed.length === 0) {
      return;
    }

    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
    }

    // Restore via API, then merge the recovered rows back into the already-loaded
    // grid (sorted by update time) instead of resetting to page 1 — this keeps
    // every previously loaded page visible and recovers all deleted projects.
    let restored = removed;

    if (removed.length === 1) {
      restored = [await restoreProject(removed[0].id)];
    } else {
      const restored = await batchRestoreProjects(removed.map((project) => project.id));
      setProjects((items) => mergeProjectsByRecency(items, restored.restoredProjects));
      setUndoProjects([]);
      return;
    }

    setProjects((items) => mergeProjectsByRecency(items, restored));
    setUndoProjects([]);
  }

  async function handleRenameSubmit() {
    if (!renameTarget || !renameValue.trim()) {
      return;
    }

    const updated = await renameProject(renameTarget.id, renameValue.trim());
    setProjects((items) =>
      items.map((item) => (item.id === updated.id ? updated : item))
    );
    setRenameTarget(null);
    setRenameValue("");
  }

  function toggleSelected(projectId: string) {
    setSelectedIds((current) => {
      const next = new Set(current);

      if (next.has(projectId)) {
        next.delete(projectId);
      } else {
        next.add(projectId);
      }

      return next;
    });
  }

  return (
    <main className="min-h-screen min-w-[1280px] text-[var(--ink)]">
      <div className="grid min-h-screen grid-cols-[88px_1fr]">
        <AppRail active="projects" onCreateProject={handleCreateBlankProject} />
        <section className="px-10 py-7">
          <header className="mb-8 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase text-[var(--muted)]">
                Lovart Workspace
              </p>
              <h1 className="mt-2 text-3xl font-semibold">项目</h1>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectionMode((value) => !value);
                  setSelectedIds(new Set());
                }}
                className="flex items-center gap-2 rounded-md border border-[var(--line)] bg-white px-4 py-2 text-sm font-medium"
              >
                <ListChecks size={16} />
                选择项目
              </button>
            </div>
          </header>

          <div className="grid grid-cols-4 gap-5">
            <EmptyProjectCard onClick={handleCreateBlankProject} />
            {!initialLoaded && loading
              ? Array.from({ length: PAGE_SIZE - 5 }).map((_, index) => (
                  <ProjectCardSkeleton key={`skeleton-${index}`} />
                ))
              : projects.map((project) => (
                  <ProjectCard
                    key={project.id}
                    project={project}
                    selectionMode={selectionMode}
                    selected={selectedIds.has(project.id)}
                    menuOpen={menuProject?.id === project.id}
                    onClick={() =>
                      selectionMode ? toggleSelected(project.id) : router.push(`/projects/${project.id}`)
                    }
                    onMenuClick={(anchor) => {
                      setMenuProject(project);
                      setMenuAnchor(anchor);
                    }}
                  />
                ))}
          </div>

          {loading && initialLoaded ? (
            <div className="mt-6 flex items-center justify-center gap-2 text-sm text-[var(--muted)]">
              <Loader2 className="animate-spin" size={16} />
              加载中
            </div>
          ) : error ? (
            <button
              type="button"
              onClick={() => (projects.length > 0 ? loadMore() : loadFirstPage())}
              className="mt-6 w-full border border-[var(--danger-soft-line)] bg-[var(--danger-soft-bg)] px-4 py-3 text-center text-sm text-[var(--danger)]"
            >
              加载失败，点击重试
            </button>
          ) : nextCursor ? (
            <div ref={sentinelRef} className="mt-6 h-10" aria-hidden />
          ) : projects.length > 0 ? (
            <p className="mt-6 text-center text-sm text-[var(--muted)]">到底了</p>
          ) : null}
        </section>
      </div>

      {selectionMode ? (
        <div className="fixed bottom-6 left-1/2 z-20 flex -translate-x-1/2 items-center gap-4 border border-[var(--line)] bg-white px-5 py-3 shadow-[0_18px_48px_rgba(25,24,22,0.12)]">
          <button
            type="button"
            onClick={() => setSelectedIds(new Set(projects.map((project) => project.id)))}
            className="text-sm font-medium"
          >
            全选
          </button>
          <span className="text-sm text-[var(--muted)]">已选 {selectedIds.size}</span>
          <button
            type="button"
            onClick={() => {
              setSelectionMode(false);
              setSelectedIds(new Set());
            }}
            className="text-sm"
          >
            取消
          </button>
          <button
            type="button"
            disabled={selectedIds.size === 0}
            onClick={() => setConfirmBatch(true)}
            className="flex items-center gap-2 rounded-md bg-[var(--danger)] px-4 py-2 text-sm font-medium text-white disabled:bg-[var(--line)]"
          >
            <Trash2 size={15} />
            删除
          </button>
        </div>
      ) : null}

      {menuProject ? (
        <div
          className="fixed inset-0 z-30"
          onClick={() => {
            setMenuProject(null);
            setMenuAnchor(null);
          }}
        >
          <div
            className="absolute w-56 rounded-2xl border border-[var(--line)] bg-white p-2 shadow-[0_18px_48px_rgba(25,24,22,0.14)]"
            style={
              menuAnchor
                ? projectMenuPosition(menuAnchor)
                : { right: 32, top: 96 }
            }
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                setRenameTarget(menuProject);
                setRenameValue(menuProject.title);
                setMenuProject(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-[var(--background)]"
            >
              <Pencil size={15} />
              重命名
            </button>
            <button
              type="button"
              onClick={() => {
                setDeleteTarget(menuProject);
                setMenuProject(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-[var(--danger)] hover:bg-[var(--danger-soft-bg)]"
            >
              <Trash2 size={15} />
              删除
            </button>
          </div>
        </div>
      ) : null}

      {renameTarget ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/25">
          <div className="w-[360px] border border-[var(--line)] bg-white p-5 shadow-[0_24px_80px_rgba(25,24,22,0.16)]">
            <h2 className="text-lg font-semibold">重命名项目</h2>
            <input
              value={renameValue}
              maxLength={50}
              onChange={(event) => setRenameValue(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  void handleRenameSubmit();
                }
              }}
              className="mt-4 h-11 w-full border border-[var(--line)] px-3 outline-none"
              autoFocus
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="rounded-md border border-[var(--line)] px-4 py-2 text-sm"
              >
                取消
              </button>
              <button
                type="button"
                disabled={!renameValue.trim()}
                onClick={handleRenameSubmit}
                className="rounded-md bg-[var(--ink)] px-4 py-2 text-sm text-white disabled:bg-[var(--line)]"
              >
                确定
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title={`确定删除项目『${deleteTarget.title}』吗？`}
          message="删除后可在 5 秒内撤销。"
          confirmLabel="删除"
          danger
          onConfirm={handleDeleteConfirm}
          onCancel={() => setDeleteTarget(null)}
        />
      ) : null}

      {confirmBatch ? (
        <ConfirmDialog
          title={`确定删除已选的 ${selectedIds.size} 个项目吗？`}
          message="删除后可在 5 秒内撤销。"
          confirmLabel="删除"
          danger
          onConfirm={handleBatchDeleteConfirm}
          onCancel={() => setConfirmBatch(false)}
        />
      ) : null}

      {undoProjects.length > 0 ? (
        <div className="fixed bottom-6 right-6 z-40 border border-[var(--line)] bg-white px-4 py-3 text-sm shadow-[0_18px_48px_rgba(25,24,22,0.12)]">
          已删除{undoProjects.length > 1 ? ` ${undoProjects.length} 个项目` : ""} ·{" "}
          <button type="button" onClick={handleUndo} className="font-medium text-[var(--selection-blue)]">
            撤销
          </button>
        </div>
      ) : null}
    </main>
  );
}
