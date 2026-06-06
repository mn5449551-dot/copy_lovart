"use client";

import {
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileImage,
  History,
  Layers3,
  Maximize,
  Minus,
  Palette,
  Plus,
  Trash2,
  X,
  ZoomIn,
  ZoomOut
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Group, Image as KonvaImage, Layer, Rect, Stage, Text, Transformer } from "react-konva";
import type Konva from "konva";
import type { KonvaEventObject } from "konva/lib/Node";
import type { CanvasElementRow, GeneratedAssetRow, ProjectRow } from "@/lib/api/types";
import type { AssetDownloadResponse } from "@/lib/frontend/api-client";
import {
  createCanvasElement,
  deleteCanvasElement,
  getAssetDownload,
  patchCanvasElement,
  updateProjectBackground
} from "@/lib/frontend/api-client";
import { downloadFromUrl } from "@/lib/frontend/download";
import { generationErrorText } from "@/lib/api/generation-error-text";
import type { GenerationTaskRow } from "@/lib/api/types";
import { ConfirmDialog } from "./lovart-ui";
import {
  fitViewToElements,
  clampScale,
  normalizeUniformResize,
  zoomAtPoint,
  type CanvasView,
  type Point
} from "@/lib/frontend/canvas-math";

type WorkspacePanel = "background" | "layers" | "assets" | null;

export const SELECTION_BLUE = "#3f7cff";
const DANGER_RED = "#a33224";

const SELECTED_INFO_HEIGHT = 30;
const SELECTED_TOOLBAR_HEIGHT = 42;
const SELECTED_TOOLBAR_WIDTH = 296;
const FLOATING_EDGE_PADDING = 12;
const TASK_PLACEHOLDER_MAX_SIZE = 560;
const TASK_PLACEHOLDER_DEFAULT_SIZE = 540;
const TASK_PLACEHOLDER_GAP = 48;

type Size = {
  width: number;
  height: number;
};

type ScreenRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type WorldRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type SelectedAssetLabel = {
  name: string;
  dimensions: string;
  text: string;
};

export type SelectedOverlayLayout = {
  rect: ScreenRect;
  info: {
    left: number;
    top: number;
    width: number;
    text: string;
    name: string;
    dimensions: string;
  };
  toolbar: {
    left: number;
    top: number;
    width: number;
  };
};

export type TaskPlaceholderVisual = {
  kind: "running" | "failed";
  title: string;
  message: string;
  action: "cancel" | "retry";
  box: WorldRect;
};

export function formatSelectedAssetLabel(
  element: Pick<CanvasElementRow, "width" | "height">,
  asset: Pick<GeneratedAssetRow, "name" | "width" | "height"> | null | undefined
): SelectedAssetLabel {
  const name = shortAssetName(asset?.name);
  const width = Math.max(1, Math.round(asset?.width ?? element.width));
  const height = Math.max(1, Math.round(asset?.height ?? element.height));
  const dimensions = `${width} x ${height}`;

  return {
    name,
    dimensions,
    text: `${name} ${dimensions}`
  };
}

export function computeSelectedOverlayLayout(
  element: Pick<CanvasElementRow, "x" | "y" | "width" | "height">,
  asset: Pick<GeneratedAssetRow, "name" | "width" | "height"> | null | undefined,
  view: CanvasView,
  stageSize: Size,
  reservedLeft = 0
): SelectedOverlayLayout {
  const rect = worldToScreenRect(element, view);
  const label = formatSelectedAssetLabel(element, asset);
  const minLeft = FLOATING_EDGE_PADDING + reservedLeft;
  const viewportWidth = Math.max(FLOATING_EDGE_PADDING * 2 + 1, stageSize.width);
  const viewportHeight = Math.max(FLOATING_EDGE_PADDING * 2 + 1, stageSize.height);
  const availableOverlayWidth = Math.max(
    1,
    viewportWidth - minLeft - FLOATING_EDGE_PADDING
  );
  const infoWidth = Math.min(
    Math.max(220, Math.min(440, rect.width + 28)),
    availableOverlayWidth
  );
  const toolbarWidth = Math.min(
    SELECTED_TOOLBAR_WIDTH,
    availableOverlayWidth
  );
  const enoughRoomAbove =
    rect.top >=
    FLOATING_EDGE_PADDING +
      SELECTED_TOOLBAR_HEIGHT +
      SELECTED_INFO_HEIGHT +
      12;
  const infoTop = enoughRoomAbove
    ? rect.top - SELECTED_INFO_HEIGHT - 4
    : rect.top + 8;
  const toolbarTop = enoughRoomAbove
    ? rect.top - SELECTED_INFO_HEIGHT - SELECTED_TOOLBAR_HEIGHT - 12
    : rect.top + rect.height + 8;

  return {
    rect,
    info: {
      left: clamp(
        rect.left,
        minLeft,
        viewportWidth - infoWidth - FLOATING_EDGE_PADDING
      ),
      top: clamp(
        infoTop,
        FLOATING_EDGE_PADDING,
        viewportHeight - SELECTED_INFO_HEIGHT - FLOATING_EDGE_PADDING
      ),
      width: infoWidth,
      ...label
    },
    toolbar: {
      left: clamp(
        rect.left + rect.width / 2 - toolbarWidth / 2,
        minLeft,
        viewportWidth - toolbarWidth - FLOATING_EDGE_PADDING
      ),
      top: clamp(
        toolbarTop,
        FLOATING_EDGE_PADDING,
        viewportHeight - SELECTED_TOOLBAR_HEIGHT - FLOATING_EDGE_PADDING
      ),
      width: toolbarWidth
    }
  };
}

export function computeTaskPlaceholderVisual(
  activeTask: GenerationTaskRow | null,
  elements: Array<Pick<CanvasElementRow, "x" | "y" | "width" | "height" | "z_index">>
): TaskPlaceholderVisual | null {
  if (!activeTask) {
    return null;
  }

  const size = taskPlaceholderSize(activeTask.input_refs);
  const box = taskPlaceholderPlacement(elements, size);

  if (activeTask.status === "pending" || activeTask.status === "running") {
    return {
      kind: "running",
      title: "Generating",
      message: "生成中",
      action: "cancel",
      box
    };
  }

  if (activeTask.status === "failed") {
    return {
      kind: "failed",
      title: "生成失败",
      message: generationErrorText(activeTask.error_code),
      action: "retry",
      box
    };
  }

  return null;
}

export function computeLayerReorderAvailability(
  elements: Array<Pick<CanvasElementRow, "id" | "z_index" | "created_at">>,
  elementId: string
) {
  const ordered = [...elements].sort(
    (a, b) => a.z_index - b.z_index || a.created_at.localeCompare(b.created_at)
  );
  const index = ordered.findIndex((element) => element.id === elementId);

  return {
    canMoveUp: index >= 0 && index < ordered.length - 1,
    canMoveDown: index > 0
  };
}

type TouchGestureState =
  | {
      kind: "pan";
      touchId: number;
      startPoint: Point;
      startView: CanvasView;
    }
  | {
      kind: "pinch";
      touchIds: [number, number];
      startDistance: number;
      startCenter: Point;
      anchorWorldPoint: Point;
      startView: CanvasView;
    }
  | null;

function getTouchPoint(stage: Konva.Stage | null, touch: Touch): Point | null {
  const rect = stage?.container().getBoundingClientRect();

  if (!rect) {
    return null;
  }

  return {
    x: touch.clientX - rect.left,
    y: touch.clientY - rect.top
  };
}

function getTouchById(touches: TouchList, touchId: number) {
  return Array.from(touches).find((touch) => touch.identifier === touchId) ?? null;
}

function worldToScreenRect(
  rect: Pick<CanvasElementRow, "x" | "y" | "width" | "height">,
  view: CanvasView
): ScreenRect {
  return {
    left: Math.round(view.x + rect.x * view.scale),
    top: Math.round(view.y + rect.y * view.scale),
    width: Math.max(1, Math.round(rect.width * view.scale)),
    height: Math.max(1, Math.round(rect.height * view.scale))
  };
}

