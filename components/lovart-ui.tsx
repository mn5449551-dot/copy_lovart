"use client";

import type { ProjectRow } from "@/lib/api/types";
import type { AuthState } from "./use-anonymous-session";
import { getAssetDownload } from "@/lib/frontend/api-client";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  CheckCircle2,
  Clock,
  FileImage,
  FolderPlus,
  Hexagon,
  Home,
  Lightbulb,
  Loader2,
  MoreHorizontal,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

export const MODEL_DESCRIPTIONS: Record<string, string> = {
  "gpt-image-2-vip": "通用高质量 · 电商主图首选",
  "gemini-3-pro-image-preview": "多参考图 · 细节丰富",
};

type RectLike = Pick<DOMRect, "top" | "bottom" | "left">;

export function projectMenuPosition(
  anchor: RectLike | null,
  viewport = {
    width: typeof window === "undefined" ? 0 : window.innerWidth,
    height: typeof window === "undefined" ? 0 : window.innerHeight
  },
  menu = { width: 224, height: 124 }
) {
  if (!anchor || viewport.width === 0 || viewport.height === 0) {
    return { right: 32, top: 96 };
  }

  const gap = 8;
  const margin = 16;
  const menuWidth = menu.width;
  const menuHeight = menu.height;
  const left = Math.round(
    Math.min(Math.max(anchor.left, margin), viewport.width - menuWidth - margin)
  );
  const shouldOpenUp = anchor.bottom + gap + menuHeight > viewport.height - margin;
  const top = shouldOpenUp
    ? Math.max(margin, anchor.top - menuHeight - gap)
    : Math.min(anchor.bottom + gap, viewport.height - menuHeight - margin);

  return { top: Math.round(top), left };
}

export function AuthBadge({ state }: { state: AuthState }) {
  const content = {
    checking: {
      icon: <Loader2 className="animate-spin" size={15} />,
      label: "连接中"
    },
    ready: {
      icon: <CheckCircle2 size={15} />,
      label: "已保存"
    },
    "missing-env": {
      icon: <Clock size={15} />,
      label: "待配置"
    },
    error: {
      icon: <Clock size={15} />,
      label: "连接异常"
    }
  }[state];

  return (
    <div className="flex items-center gap-2 rounded-full border border-[var(--line)] bg-white px-3 py-2 text-sm text-[var(--muted)]">
      {content.icon}
      {content.label}
    </div>
  );
}

export function AppRail({
  active,
  onCreateProject
}: {
  active: "home" | "projects" | "canvas";
  onCreateProject?: () => void;
}) {
  return (
    <aside className="border-r border-[var(--line)] bg-[color-mix(in_srgb,var(--surface)_84%,transparent)] px-3 py-5 backdrop-blur">
      <Link
        href="/"
        className="mb-8 flex h-12 w-12 items-center justify-center rounded-md bg-[var(--ink)] text-sm font-semibold text-white"
        title="首页"
      >
        LV
      </Link>
      <nav className="flex flex-col gap-2">
        <RailButton label="新建项目" onClick={onCreateProject}>
          <FolderPlus size={20} />
        </RailButton>
        <RailLink href="/" label="首页" active={active === "home"}>
          <Home size={20} />
        </RailLink>
      </nav>
    </aside>
  );
}

