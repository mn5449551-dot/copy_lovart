"use client";

import { ArrowUp, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { FormEvent, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createBlankProject,
  createProjectFromMessage,
  createProjectFromMessageStream,
  deleteProject,
  listRecentProjects,
  renameProject,
  restoreProject,
  uploadAttachmentFile
} from "@/lib/frontend/api-client";
import { validateImageAttachments } from "@/lib/frontend/upload-validation";
import { getEnabledImageModels } from "@/lib/image-provider/models";
import {
  AttachmentThumbs,
  ConfirmDialog,
  EmptyProjectCard,
  ModelSelect,
  projectMenuPosition,
  ProjectCard,
  ProjectCardSkeleton,
  ThinkingToggle
} from "./lovart-ui";
import { useAnonymousSession } from "./use-anonymous-session";
import type { ProjectRow } from "@/lib/api/types";

export function LovartHome() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const authState = useAnonymousSession();
  const [prompt, setPrompt] = useState("");
  const [thinkingMode, setThinkingMode] = useState(false);
  const [selectedModel, setSelectedModel] = useState("gpt-image-2-vip");
  const [attachments, setAttachments] = useState<File[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [submitState, setSubmitState] = useState<"idle" | "submitting">("idle");
  const [menuProject, setMenuProject] = useState<ProjectRow | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<DOMRect | null>(null);
  const [renameTarget, setRenameTarget] = useState<ProjectRow | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<ProjectRow | null>(null);
  const [undoId, setUndoId] = useState<string | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const modelOptions = useMemo(() => getEnabledImageModels(), []);
  const recentQuery = useQuery({
    queryKey: ["projects", "recent"],
    queryFn: () => listRecentProjects(),
    enabled: authState === "ready"
  });
  const recentProjects = recentQuery.data?.items ?? [];
  // PRD: recent strip shows at most 4 cards. The server already caps this, but
  // guard the UI independently.
  const recentCards = recentProjects.slice(0, 4);
  const canSend =
    authState === "ready" &&
    submitState === "idle" &&
    (prompt.trim().length > 0 || attachments.length > 0);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canSend) {
      return;
    }

    setSubmitState("submitting");
    setUploadError(null);

    try {
      const submittedText = prompt;
      const submittedModel = selectedModel;
      const submittedThinkingMode = thinkingMode;
      const attachmentPaths = await Promise.all(
        attachments.map((file) => uploadAttachmentFile(file))
      );
      const input = {
        text: submittedText,
        attachmentPaths,
        referenceElementIds: [],
        model: submittedModel,
        thinkingMode: submittedThinkingMode
      };
      let didNavigate = false;
      const navigateToProject = (projectId: string, taskId?: string | null) => {
        if (didNavigate) {
          return;
        }

        didNavigate = true;
        void queryClient.invalidateQueries({ queryKey: ["projects"] });
        router.push(
          projectHref(projectId, {
            taskId,
            titlePending: submittedText.trim().length > 0
          })
        );
      };

      try {
        const streamResult = await createProjectFromMessageStream(input, {
          onEvent: (event) => {
            if (
              event.type === "turn-created" &&
              event.project?.id &&
              event.conversation &&
              event.userMessage &&
              event.assistantMessage !== undefined
            ) {
              navigateToProject(event.project.id);
            }
          }
        });

        if (streamResult) {
          navigateToProject(streamResult.project.id, streamResult.task?.id);
        }

        if (!didNavigate) {
          throw new Error("项目创建响应异常，请重试");
        }
      } catch {
        if (didNavigate) {
          return;
        }

        const result = await createProjectFromMessage(input);
        navigateToProject(result.project.id, result.task?.id);
      }
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "网络异常，请重试");
      setSubmitState("idle");
    }
  }

  async function handleCreateBlankProject() {
    if (authState !== "ready") {
      return;
    }

    try {
      const project = await createBlankProject();
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      router.push(`/projects/${project.id}`);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "网络异常，请重试");
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  function handleFileSelect(files: FileList | null) {
    if (!files) {
      return;
    }

    const result = validateImageAttachments([...attachments, ...Array.from(files)]);
    setAttachments(result.accepted);
    // Surface each distinct rejection reason, not just the first problem file.
    const reasons = [...new Set(result.errors.map((item) => item.message))];
    setUploadError(reasons.length > 0 ? reasons.join("；") : null);
  }

  async function handleRenameSubmit() {
    if (!renameTarget || !renameValue.trim()) {
      return;
    }

    await renameProject(renameTarget.id, renameValue.trim());
    setRenameTarget(null);
    setRenameValue("");
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) {
      return;
    }

    const target = deleteTarget;
    setDeleteTarget(null);
    await deleteProject(target.id);
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
    setUndoId(target.id);

    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
    }

    undoTimerRef.current = setTimeout(() => setUndoId(null), 5000);
  }

  async function handleUndo() {
    if (!undoId) {
      return;
    }

    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
    }

    await restoreProject(undoId);
    setUndoId(null);
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
  }

  return (
    <main className="relative flex min-h-screen min-w-[1280px] flex-col text-[var(--ink)]">
      <section className="flex flex-1 flex-col items-center justify-center px-6">
        <header className="mb-9 flex flex-col items-center text-center">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--ink)] text-sm font-semibold text-white">
              LV
            </span>
            <h1 className="text-3xl font-semibold tracking-tight">
              Lovart 让设计更简单
            </h1>
          </div>
          <p className="text-base text-[var(--muted)]">懂你的设计代理，帮你搞定一切</p>
        </header>

        <form
          onSubmit={handleSubmit}
          className="w-full max-w-[680px] rounded-2xl border border-[var(--line)] bg-white shadow-[0_24px_80px_rgba(25,24,22,0.08)]"
        >
          {attachments.length > 0 ? (
            <div className="border-b border-[var(--line)] px-4 py-3">
              <AttachmentThumbs
                files={attachments}
                onRemove={(file) =>
                  setAttachments((items) => items.filter((item) => item !== file))
                }
              />
            </div>
          ) : null}

          <textarea
            value={prompt}
            maxLength={2000}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="让 Lovart 制作一张高转化的电商产品图"
            className="min-h-[120px] w-full resize-none rounded-t-2xl bg-transparent px-5 pt-5 text-base leading-relaxed outline-none placeholder:text-[#b7b0a4]"
          />

          <div className="flex items-center justify-between px-4 py-3">
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                className="hidden"
                onChange={(event) => {
                  handleFileSelect(event.target.files);
                  event.currentTarget.value = "";
                }}
              />
              <button
                type="button"
                title="上传文件"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--line)] bg-white text-[var(--muted)]"
              >
                <Plus size={18} />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <ThinkingToggle
                active={thinkingMode}
                onToggle={() => setThinkingMode((value) => !value)}
              />
              <ModelSelect
                models={modelOptions.map((model) => ({ id: model.id, label: model.label }))}
                value={selectedModel}
                onChange={setSelectedModel}
              />
              <button
                type="submit"
                disabled={!canSend}
                title="发送"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--ink)] text-white disabled:cursor-not-allowed disabled:bg-[var(--line)]"
              >
                {submitState === "submitting" ? (
                  <Loader2 className="animate-spin" size={18} />
                ) : (
                  <ArrowUp size={18} />
                )}
              </button>
            </div>
          </div>
        </form>

        {uploadError ? (
          <div className="mt-3 w-full max-w-[680px] rounded-md border border-[var(--danger-soft-line)] bg-[var(--danger-soft-bg)] px-4 py-3 text-sm text-[var(--danger)]">
            {uploadError}
          </div>
        ) : null}
      </section>

      <footer className="border-t border-[var(--line)] px-10 py-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">最近项目</h2>
          {recentQuery.isLoading || recentProjects.length > 0 ? (
            <button
              type="button"
              onClick={() => router.push("/projects")}
              className="text-sm font-medium text-[var(--selection-blue)]"
            >
              查看全部
            </button>
          ) : null}
        </div>

        <div className="flex gap-4 overflow-x-auto pb-1">
          <div className="w-80 shrink-0">
            <EmptyProjectCard onClick={handleCreateBlankProject} />
          </div>
          {recentQuery.isLoading
            ? Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="w-80 shrink-0">
                  <ProjectCardSkeleton />
                </div>
              ))
            : recentCards.map((project: ProjectRow) => (
                <div key={project.id} className="w-80 shrink-0">
                  <ProjectCard
                    project={project}
                    menuOpen={menuProject?.id === project.id}
                    onClick={() => router.push(`/projects/${project.id}`)}
                    onMenuClick={(anchor) => {
                      setMenuProject(project);
                      setMenuAnchor(anchor);
                    }}
                  />
                </div>
              ))}
        </div>
      </footer>

      {menuProject ? (
        <div
          className="fixed inset-0 z-30"
          onClick={() => {
            setMenuProject(null);
            setMenuAnchor(null);
          }}
        >
          <div
            className="absolute w-56 rounded-2xl border border-[var(--line)] bg-white p-2 shadow-[0_18px_48px_rgba(25,24,22,0.16)]"
            style={
              menuAnchor
                ? projectMenuPosition(menuAnchor)
                : { bottom: 112, left: "50%", transform: "translateX(-50%)" }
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
          <div className="w-[360px] border border-[var(--line)] bg-white p-5 shadow-[0_24px_80px_rgba(25,24,22,0.18)]">
            <h2 className="text-lg font-semibold">重命名项目</h2>
            <input
              value={renameValue}
              maxLength={50}
              autoFocus
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setRenameValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  void handleRenameSubmit();
                }
              }}
              className="mt-4 h-11 w-full border border-[var(--line)] px-3 outline-none"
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

      {undoId ? (
        <div className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2 border border-[var(--line)] bg-white px-4 py-3 text-sm shadow-[0_18px_48px_rgba(25,24,22,0.12)]">
          已删除 ·{" "}
          <button type="button" onClick={handleUndo} className="font-medium text-[var(--selection-blue)]">
            撤销
          </button>
        </div>
      ) : null}
    </main>
  );
}

function projectHref(
  projectId: string,
  options: { taskId?: string | null; titlePending: boolean }
) {
  const params = new URLSearchParams();

  if (options.taskId) {
    params.set("taskId", options.taskId);
  }

  // Signal the canvas to poll for the asynchronously-derived project title.
  if (options.titlePending) {
    params.set("titlePending", "1");
  }

  const query = params.toString();
  return `/projects/${projectId}${query ? `?${query}` : ""}`;
}