function computeTaskActionLayout(
  box: WorldRect,
  view: CanvasView,
  stageSize: Size
) {
  const rect = worldToScreenRect(
    { x: box.x, y: box.y, width: box.width, height: box.height },
    view
  );

  return {
    left: clamp(
      rect.left + rect.width / 2,
      FLOATING_EDGE_PADDING + 36,
      stageSize.width - FLOATING_EDGE_PADDING - 36
    ),
    top: clamp(
      rect.top + rect.height - 42,
      FLOATING_EDGE_PADDING,
      stageSize.height - FLOATING_EDGE_PADDING - 32
    )
  };
}

function shortAssetName(name: string | null | undefined) {
  const trimmed = name?.trim() || "生成图片";
  const chars = Array.from(trimmed);

  return chars.length > 12 ? `${chars.slice(0, 12).join("")}...` : trimmed;
}

function taskPlaceholderSize(inputRefs: unknown): Size {
  const ratio = taskAspectRatio(inputRefs);

  if (!ratio) {
    return {
      width: TASK_PLACEHOLDER_DEFAULT_SIZE,
      height: TASK_PLACEHOLDER_DEFAULT_SIZE
    };
  }

  if (ratio >= 1) {
    return {
      width: TASK_PLACEHOLDER_MAX_SIZE,
      height: Math.max(1, Math.round(TASK_PLACEHOLDER_MAX_SIZE / ratio))
    };
  }

  return {
    width: Math.max(1, Math.round(TASK_PLACEHOLDER_MAX_SIZE * ratio)),
    height: TASK_PLACEHOLDER_MAX_SIZE
  };
}

function taskAspectRatio(inputRefs: unknown) {
  const refs = recordValue(inputRefs);
  const modelParams = recordValue(refs?.modelParams);
  const size = stringValue(modelParams?.size);
  const sizeMatch = /^(\d{2,5})\s*x\s*(\d{2,5})$/i.exec(size ?? "");

  if (sizeMatch) {
    const width = Number(sizeMatch[1]);
    const height = Number(sizeMatch[2]);

    if (width > 0 && height > 0) {
      return width / height;
    }
  }

  const aspectRatio = stringValue(modelParams?.aspectRatio);
  const ratioMatch = /^(\d{1,3})\s*:\s*(\d{1,3})$/.exec(aspectRatio ?? "");

  if (ratioMatch) {
    const width = Number(ratioMatch[1]);
    const height = Number(ratioMatch[2]);

    if (width > 0 && height > 0) {
      return width / height;
    }
  }

  return null;
}

function taskPlaceholderPlacement(
  elements: Array<Pick<CanvasElementRow, "x" | "y" | "width" | "height" | "z_index">>,
  size: Size
): WorldRect {
  if (elements.length === 0) {
    return {
      x: -Math.round(size.width / 2),
      y: -Math.round(size.height / 2),
      width: size.width,
      height: size.height
    };
  }

  const ordered = [...elements].sort(
    (a, b) => a.z_index - b.z_index || a.x - b.x || a.y - b.y
  );
  const minTop = Math.min(...ordered.map((element) => element.y));
  const maxRight = Math.max(...ordered.map((element) => element.x + element.width));
  const maxBottom = Math.max(...ordered.map((element) => element.y + element.height));
  const rightX = maxRight + TASK_PLACEHOLDER_GAP;

  if (rightX + size.width <= 2400) {
    return {
      x: Math.round(rightX),
      y: Math.round(minTop),
      width: size.width,
      height: size.height
    };
  }

  return {
    x: 0,
    y: Math.round(maxBottom + TASK_PLACEHOLDER_GAP),
    width: size.width,
    height: size.height
  };
}

function recordValue(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value : null;
}

function clamp(value: number, min: number, max: number) {
  if (max < min) {
    return min;
  }

  return Math.min(max, Math.max(min, value));
}

function isTextEditingTarget(target: HTMLElement | null) {
  if (!target) {
    return false;
  }

  return (
    target.isContentEditable ||
    Boolean(target.closest("[contenteditable='true']")) ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
  );
}

function isInteractiveControlTarget(target: HTMLElement | null) {
  return Boolean(target?.closest("button,a,[role='button']"));
}