export function ProjectCard({
  project,
  selected,
  selectionMode,
  menuOpen,
  onClick,
  onMenuClick
}: {
  project: ProjectRow;
  selected?: boolean;
  selectionMode?: boolean;
  menuOpen?: boolean;
  onClick: () => void;
  onMenuClick?: (anchor: DOMRect) => void;
}) {
  return (
    <article className="group relative min-w-0">
      <button type="button" onClick={onClick} className="block w-full text-left">
        <div className="project-card-cover relative aspect-[16/9] w-full overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface-muted)] shadow-inner transition group-hover:border-[var(--selection-blue)]">
          <div className="absolute inset-0 opacity-70 [background-image:linear-gradient(90deg,var(--line-soft)_1px,transparent_1px),linear-gradient(180deg,var(--line-soft)_1px,transparent_1px)] [background-size:24px_24px]" />
          <div className="absolute inset-0 flex items-center justify-center text-[var(--muted)]">
            <FileImage size={20} className="opacity-45" />
          </div>
          <ProjectCoverImage project={project} />
          {selectionMode ? (
            <span
              className={`absolute right-3 top-3 flex h-6 w-6 items-center justify-center border ${
                selected
                  ? "border-[var(--selection-blue)] bg-[var(--selection-blue)]"
                  : "border-[var(--line)] bg-white"
              }`}
            >
              {selected ? <span className="h-2.5 w-2.5 bg-white" /> : null}
            </span>
          ) : null}
        </div>
        <h3 className="mt-3 truncate pr-12 text-lg font-medium leading-tight">{project.title}</h3>
        <p className="mt-1 text-sm text-[var(--muted)]">
          更新于 {formatDate(project.updated_at)}
        </p>
      </button>
      {!selectionMode && onMenuClick ? (
        <button
          type="button"
          title="项目操作"
          aria-label="项目操作"
          aria-expanded={menuOpen}
          onClick={(event) =>
            onMenuClick(event.currentTarget.getBoundingClientRect())
          }
          className={`project-card-menu-button absolute right-0 bottom-7 flex h-10 w-10 items-center justify-center rounded-xl text-[var(--muted)] transition hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] focus-visible:bg-[var(--surface-muted)] focus-visible:opacity-100 focus-visible:outline-none ${
            menuOpen ? "bg-[var(--surface-muted)] opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
        >
          <MoreHorizontal size={18} />
        </button>
      ) : null}
    </article>
  );
}

function ProjectCoverImage({ project }: { project: ProjectRow }) {
  const assetId = project.cover_asset_id;
  // One shared cache entry per cover asset, reused across the home "recent"
  // strip and the full projects grid instead of one uncached fetch per card.
  const coverQuery = useQuery({
    queryKey: ["asset-download", assetId],
    queryFn: () => getAssetDownload(assetId as string),
    enabled: Boolean(assetId),
    staleTime: 50 * 60 * 1000,
    gcTime: 60 * 60 * 1000
  });
  const [failedAssetId, setFailedAssetId] = useState<string | null>(null);

  const coverUrl =
    assetId && failedAssetId !== assetId ? coverQuery.data?.signedUrl ?? null : null;

  if (!coverUrl) {
    return null;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={coverUrl}
      alt="项目封面"
      className="absolute inset-0 h-full w-full object-cover"
      // Fall back to the neutral placeholder if the signed cover fails to load.
      onError={() => setFailedAssetId(assetId)}
    />
  );
}

export function ProjectCardSkeleton() {
  return (
    <div className="min-w-0">
      <div className="project-card-cover aspect-[16/9] animate-pulse rounded-2xl bg-[var(--surface-muted)]" />
      <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--surface-muted)]" />
      <div className="mt-2 h-3 w-1/3 animate-pulse rounded bg-[var(--surface-muted)]" />
    </div>
  );
}

export function EmptyProjectCard({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group block w-full text-left"
    >
      <span className="project-card-cover flex aspect-[16/9] w-full items-center justify-center rounded-2xl border border-dashed border-[var(--line)] bg-[color-mix(in_srgb,var(--surface)_72%,transparent)] text-[var(--muted)] transition group-hover:border-[var(--selection-blue)] group-hover:bg-white">
        <FolderPlus size={28} />
      </span>
      <span className="mt-3 block text-lg font-medium leading-tight text-[var(--ink)]">新建项目</span>
    </button>
  );
}

export function formatDate(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "short",
    day: "numeric"
  }).format(new Date(value));
}

function RailLink({
  active,
  children,
  href,
  label
}: {
  active?: boolean;
  children: React.ReactNode;
  href: string;
  label: string;
}) {
  return (
    <Link
      href={href}
      title={label}
      className={`flex h-12 w-12 items-center justify-center rounded-md border ${
        active
          ? "border-[var(--ink)] bg-[var(--ink)] text-white"
          : "border-transparent text-[var(--muted)] hover:border-[var(--line)] hover:bg-white"
      }`}
    >
      {children}
    </Link>
  );
}

function RailButton({
  children,
  label,
  onClick
}: {
  children: React.ReactNode;
  label: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      onClick={onClick}
      className="flex h-12 w-12 items-center justify-center rounded-md border border-transparent text-[var(--muted)] hover:border-[var(--line)] hover:bg-white"
    >
      {children}
    </button>
  );
}

export function ThinkingToggle({
  active,
  onToggle,
  size = 9
}: {
  active: boolean;
  onToggle: () => void;
  size?: number;
}) {
  return (
    <button
      type="button"
      title="思考模式"
      aria-pressed={active}
      onClick={onToggle}
      className={`flex items-center justify-center rounded-md border ${
        active
          ? "border-[var(--selection-blue)] bg-[color-mix(in_srgb,var(--selection-blue)_12%,transparent)] text-[var(--selection-blue)]"
          : "border-[var(--line)] bg-white text-[var(--muted)]"
      }`}
      style={{ height: `${size * 4}px`, width: `${size * 4}px` }}
    >
      <Lightbulb size={Math.round(size * 2)} />
    </button>
  );
}

export function ModelSelect({
  models,
  value,
  onChange,
  size = 9
}: {
  models: { id: string; label: string }[];
  value: string;
  onChange: (modelId: string) => void;
  size?: number;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const current = models.find((model) => model.id === value);

  useEffect(() => {
    if (!open) {
      return;
    }

    function onClickOutside(event: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [open]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        title="选择模型"
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-1.5 rounded-md border border-[var(--line)] bg-white px-2 text-[var(--muted)]"
        style={{ height: `${size * 4}px` }}
      >
        <Hexagon size={Math.round(size * 2)} />
        <span className="max-w-32 truncate text-xs">{current?.label ?? "模型"}</span>
      </button>
      {open ? (
        <div className="absolute bottom-[calc(100%+8px)] right-0 z-30 w-64 border border-[var(--line)] bg-white p-1 shadow-[0_18px_48px_rgba(25,24,22,0.16)]">
          {models.map((model) => (
            <button
              key={model.id}
              type="button"
              onClick={() => {
                onChange(model.id);
                setOpen(false);
              }}
              className="flex w-full items-start gap-2 rounded-md px-3 py-2 text-left hover:bg-[var(--background)]"
            >
              <span className="mt-0.5 w-4 shrink-0 text-[var(--selection-blue)]">
                {model.id === value ? <Check size={15} /> : null}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{model.label}</span>
                <span className="block truncate text-xs text-[var(--muted)]">
                  {MODEL_DESCRIPTIONS[model.id] ?? "绘画模型"}
                </span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function AttachmentThumbs({
  files,
  onRemove
}: {
  files: File[];
  onRemove: (file: File) => void;
}) {
  if (files.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap gap-2">
      {files.map((file) => (
        <AttachmentThumb key={`${file.name}-${file.size}`} file={file} onRemove={() => onRemove(file)} />
      ))}
    </div>
  );
}

function AttachmentThumb({ file, onRemove }: { file: File; onRemove: () => void }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);

  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  return (
    <div className="group relative h-16 w-16 overflow-hidden rounded-md border border-[var(--line)] bg-white">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={file.name} className="h-full w-full object-cover" />
      <button
        type="button"
        title="移除附件"
        onClick={onRemove}
        className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--ink)] text-white"
      >
        <X size={12} />
      </button>
    </div>
  );
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel = "确定",
  cancelLabel = "取消",
  danger,
  extra,
  onConfirm,
  onCancel
}: {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  extra?: React.ReactNode;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30"
      onClick={onCancel}
    >
      <div
        className="w-[380px] border border-[var(--line)] bg-white p-5 shadow-[0_24px_80px_rgba(25,24,22,0.18)]"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="text-lg font-semibold">{title}</h2>
        {message ? (
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">{message}</p>
        ) : null}
        {extra ? <div className="mt-4">{extra}</div> : null}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-[var(--line)] px-4 py-2 text-sm"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-md px-4 py-2 text-sm text-white ${
              danger ? "bg-[var(--danger)]" : "bg-[var(--ink)]"
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