export function KonvaCanvasWorkspace({
  assets,
  downloads,
  elements,
  activeTask,
  onChanged,
  onFocusPrompt,
  onReferenceChange,
  onElementRemoved,
  onTaskCancel,
  onTaskRetry,
  onNotice,
  project
}: {
  assets: GeneratedAssetRow[];
  downloads: Record<string, AssetDownloadResponse>;
  elements: CanvasElementRow[];
  activeTask: GenerationTaskRow | null;
  onChanged: () => Promise<void> | void;
  onFocusPrompt: () => void;
  onReferenceChange: (element: CanvasElementRow | null) => void;
  onElementRemoved: (elementId: string) => void;
  onTaskCancel: (taskId: string) => void;
  onTaskRetry: (taskId: string) => void;
  onNotice?: (message: string) => void;
  project: ProjectRow;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const transformerRef = useRef<Konva.Transformer | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const nodeRefs = useRef<Record<string, Konva.Group | null>>({});
  const knownIdsRef = useRef<Set<string> | null>(null);
  const didInitialFitRef = useRef(false);
  const sawEmptyRef = useRef(false);
  const stageSizeRef = useRef({ width: 900, height: 720 });
  const viewRef = useRef<CanvasView>({ x: 0, y: 0, scale: 1 });
  const touchGestureRef = useRef<TouchGestureState>(null);
  const touchDragElementIdRef = useRef<string | null>(null);
  const [stageSize, setStageSize] = useState({ width: 900, height: 720 });
  const [view, setView] = useState<CanvasView>({ x: 0, y: 0, scale: 1 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panel, setPanel] = useState<WorkspacePanel>(null);
  const [showMinimap, setShowMinimap] = useState(false);
  const [previewAssetId, setPreviewAssetId] = useState<string | null>(null);
  const [previewScale, setPreviewScale] = useState(1);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [historyCollapsed, setHistoryCollapsed] = useState(false);
  const [putBackTarget, setPutBackTarget] = useState<GeneratedAssetRow | null>(null);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [middleDrag, setMiddleDrag] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    elementId: string;
  } | null>(null);
  const [backgroundDraft, setBackgroundDraft] = useState(project.canvas_background);
  const [clipboardElement, setClipboardElement] = useState<CanvasElementRow | null>(
    null
  );
  const images = useCanvasImages(downloads);
  const assetById = useMemo(
    () => new Map(assets.map((asset) => [asset.id, asset])),
    [assets]
  );
  const selectedElement =
    elements.find((element) => element.id === selectedId) ?? null;
  const selectedAsset = selectedElement ? assetById.get(selectedElement.asset_id) : null;
  const sortedElements = useMemo(
    () =>
      [...elements].sort(
        (a, b) => a.z_index - b.z_index || a.created_at.localeCompare(b.created_at)
      ),
    [elements]
  );
  const leftOverlayInset = panel === "layers" || panel === "assets" ? 300 : 0;
  const selectedOverlay = selectedElement
    ? computeSelectedOverlayLayout(
        selectedElement,
        selectedAsset,
        view,
        stageSize,
        leftOverlayInset
      )
    : null;
  const taskPlaceholder = useMemo(
    () => computeTaskPlaceholderVisual(activeTask, sortedElements),
    [activeTask, sortedElements]
  );
  const taskActionLayout = taskPlaceholder
    ? computeTaskActionLayout(taskPlaceholder.box, view, stageSize)
    : null;

  useEffect(() => {
    const container = containerRef.current;

    if (!container) {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      setStageSize({
        width: Math.max(320, Math.round(entry.contentRect.width)),
        height: Math.max(320, Math.round(entry.contentRect.height))
      });
    });

    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    stageSizeRef.current = stageSize;
  }, [stageSize]);

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  useEffect(() => {
    const transformer = transformerRef.current;
    const node = selectedId ? nodeRefs.current[selectedId] : null;

    if (!transformer) {
      return;
    }

    transformer.nodes(node ? [node] : []);
    transformer.getLayer()?.batchDraw();
  }, [selectedId, elements]);

  useEffect(() => {
    if (!previewAssetId) {
      return;
    }

    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setPreviewAssetId(null);
      }
    };

    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [previewAssetId]);

  useEffect(() => {
    if (!middleDrag) {
      return;
    }

    const stopMiddleDrag = () => {
      setMiddleDrag(false);
    };

    window.addEventListener("mouseup", stopMiddleDrag, true);
    return () => window.removeEventListener("mouseup", stopMiddleDrag, true);
  }, [middleDrag]);

  function selectElement(element: CanvasElementRow | null) {
    setSelectedId(element?.id ?? null);
    onReferenceChange(element);
  }

  // "定位": select the element AND move the viewport so it is centered.
  function locateElement(element: CanvasElementRow) {
    selectElement(element);
    centerOnElement(element);
  }

  function getElementById(elementId: string) {
    return elements.find((element) => element.id === elementId) ?? null;
  }

  function fitToContent(size = stageSize) {
    setView(
      fitViewToElements(
        elements.map((element) => ({
          x: element.x,
          y: element.y,
          width: element.width,
          height: element.height
        })),
        size,
        72
      )
    );
  }

  function centerOnElement(element: CanvasElementRow, size = stageSize) {
    setView((current) => ({
      scale: current.scale,
      x: Math.round(size.width / 2 - (element.x + element.width / 2) * current.scale),
      y: Math.round(size.height / 2 - (element.y + element.height / 2) * current.scale)
    }));
  }

  // Opening a project fits all content (适应内容) WITHOUT selecting anything.
  // Elements load asynchronously, so we wait for the first non-empty batch and
  // treat it as the initial load; only elements that appear AFTER that (i.e. a
  // freshly generated/put-back image) auto-select and center.
  useEffect(() => {
    const ids = elements.map((element) => element.id);

    if (!didInitialFitRef.current) {
      if (elements.length === 0) {
        // Blank project opened empty: keep the default 100% centered view + empty
        // hint, and remember that the first element to arrive is freshly generated.
        sawEmptyRef.current = true;
        return;
      }

      didInitialFitRef.current = true;
      knownIdsRef.current = new Set(ids);

      if (sawEmptyRef.current) {
        // First image generated in a project we opened empty → select + center it,
        // matching "生成完成后定位到新图并选中".
        const newest = [...elements]
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
          .at(-1);

        if (newest) {
          requestAnimationFrame(() => {
            setSelectedId(newest.id);
            onReferenceChange(newest);
            centerOnElement(newest, stageSizeRef.current);
          });
        }

        return;
      }

      // Opened an existing project with content → fit all, select nothing.
      const size = stageSizeRef.current;
      requestAnimationFrame(() => fitToContent(size));
      return;
    }

    const previous = knownIdsRef.current ?? new Set<string>();
    knownIdsRef.current = new Set(ids);
    const fresh = elements.filter((element) => !previous.has(element.id));

    if (fresh.length === 0) {
      return;
    }

    const newest = [...fresh].sort((a, b) => a.created_at.localeCompare(b.created_at)).at(-1);

    if (newest) {
      setSelectedId(newest.id);
      onReferenceChange(newest);
      centerOnElement(newest, stageSizeRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elements]);

  function handleWheel(event: KonvaEventObject<WheelEvent>) {
    event.evt.preventDefault();

    if (event.evt.ctrlKey || event.evt.metaKey) {
      const pointer = event.target.getStage()?.getPointerPosition();

      if (!pointer) {
        return;
      }

      const factor = event.evt.deltaY > 0 ? 0.88 : 1.12;
      setView((current) => zoomAtPoint(current, pointer, current.scale * factor));
      return;
    }

    setView((current) => ({
      ...current,
      x: Math.round(current.x - event.evt.deltaX),
      y: Math.round(current.y - event.evt.deltaY)
    }));
  }

  function commitView(nextView: CanvasView) {
    viewRef.current = nextView;
    setView(nextView);
  }

  function startPanGesture(stage: Konva.Stage, touch: Touch) {
    const point = getTouchPoint(stage, touch);

    if (!point) {
      return;
    }

    touchGestureRef.current = {
      kind: "pan",
      touchId: touch.identifier,
      startPoint: point,
      startView: viewRef.current
    };
  }

  function startPinchGesture(stage: Konva.Stage, touches: Touch[]) {
    if (touches.length < 2) {
      return;
    }

    const first = getTouchPoint(stage, touches[0]);
    const second = getTouchPoint(stage, touches[1]);

    if (!first || !second) {
      return;
    }

    const startView = viewRef.current;
    const startCenter = {
      x: (first.x + second.x) / 2,
      y: (first.y + second.y) / 2
    };
    const startDistance = Math.max(
      1,
      Math.hypot(second.x - first.x, second.y - first.y)
    );

    touchGestureRef.current = {
      kind: "pinch",
      touchIds: [touches[0].identifier, touches[1].identifier],
      startDistance,
      startCenter,
      anchorWorldPoint: {
        x: (startCenter.x - startView.x) / startView.scale,
        y: (startCenter.y - startView.y) / startView.scale
      },
      startView
    };
  }

  function handleStageTouchStart(event: KonvaEventObject<TouchEvent>) {
    const stage = event.target.getStage();

    if (!stage) {
      return;
    }

    containerRef.current?.focus();

    const touches = Array.from(event.evt.touches);

    if (touches.length >= 2) {
      event.evt.preventDefault();

      if (touchDragElementIdRef.current) {
        nodeRefs.current[touchDragElementIdRef.current]?.stopDrag();
        touchDragElementIdRef.current = null;
      }

      stage.stopDrag();
      touchGestureRef.current = null;
      startPinchGesture(stage, touches);
      return;
    }

    if (touches.length === 1 && event.target === stage) {
      event.evt.preventDefault();
      touchGestureRef.current = null;
      startPanGesture(stage, touches[0]);
    }
  }

  function handleStageTouchMove(event: KonvaEventObject<TouchEvent>) {
    const stage = event.target.getStage();

    if (!stage || !touchGestureRef.current) {
      return;
    }

    const gesture = touchGestureRef.current;

    if (gesture.kind === "pan") {
      const touch = getTouchById(event.evt.touches, gesture.touchId);

      if (!touch) {
        return;
      }

      const point = getTouchPoint(stage, touch);

      if (!point) {
        return;
      }

      event.evt.preventDefault();

      commitView({
        ...gesture.startView,
        x: Math.round(gesture.startView.x + (point.x - gesture.startPoint.x)),
        y: Math.round(gesture.startView.y + (point.y - gesture.startPoint.y))
      });
      return;
    }

    const first = getTouchById(event.evt.touches, gesture.touchIds[0]);
    const second = getTouchById(event.evt.touches, gesture.touchIds[1]);

    if (!first || !second) {
      return;
    }

    const firstPoint = getTouchPoint(stage, first);
    const secondPoint = getTouchPoint(stage, second);

    if (!firstPoint || !secondPoint) {
      return;
    }

    event.evt.preventDefault();

    const currentCenter = {
      x: (firstPoint.x + secondPoint.x) / 2,
      y: (firstPoint.y + secondPoint.y) / 2
    };
    const currentDistance = Math.max(
      1,
      Math.hypot(secondPoint.x - firstPoint.x, secondPoint.y - firstPoint.y)
    );
    const nextScale = clampScale(
      gesture.startView.scale * (currentDistance / gesture.startDistance)
    );

    commitView({
      x: Math.round(currentCenter.x - gesture.anchorWorldPoint.x * nextScale),
      y: Math.round(currentCenter.y - gesture.anchorWorldPoint.y * nextScale),
      scale: Number(nextScale.toFixed(4))
    });
  }

  function handleStageTouchEnd(event: KonvaEventObject<TouchEvent>) {
    const stage = event.target.getStage();

    if (!stage) {
      return;
    }

    const touches = Array.from(event.evt.touches);
    const gesture = touchGestureRef.current;

    if (!gesture) {
      if (touches.length === 0) {
        touchDragElementIdRef.current = null;
      }
      return;
    }

    event.evt.preventDefault();

    if (touches.length === 0) {
      touchGestureRef.current = null;
      touchDragElementIdRef.current = null;
      return;
    }

    if (touches.length === 1) {
      const remainingTouch = touches[0];
      const point = getTouchPoint(stage, remainingTouch);

      if (!point) {
        touchGestureRef.current = null;
        return;
      }

      touchGestureRef.current = {
        kind: "pan",
        touchId: remainingTouch.identifier,
        startPoint: point,
        startView: viewRef.current
      };
    }
  }

  useEffect(() => {
    if (!contextMenu) {
      return;
    }

    const closeContextMenu = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;

      if (target?.closest(".canvas-context-menu")) {
        return;
      }

      setContextMenu(null);
    };

    window.addEventListener("pointerdown", closeContextMenu, true);
    return () => window.removeEventListener("pointerdown", closeContextMenu, true);
  }, [contextMenu]);

  async function handleDragEnd(
    event: KonvaEventObject<DragEvent>,
    element: CanvasElementRow
  ) {
    const node = event.target;

    await patchCanvasElement(element.id, {
      x: Math.round(node.x()),
      y: Math.round(node.y())
    });
    await onChanged();
  }

  async function handleTransformEnd(element: CanvasElementRow) {
    const node = nodeRefs.current[element.id];

    if (!node) {
      return;
    }

    const resized = normalizeUniformResize(
      {
        x: Math.round(node.x()),
        y: Math.round(node.y()),
        width: element.width,
        height: element.height
      },
      node.scaleX(),
      node.scaleY()
    );

    node.scaleX(1);
    node.scaleY(1);
    await patchCanvasElement(element.id, {
      x: resized.x,
      y: resized.y,
      width: resized.width,
      height: resized.height
    });
    await onChanged();
  }

  async function handleDeleteSelected() {
    if (!selectedElement) {
      return;
    }

    const selectedElementId = selectedElement.id;
    await deleteCanvasElement(selectedElement.id);
    selectElement(null);
    onElementRemoved(selectedElementId);
    await onChanged();
  }

  async function handleCopySelected() {
    if (!selectedElement) {
      return;
    }

    await handleCopyElement(selectedElement);
  }

  async function handleCopyElement(element: CanvasElementRow) {
    await createCanvasElement(project.id, {
      assetId: element.asset_id,
      x: element.x + 48,
      y: element.y + 48,
      width: element.width,
      height: element.height,
      zIndex: nextZIndex(elements)
    });
    await onChanged();
  }

  async function handlePasteClipboard() {
    if (!clipboardElement) {
      return;
    }

    await createCanvasElement(project.id, {
      assetId: clipboardElement.asset_id,
      x: clipboardElement.x + 48,
      y: clipboardElement.y + 48,
      width: clipboardElement.width,
      height: clipboardElement.height,
      zIndex: nextZIndex(elements)
    });
    await onChanged();
  }

  function setZoom(scale: number) {
    setView((current) =>
      zoomAtPoint(
        current,
        { x: stageSize.width / 2, y: stageSize.height / 2 },
        scale
      )
    );
    setZoomMenuOpen(false);
  }

  async function handleReorder(element: CanvasElementRow, direction: "up" | "down") {
    const ordered = sortedElements;
    const index = ordered.findIndex((item) => item.id === element.id);
    const swapIndex = direction === "up" ? index + 1 : index - 1;

    if (swapIndex < 0 || swapIndex >= ordered.length) {
      return;
    }

    const neighbor = ordered[swapIndex];

    await patchCanvasElement(element.id, { zIndex: neighbor.z_index });
    await patchCanvasElement(neighbor.id, { zIndex: element.z_index });
    await onChanged();
  }

  async function confirmPutBack(asset: GeneratedAssetRow) {
    await createCanvasElement(project.id, {
      assetId: asset.id,
      x: 80,
      y: 80,
      width: asset.width,
      height: asset.height,
      zIndex: nextZIndex(elements)
    });
    await onChanged();
  }

  async function handleBackgroundApply() {
    await updateProjectBackground(project.id, backgroundDraft);
    await onChanged();
  }

  async function handleDownload(assetId: string) {
    try {
      const download = downloads[assetId] ?? (await getAssetDownload(assetId));
      await downloadFromUrl(download.signedUrl, download.fileName);
    } catch {
      onNotice?.("下载失败，链接可能已过期，请重试");
    }
  }

  function openPreview(assetId: string) {
    setPreviewScale(1);
    setPreviewAssetId(assetId);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement | null;

    if (isTextEditingTarget(target) || isInteractiveControlTarget(target)) {
      return;
    }

    const key = event.key.toLowerCase();

    if (key === "c" && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      onFocusPrompt();
      return;
    }

    if ((event.key === "Delete" || event.key === "Backspace") && selectedElement) {
      event.preventDefault();
      void handleDeleteSelected();
      return;
    }

    if ((event.metaKey || event.ctrlKey) && key === "c" && selectedElement) {
      event.preventDefault();
      setClipboardElement(selectedElement);
      return;
    }

    if ((event.metaKey || event.ctrlKey) && key === "v" && clipboardElement) {
      event.preventDefault();
      void handlePasteClipboard();
      return;
    }

    if ((event.metaKey || event.ctrlKey) && (key === "=" || key === "+")) {
      event.preventDefault();
      setZoom(Math.min(4, Number((view.scale * 1.2).toFixed(4))));
      return;
    }

    if ((event.metaKey || event.ctrlKey) && key === "-") {
      event.preventDefault();
      setZoom(Math.max(0.1, Number((view.scale / 1.2).toFixed(4))));
      return;
    }

    if ((event.metaKey || event.ctrlKey) && key === "0") {
      event.preventDefault();
      setZoom(1);
      return;
    }

    if (event.key === " " && !spaceHeld) {
      event.preventDefault();
      setSpaceHeld(true);
    }
  }

  function handleKeyUp(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === " ") {
      resetPanGesture();
    }
  }

  function resetPanGesture() {
    setSpaceHeld(false);
    setMiddleDrag(false);
  }

  useEffect(() => {
    function handleGlobalKeyUp(event: KeyboardEvent) {
      if (event.key === " ") {
        setSpaceHeld(false);
        setMiddleDrag(false);
      }
    }

    window.addEventListener("keyup", handleGlobalKeyUp);
    return () => window.removeEventListener("keyup", handleGlobalKeyUp);
  }, []);

  return (
    <div
      ref={containerRef}
      aria-label="画布工作区"
      className={`relative h-full w-full overflow-hidden outline-none ${
        spaceHeld ? "cursor-grab" : ""
      }`}
      style={
        {
          "--danger": DANGER_RED,
          "--selection-blue": SELECTION_BLUE
        } as CSSProperties
      }
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onBlur={resetPanGesture}
      onMouseDown={() => containerRef.current?.focus()}
    >
      <Stage
        ref={stageRef}
        width={stageSize.width}
        height={stageSize.height}
        x={view.x}
        y={view.y}
        scaleX={view.scale}
        scaleY={view.scale}
        draggable={spaceHeld || middleDrag}
        style={{ touchAction: "none" }}
        onDragEnd={(event) => {
          if (event.target === event.target.getStage()) {
            setView((current) => ({
              ...current,
              x: Math.round(event.target.x()),
              y: Math.round(event.target.y())
            }));
          }
        }}
        onMouseUp={() => {
          setMiddleDrag(false);
        }}
        onMouseDown={(event) => {
          const stage = event.target.getStage();
          const target = event.target;

          if (event.evt.button === 1) {
            event.evt.preventDefault();
            setMiddleDrag(true);
          }

          if (target === stage) {
            selectElement(null);
          }
        }}
        onTap={(event) => {
          if (event.target === event.target.getStage()) {
            selectElement(null);
          }
        }}
        onTouchStart={handleStageTouchStart}
        onTouchMove={handleStageTouchMove}
        onTouchEnd={handleStageTouchEnd}
        onTouchCancel={handleStageTouchEnd}
        onWheel={handleWheel}
      >
        <Layer>
          <Rect
            x={-10000}
            y={-10000}
            width={20000}
            height={20000}
            fill={project.canvas_background}
            listening={false}
          />
          {sortedElements.map((element) => {
            const image = images[element.asset_id];

            return (
              <Group
                key={element.id}
                ref={(node) => {
                  nodeRefs.current[element.id] = node;
                }}
                x={element.x}
                y={element.y}
                width={element.width}
                height={element.height}
                draggable
                onClick={() => selectElement(element)}
                onTap={() => selectElement(element)}
                onDblClick={() => openPreview(element.asset_id)}
                onDblTap={() => openPreview(element.asset_id)}
                onTouchStart={() => {
                  touchDragElementIdRef.current = element.id;
                  selectElement(element);
                }}
                onTouchEnd={() => {
                  if (touchDragElementIdRef.current === element.id) {
                    touchDragElementIdRef.current = null;
                  }
                }}
                onTouchCancel={() => {
                  if (touchDragElementIdRef.current === element.id) {
                    touchDragElementIdRef.current = null;
                  }
                }}
                onDragEnd={(event) => {
                  if (touchDragElementIdRef.current === element.id) {
                    touchDragElementIdRef.current = null;
                  }

                  void handleDragEnd(event, element);
                }}
                onTransformEnd={() => void handleTransformEnd(element)}
                onContextMenu={(event) => {
                  event.evt.preventDefault();
                  const pointer = event.target.getStage()?.getPointerPosition();

                  if (!pointer) {
                    return;
                  }

                  setContextMenu({ x: pointer.x, y: pointer.y, elementId: element.id });
                  selectElement(element);
                }}
              >
                <Rect
                  width={element.width}
                  height={element.height}
                  fill="white"
                  stroke={selectedId === element.id ? SELECTION_BLUE : "#ded9cf"}
                  strokeWidth={selectedId === element.id ? 2 : 1}
                  shadowColor="rgba(25,24,22,0.18)"
                  shadowBlur={18}
                  shadowOffsetY={8}
                />
                {image ? (
                  <KonvaImage
                    image={image}
                    width={element.width}
                    height={element.height}
                    listening={false}
                  />
                ) : (
                  <Rect
                    x={12}
                    y={12}
                    width={Math.max(1, element.width - 24)}
                    height={Math.max(1, element.height - 24)}
                    fill="#f5f5f5"
                    listening={false}
                  />
                )}
              </Group>
            );
          })}
          {taskPlaceholder ? (
            <Group
              x={taskPlaceholder.box.x}
              y={taskPlaceholder.box.y}
              width={taskPlaceholder.box.width}
              height={taskPlaceholder.box.height}
              listening={false}
            >
              <Rect
                width={taskPlaceholder.box.width}
                height={taskPlaceholder.box.height}
                fill="#f2f1ee"
                stroke="#ded9cf"
                strokeWidth={1}
                dash={taskPlaceholder.kind === "failed" ? [8, 8] : undefined}
                shadowColor="rgba(25,24,22,0.12)"
                shadowBlur={14}
                shadowOffsetY={6}
              />
              <Rect
                x={Math.max(16, taskPlaceholder.box.width / 2 - 34)}
                y={Math.max(16, taskPlaceholder.box.height / 2 - 62)}
                width={68}
                height={50}
                cornerRadius={10}
                fill="#ebe7df"
                stroke="#d4cec3"
              />
              <Rect
                x={Math.max(28, taskPlaceholder.box.width / 2 - 22)}
                y={Math.max(28, taskPlaceholder.box.height / 2 - 50)}
                width={44}
                height={26}
                cornerRadius={5}
                fill="#ded9cf"
              />
              <Rect
                x={taskPlaceholder.box.width / 2 - 58}
                y={taskPlaceholder.box.height / 2 + 4}
                width={116}
                height={30}
                cornerRadius={15}
                fill={taskPlaceholder.kind === "failed" ? "rgba(163, 50, 36, 0.07)" : "#ffffff"}
                stroke={taskPlaceholder.kind === "failed" ? "rgba(163, 50, 36, 0.22)" : "#ded9cf"}
              />
              <Text
                x={taskPlaceholder.box.width / 2 - 58}
                y={taskPlaceholder.box.height / 2 + 4}
                width={116}
                height={30}
                text={taskPlaceholder.title}
                align="center"
                verticalAlign="middle"
                fontSize={13}
                fontStyle="bold"
                fill={taskPlaceholder.kind === "failed" ? "#a33224" : "#77736c"}
              />
              {taskPlaceholder.kind === "failed" ? (
                <Text
                  x={24}
                  y={taskPlaceholder.box.height / 2 + 42}
                  width={Math.max(1, taskPlaceholder.box.width - 48)}
                  height={36}
                  text={taskPlaceholder.message}
                  align="center"
                  verticalAlign="middle"
                  fontSize={12}
                  fill="#77736c"
                  ellipsis
                />
              ) : null}
            </Group>
          ) : null}
          <Transformer
            ref={transformerRef}
            rotateEnabled={false}
            flipEnabled={false}
            keepRatio={true}
            // PRD: four corner control points only (no mid-edge anchors).
            enabledAnchors={["top-left", "top-right", "bottom-left", "bottom-right"]}
            borderStroke={SELECTION_BLUE}
            borderStrokeWidth={2}
            anchorFill="#ffffff"
            anchorStroke={SELECTION_BLUE}
            anchorStrokeWidth={2}
            anchorSize={10}
          />
        </Layer>
      </Stage>

      {elements.length === 0 && !taskPlaceholder ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[var(--muted)]">
          输入你的想法开始创作，或按 C 开始对话
        </div>
      ) : null}

      {taskPlaceholder && taskActionLayout && activeTask ? (
        <button
          type="button"
          onClick={() =>
            taskPlaceholder.kind === "running"
              ? onTaskCancel(activeTask.id)
              : onTaskRetry(activeTask.id)
          }
          className={`absolute z-20 -translate-x-1/2 rounded-full border px-3 py-1.5 text-xs shadow-[0_10px_24px_rgba(25,24,22,0.12)] ${
            taskPlaceholder.kind === "running"
              ? "border-[var(--line)] bg-white/82 text-[var(--muted)] hover:bg-white"
              : "border-[var(--ink)] bg-[var(--ink)] text-white"
          }`}
          style={{
            left: `${taskActionLayout.left}px`,
            top: `${taskActionLayout.top}px`
          }}
        >
          {taskPlaceholder.kind === "running" ? "取消" : "重试"}
        </button>
      ) : null}

      <div
        className={`absolute bottom-5 flex items-center gap-2 rounded-md border border-[var(--line)] bg-white/95 px-2 py-2 shadow-[0_16px_36px_rgba(25,24,22,0.12)] transition-[left] ${
          panel === "layers" || panel === "assets" ? "left-[316px]" : "left-5"
        }`}
      >
        <ToolButton label="画布背景" active={panel === "background"} onClick={() => setPanel(togglePanel(panel, "background"))}>
          <Palette size={17} />
        </ToolButton>
        <ToolButton label="图层" active={panel === "layers"} onClick={() => setPanel(togglePanel(panel, "layers"))}>
          <Layers3 size={17} />
        </ToolButton>
        <ToolButton label="已生成文件列表" active={panel === "assets"} onClick={() => setPanel(togglePanel(panel, "assets"))}>
          <FileImage size={17} />
        </ToolButton>
        <ToolButton label="小地图" active={showMinimap} onClick={() => setShowMinimap((value) => !value)}>
          <Maximize size={17} />
        </ToolButton>
        <span className="mx-1 h-6 w-px bg-[var(--line)]" />
        <ToolButton label="缩小" onClick={() => setView((current) => ({ ...current, scale: Math.max(0.1, Number((current.scale / 1.2).toFixed(4))) }))}>
          <Minus size={17} />
        </ToolButton>
        <div className="relative">
          <button
            type="button"
            onClick={() => setZoomMenuOpen((value) => !value)}
            className="h-9 rounded-md border border-[var(--line)] px-3 text-xs font-medium"
          >
            {Math.round(view.scale * 100)}%
          </button>
          {zoomMenuOpen ? (
            <div className="absolute bottom-[calc(100%+8px)] left-1/2 z-30 w-32 -translate-x-1/2 border border-[var(--line)] bg-white p-1 shadow-[0_18px_48px_rgba(25,24,22,0.16)]">
              {[0.5, 1, 2].map((scale) => (
                <button
                  key={scale}
                  type="button"
                  onClick={() => setZoom(scale)}
                  className="block w-full rounded-md px-3 py-1.5 text-left text-xs hover:bg-[var(--background)]"
                >
                  {scale * 100}%
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  fitToContent();
                  setZoomMenuOpen(false);
                }}
                className="block w-full rounded-md px-3 py-1.5 text-left text-xs hover:bg-[var(--background)]"
              >
                适应内容
              </button>
            </div>
          ) : null}
        </div>
        <ToolButton label="放大" onClick={() => setView((current) => ({ ...current, scale: Math.min(4, Number((current.scale * 1.2).toFixed(4))) }))}>
          <Plus size={17} />
        </ToolButton>
      </div>

      {selectedOverlay ? (
        <div
          className="pointer-events-none absolute z-20 flex h-[30px] items-center gap-2 rounded-full border border-[rgba(63,124,255,0.34)] bg-white/94 px-3 text-xs shadow-[0_10px_28px_rgba(25,24,22,0.12)]"
          style={{
            left: `${selectedOverlay.info.left}px`,
            top: `${selectedOverlay.info.top}px`,
            width: `${selectedOverlay.info.width}px`
          }}
        >
          <FileImage size={14} className="shrink-0 text-[var(--muted)]" />
          <span className="min-w-0 truncate font-medium text-[var(--ink)]">
            {selectedOverlay.info.name}
          </span>
          <span className="shrink-0 text-[var(--muted)]">
            {selectedOverlay.info.dimensions}
          </span>
        </div>
      ) : null}

      {selectedOverlay && selectedElement ? (
        <div
          role="toolbar"
          aria-label="已选图片操作"
          className="absolute z-20 flex h-[42px] items-center justify-center gap-1 rounded-2xl border border-[var(--line)] bg-white/96 px-2 shadow-[0_18px_48px_rgba(25,24,22,0.16)]"
          style={{
            left: `${selectedOverlay.toolbar.left}px`,
            top: `${selectedOverlay.toolbar.top}px`,
            width: `${selectedOverlay.toolbar.width}px`
          }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            aria-label="复制"
            title="复制"
            onClick={() => void handleCopySelected()}
            className="selected-toolbar-button"
          >
            <Copy size={15} />
            复制
          </button>
          <button
            type="button"
            aria-label="下载"
            title="下载"
            onClick={() => void handleDownload(selectedElement.asset_id)}
            className="selected-toolbar-button"
          >
            <Download size={15} />
            下载
          </button>
          <button
            type="button"
            aria-label="预览"
            title="预览"
            onClick={() => openPreview(selectedElement.asset_id)}
            className="selected-toolbar-button"
          >
            <Maximize size={15} />
            预览
          </button>
          <button
            type="button"
            aria-label="删除"
            title="删除"
            onClick={() => void handleDeleteSelected()}
            className="selected-toolbar-button danger"
          >
            <Trash2 size={15} />
            删除
          </button>
        </div>
      ) : null}

      {contextMenu ? (
        <div
          className="canvas-context-menu absolute z-30 rounded-md border border-[var(--line)] bg-white p-1 shadow-[0_18px_48px_rgba(25,24,22,0.16)]"
          style={{
            left: `${Math.max(0, Math.min(contextMenu.x - 24, stageSize.width - 120))}px`,
            top: `${Math.max(0, Math.min(contextMenu.y + 6, stageSize.height - 76))}px`
          }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              const target = getElementById(contextMenu.elementId);
              setContextMenu(null);
              if (target) {
                void handleCopyElement(target);
              }
            }}
            className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs hover:bg-[var(--background)]"
          >
            <Copy size={14} />
            复制
          </button>
        </div>
      ) : null}

      {panel === "background" ? (
        <div className="absolute bottom-20 left-5 w-80 rounded-md border border-[var(--line)] bg-white p-4 shadow-[0_18px_48px_rgba(25,24,22,0.14)]">
          <h3 className="mb-3 text-sm font-semibold">画布背景色</h3>
          <div className="mb-3 flex flex-wrap gap-2">
            {BACKGROUND_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                title={preset}
                onClick={() => setBackgroundDraft(preset)}
                className={`h-7 w-7 rounded-full border ${
                  backgroundDraft.toLowerCase() === preset.toLowerCase()
                    ? "border-[var(--selection-blue)] ring-2 ring-[rgba(63,124,255,0.3)]"
                    : "border-[var(--line)]"
                }`}
                style={{ background: preset }}
              />
            ))}
          </div>
          <BackgroundColorPicker
            value={isValidHex(backgroundDraft) ? backgroundDraft : "#F5F5F5"}
            onChange={setBackgroundDraft}
          />
          <div className="mt-3 flex items-center gap-2">
            <input
              aria-label="背景色十六进制"
              value={backgroundDraft}
              onChange={(event) => setBackgroundDraft(event.target.value)}
              className={`h-10 flex-1 border px-3 text-sm outline-none ${
                isValidHex(backgroundDraft) ? "border-[var(--line)]" : "border-[var(--danger)]"
              }`}
            />
            <button
              type="button"
              disabled={!isValidHex(backgroundDraft)}
              onClick={handleBackgroundApply}
              className="rounded-md bg-[var(--ink)] px-3 py-2 text-sm text-white disabled:bg-[var(--line)]"
            >
              应用
            </button>
          </div>
          {!isValidHex(backgroundDraft) ? (
            <p className="mt-2 text-xs text-[var(--danger)]">请输入有效的十六进制颜色（如 #F5F5F5）</p>
          ) : null}
        </div>
      ) : null}

      {panel === "layers" || panel === "assets" ? (
        <aside className="absolute inset-y-0 left-0 z-20 flex w-[300px] flex-col border-r border-[var(--line)] bg-white shadow-[0_18px_48px_rgba(25,24,22,0.12)]">
          <header className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3.5">
            <h3 className="text-sm font-semibold">
              {panel === "layers" ? "图层" : "已生成文件列表"}
            </h3>
            <button
              type="button"
              title="关闭"
              onClick={() => setPanel(null)}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--background)]"
            >
              <X size={16} />
            </button>
          </header>

          <div className="flex-1 overflow-y-auto px-4 py-4">
            {panel === "layers" ? (
              <div className="space-y-5">
                <div>
                  <h4 className="mb-2 text-xs font-semibold text-[var(--muted)]">图层</h4>
                  <div className="space-y-1.5">
                    {sortedElements.length === 0 ? (
                      <p className="text-sm text-[var(--muted)]">暂无图层</p>
                    ) : (
                      [...sortedElements].reverse().map((element) => {
                        const reorder = computeLayerReorderAvailability(
                          sortedElements,
                          element.id
                        );

                        return (
                          <div
                            key={element.id}
                            className={`group flex items-center gap-2 rounded-md px-2 py-1.5 ${
                              selectedId === element.id
                                ? "bg-[rgba(63,124,255,0.08)]"
                                : "hover:bg-[var(--background)]"
                            }`}
                          >
                            <CanvasThumb url={downloads[element.asset_id]?.signedUrl} />
                            <button
                              type="button"
                              onClick={() => locateElement(element)}
                              className="min-w-0 flex-1 truncate text-left text-sm"
                            >
                              {assetById.get(element.asset_id)?.name ?? "生成图片"}
                            </button>
                            <button
                              type="button"
                              title="上移一层"
                              disabled={!reorder.canMoveUp}
                              onClick={() => void handleReorder(element, "up")}
                              className="text-[var(--muted)] opacity-0 transition hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-20 group-hover:opacity-100"
                            >
                              <ChevronUp size={15} />
                            </button>
                            <button
                              type="button"
                              title="下移一层"
                              disabled={!reorder.canMoveDown}
                              onClick={() => void handleReorder(element, "down")}
                              className="text-[var(--muted)] opacity-0 transition hover:text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-20 group-hover:opacity-100"
                            >
                              <ChevronDown size={15} />
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setHistoryCollapsed((value) => !value)}
                    className="mb-2 flex w-full items-center gap-1.5 text-xs font-semibold text-[var(--muted)]"
                  >
                    <History size={13} /> 历史记录
                    <ChevronUp
                      size={14}
                      className={`ml-auto transition ${historyCollapsed ? "rotate-180" : ""}`}
                    />
                  </button>
                  {historyCollapsed ? null : assets.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 py-6 text-[var(--muted)]">
                      <FileImage size={28} className="opacity-40" />
                      <p className="text-sm">暂无历史记录</p>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {assets.map((asset) => {
                        const onCanvasElement = elements.find(
                          (element) => element.asset_id === asset.id
                        );
                        return (
                          <div
                            key={asset.id}
                            className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-[var(--background)]"
                          >
                            <CanvasThumb url={downloads[asset.id]?.signedUrl} />
                            <span className="min-w-0 flex-1 truncate text-sm">{asset.name}</span>
                            {onCanvasElement ? (
                              <button
                                type="button"
                                onClick={() => locateElement(onCanvasElement)}
                                className="shrink-0 text-xs text-[var(--accent)]"
                              >
                                定位
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPutBackTarget(asset)}
                                className="shrink-0 text-xs text-[var(--accent)]"
                              >
                                放回画布
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                {assets.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-10 text-[var(--muted)]">
                    <FileImage size={28} className="opacity-40" />
                    <p className="text-sm">暂无生成文件</p>
                  </div>
                ) : (
                  <>
                    {assets.map((asset) => {
                      const onCanvasElement = elements.find(
                        (element) => element.asset_id === asset.id
                      );
                      return (
                        <div
                          key={asset.id}
                          className="group flex items-center gap-2.5 rounded-md px-2 py-2 hover:bg-[var(--background)]"
                        >
                          <button
                            type="button"
                            onClick={() => openPreview(asset.id)}
                            className="shrink-0"
                            title="预览"
                          >
                            <CanvasThumb url={downloads[asset.id]?.signedUrl} size={40} />
                          </button>
                          <button
                            type="button"
                            // On-canvas asset → locate + select; deleted asset → preview.
                            onClick={() =>
                              onCanvasElement
                                ? locateElement(onCanvasElement)
                                : openPreview(asset.id)
                            }
                            className="min-w-0 flex-1 text-left"
                            title={onCanvasElement ? "定位并选中" : "预览"}
                          >
                            <p className="truncate text-sm font-medium">{asset.name}</p>
                          </button>
                          {!onCanvasElement ? (
                            <button
                              type="button"
                              title="放回画布"
                              onClick={() => setPutBackTarget(asset)}
                              className="shrink-0 text-xs text-[var(--accent)]"
                            >
                              放回画布
                            </button>
                          ) : null}
                          <button
                            type="button"
                            title="下载"
                            onClick={() => void handleDownload(asset.id)}
                            className="shrink-0 text-[var(--muted)] hover:text-[var(--ink)]"
                          >
                            <Download size={16} />
                          </button>
                        </div>
                      );
                    })}
                    <p className="py-2 text-center text-xs text-[var(--muted)]">到底了</p>
                  </>
                )}
              </div>
            )}
          </div>
        </aside>
      ) : null}

      {showMinimap ? (
        <div className="absolute bottom-5 right-5 h-36 w-48 border border-[var(--line)] bg-white p-2 shadow-[0_16px_36px_rgba(25,24,22,0.12)]">
          <p className="mb-2 text-xs font-medium">小地图</p>
          <div className="relative h-24 overflow-hidden bg-[var(--canvas)]">
            {elements.map((element) => (
              <span
                key={element.id}
                className="absolute bg-[var(--accent)]/60"
                style={{
                  left: `${Math.max(0, element.x / 20)}px`,
                  top: `${Math.max(0, element.y / 20)}px`,
                  width: `${Math.max(4, element.width / 20)}px`,
                  height: `${Math.max(4, element.height / 20)}px`
                }}
              />
            ))}
            <span
              className="absolute border border-[var(--selection-blue)] bg-[rgba(63,124,255,0.12)]"
              style={{
                left: `${Math.max(0, -view.x / view.scale / 20)}px`,
                top: `${Math.max(0, -view.y / view.scale / 20)}px`,
                width: `${stageSize.width / view.scale / 20}px`,
                height: `${stageSize.height / view.scale / 20}px`
              }}
            />
          </div>
        </div>
      ) : null}

      {putBackTarget ? (
        <ConfirmDialog
          title={`放回画布「${putBackTarget.name}」？`}
          message="将从历史记录创建一个新的画布元素，原生成文件会继续保留。"
          confirmLabel="放回画布"
          onConfirm={() => {
            const target = putBackTarget;
            setPutBackTarget(null);
            void confirmPutBack(target);
          }}
          onCancel={() => setPutBackTarget(null)}
        />
      ) : null}

      {previewAssetId ? (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/70" onClick={() => setPreviewAssetId(null)}>
          <div className="flex max-h-[calc(100vh-180px)] max-w-[calc(100vw-160px)] items-center justify-center overflow-hidden" onClick={(event) => event.stopPropagation()}>
              {downloads[previewAssetId]?.signedUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={downloads[previewAssetId].signedUrl}
                  alt={assetById.get(previewAssetId)?.name ?? "生成图片"}
                  className="max-h-[calc(100vh-180px)] max-w-[calc(100vw-160px)] object-contain"
                  style={{ transform: `scale(${previewScale})`, transformOrigin: "center" }}
                />
              ) : (
                <div className="flex h-80 w-96 items-center justify-center bg-[var(--canvas)] text-sm text-[var(--muted)]">
                  预览加载中
                </div>
              )}
            </div>
            <div className="mt-4 flex items-center gap-2 rounded-md bg-white px-3 py-2 shadow-[0_18px_48px_rgba(25,24,22,0.2)]" onClick={(event) => event.stopPropagation()}>
                <button
                  type="button"
                  title="缩小"
                  onClick={() => setPreviewScale((value) => Math.max(0.2, Number((value / 1.2).toFixed(2))))}
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--line)]"
                >
                  <ZoomOut size={15} />
                </button>
                <span className="w-12 text-center text-xs">{Math.round(previewScale * 100)}%</span>
                <button
                  type="button"
                  title="放大"
                  onClick={() => setPreviewScale((value) => Math.min(5, Number((value * 1.2).toFixed(2))))}
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--line)]"
                >
                  <ZoomIn size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownload(previewAssetId)}
                  className="flex items-center gap-1.5 rounded-md border border-[var(--line)] px-3 py-1.5 text-xs"
                >
                  <Download size={14} /> 下载
                </button>
              <button type="button" title="关闭" onClick={() => setPreviewAssetId(null)} className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--line)]">
                <X size={15} />
              </button>
            </div>
        </div>
      ) : null}

      <style jsx>{`
        .selected-toolbar-button {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 0.35rem;
          height: 2rem;
          border-radius: 0.625rem;
          padding: 0 0.55rem;
          font-size: 0.75rem;
          font-weight: 500;
          color: var(--ink);
          flex-shrink: 0;
          white-space: nowrap;
          transition:
            background 120ms ease,
            color 120ms ease;
        }

        .selected-toolbar-button:hover {
          background: #f2f1ee;
        }

        .selected-toolbar-button.danger {
          color: var(--danger);
        }

        .selected-toolbar-button.danger:hover {
          background: #fff4ef;
        }
      `}</style>
    </div>
  );
}

export type CanvasImageLoadRequest = {
  assetId: string;
  signedUrl: string;
};

export type CanvasImageLoadState<TImage> = {
  cache: Map<string, TImage>;
  loading: Map<string, string>;
  currentIds: Set<string>;
};

export function createCanvasImageLoadState<TImage>(): CanvasImageLoadState<TImage> {
  return {
    cache: new Map(),
    loading: new Map(),
    currentIds: new Set()
  };
}

export function reconcileCanvasImageLoads<TImage>(
  state: CanvasImageLoadState<TImage>,
  downloads: Record<string, Pick<AssetDownloadResponse, "signedUrl">>
): CanvasImageLoadRequest[] {
  const currentIds = new Set(Object.keys(downloads));
  const requests: CanvasImageLoadRequest[] = [];

  state.currentIds = currentIds;

  for (const assetId of [...state.cache.keys()]) {
    if (!currentIds.has(assetId)) {
      state.cache.delete(assetId);
    }
  }

  for (const assetId of [...state.loading.keys()]) {
    if (!currentIds.has(assetId)) {
      state.loading.delete(assetId);
    }
  }

  for (const [assetId, download] of Object.entries(downloads)) {
    if (state.cache.has(assetId)) {
      continue;
    }

    const loadingUrl = state.loading.get(assetId);

    if (loadingUrl === download.signedUrl) {
      continue;
    }

    state.loading.set(assetId, download.signedUrl);
    requests.push({ assetId, signedUrl: download.signedUrl });
  }

  return requests;
}

export function completeCanvasImageLoad<TImage>(
  state: CanvasImageLoadState<TImage>,
  request: CanvasImageLoadRequest,
  image: TImage
) {
  if (
    !state.currentIds.has(request.assetId) ||
    state.loading.get(request.assetId) !== request.signedUrl
  ) {
    return false;
  }

  state.loading.delete(request.assetId);
  state.cache.set(request.assetId, image);
  return true;
}

export function failCanvasImageLoad<TImage>(
  state: CanvasImageLoadState<TImage>,
  request: CanvasImageLoadRequest
) {
  if (state.loading.get(request.assetId) !== request.signedUrl) {
    return false;
  }

  state.loading.delete(request.assetId);
  return true;
}

export function canvasImageSnapshot<TImage>(
  state: CanvasImageLoadState<TImage>
): Record<string, TImage> {
  const next: Record<string, TImage> = {};

  for (const assetId of state.currentIds) {
    const image = state.cache.get(assetId);

    if (image) {
      next[assetId] = image;
    }
  }

  return next;
}

function useCanvasImages(downloads: Record<string, AssetDownloadResponse>) {
  const [images, setImages] = useState<Record<string, HTMLImageElement>>({});
  // Generated assets are immutable, so a loaded bitmap stays valid even when the
  // signed URL is re-signed. In-flight loads are keyed by URL so a refreshed URL
  // can supersede a stale request without leaving the canvas permanently blank.
  const loadStateRef = useRef<CanvasImageLoadState<HTMLImageElement> | null>(null);
  const mountedRef = useRef(false);

  if (loadStateRef.current == null) {
    loadStateRef.current = createCanvasImageLoadState();
  }

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const loadState = loadStateRef.current;

    if (!loadState) {
      return;
    }

    const commit = () => {
      if (!mountedRef.current) {
        return;
      }

      setImages((prev) => {
        const next = canvasImageSnapshot(loadState);
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(next);

        if (prevKeys.length === nextKeys.length) {
          let same = true;

          for (const key of nextKeys) {
            if (prev[key] !== next[key]) {
              same = false;
              break;
            }
          }

          if (same) {
            return prev;
          }
        }

        return next;
      });
    };

    const requests = reconcileCanvasImageLoads(loadState, downloads);

    for (const request of requests) {
      const image = new window.Image();
      image.onload = () => {
        if (completeCanvasImageLoad(loadState, request, image)) {
          commit();
        }
      };
      image.onerror = () => {
        if (failCanvasImageLoad(loadState, request)) {
          commit();
        }
      };
      image.src = request.signedUrl;
    }

    // Reflect prunes and any already-cached assets immediately; this is a no-op
    // (returns the previous state) when nothing changed.
    commit();
  }, [downloads]);

  return images;
}

function ToolButton({
  active,
  children,
  label,
  onClick
}: {
  active?: boolean;
  children: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      onClick={onClick}
      className={`flex h-9 w-9 items-center justify-center rounded-md border ${
        active
          ? "border-[var(--selection-blue)] bg-[rgba(63,124,255,0.08)] text-[var(--selection-blue)]"
          : "border-[var(--line)] bg-white"
      }`}
    >
      {children}
    </button>
  );
}

function CanvasThumb({ url, size = 36 }: { url?: string; size?: number }) {
  return (
    <span
      className="block shrink-0 overflow-hidden rounded-md border border-[var(--line)] bg-[var(--canvas)]"
      style={{ width: size, height: size }}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : null}
    </span>
  );
}

// Inline color picker: a saturation/value gradient field + a hue strip, matching
// the PRD's "渐变取色 + 色相条". Emits hex on every interaction.
function BackgroundColorPicker({
  value,
  onChange
}: {
  value: string;
  onChange: (hex: string) => void;
}) {
  const hsv = hexToHsv(value) ?? { h: 0, s: 0, v: 0.96 };
  const areaRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  function applyFromPoint(clientX: number, clientY: number) {
    const rect = areaRef.current?.getBoundingClientRect();

    if (!rect) {
      return;
    }

    const s = clamp01((clientX - rect.left) / rect.width);
    const v = clamp01(1 - (clientY - rect.top) / rect.height);
    onChange(hsvToHex(hsv.h, s, v));
  }

  return (
    <div>
      <div
        ref={areaRef}
        className="relative h-32 w-full cursor-crosshair rounded-md border border-[var(--line)]"
        style={{
          background: `linear-gradient(to top, #000, rgba(0,0,0,0)), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))`
        }}
        onPointerDown={(event) => {
          draggingRef.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          applyFromPoint(event.clientX, event.clientY);
        }}
        onPointerMove={(event) => {
          if (draggingRef.current) {
            applyFromPoint(event.clientX, event.clientY);
          }
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
      >
        <span
          className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.35)]"
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }}
        />
      </div>
      <input
        type="range"
        aria-label="色相"
        min={0}
        max={360}
        value={Math.round(hsv.h)}
        onChange={(event) => onChange(hsvToHex(Number(event.target.value), hsv.s, hsv.v))}
        className="mt-3 h-3 w-full cursor-pointer appearance-none rounded-full"
        style={{
          background:
            "linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)"
        }}
      />
    </div>
  );
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

function hexToHsv(hex: string): { h: number; s: number; v: number } | null {
  const match = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(hex.trim());

  if (!match) {
    return null;
  }

  let raw = match[1];

  if (raw.length === 3) {
    raw = raw
      .split("")
      .map((char) => char + char)
      .join("");
  }

  const r = parseInt(raw.slice(0, 2), 16) / 255;
  const g = parseInt(raw.slice(2, 4), 16) / 255;
  const b = parseInt(raw.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;

  let h = 0;

  if (delta !== 0) {
    if (max === r) {
      h = ((g - b) / delta) % 6;
    } else if (max === g) {
      h = (b - r) / delta + 2;
    } else {
      h = (r - g) / delta + 4;
    }

    h *= 60;

    if (h < 0) {
      h += 360;
    }
  }

  return { h, s: max === 0 ? 0 : delta / max, v: max };
}

function hsvToHex(h: number, s: number, v: number) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;

  if (h < 60) {
    [r, g, b] = [c, x, 0];
  } else if (h < 120) {
    [r, g, b] = [x, c, 0];
  } else if (h < 180) {
    [r, g, b] = [0, c, x];
  } else if (h < 240) {
    [r, g, b] = [0, x, c];
  } else if (h < 300) {
    [r, g, b] = [x, 0, c];
  } else {
    [r, g, b] = [c, 0, x];
  }

  const toHex = (channel: number) =>
    Math.round((channel + m) * 255)
      .toString(16)
      .padStart(2, "0");

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function togglePanel(current: WorkspacePanel, target: Exclude<WorkspacePanel, null>) {
  return current === target ? null : target;
}

function nextZIndex(elements: CanvasElementRow[]) {
  return elements.reduce((max, element) => Math.max(max, element.z_index), -1) + 1;
}

const BACKGROUND_PRESETS = [
  "#F5F5F5",
  "#FFFFFF",
  "#1A1A1A",
  "#0F172A",
  "#FDE68A",
  "#BFDBFE",
  "#FBCFE8",
  "#BBF7D0"
];

function isValidHex(value: string) {
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value.trim());
}
