export type CanvasView = {
  x: number;
  y: number;
  scale: number;
};

export type CanvasBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ViewportSize = {
  width: number;
  height: number;
};

export type Point = {
  x: number;
  y: number;
};

export const MIN_CANVAS_SCALE = 0.1;
export const MAX_CANVAS_SCALE = 4;

export function clampScale(value: number) {
  return Math.min(MAX_CANVAS_SCALE, Math.max(MIN_CANVAS_SCALE, value));
}

export function fitViewToElements(
  elements: CanvasBox[],
  viewport: ViewportSize,
  padding = 80
): CanvasView {
  if (elements.length === 0) {
    return { x: viewport.width / 2, y: viewport.height / 2, scale: 1 };
  }

  const bounds = getBounds(elements);
  const availableWidth = Math.max(1, viewport.width - padding * 2);
  const availableHeight = Math.max(1, viewport.height - padding * 2);
  const scale = clampScale(
    Math.min(availableWidth / bounds.width, availableHeight / bounds.height)
  );
  const contentCenterX = bounds.x + bounds.width / 2;
  const contentCenterY = bounds.y + bounds.height / 2;

  return {
    x: Math.round(viewport.width / 2 - contentCenterX * scale),
    y: Math.round(viewport.height / 2 - contentCenterY * scale),
    scale: Number(scale.toFixed(4))
  };
}

export function zoomAtPoint(view: CanvasView, pointer: Point, nextScale: number): CanvasView {
  const scale = clampScale(nextScale);
  const worldX = (pointer.x - view.x) / view.scale;
  const worldY = (pointer.y - view.y) / view.scale;

  return {
    x: Math.round(pointer.x - worldX * scale),
    y: Math.round(pointer.y - worldY * scale),
    scale: Number(scale.toFixed(4))
  };
}

export function normalizeResize(box: CanvasBox, minSize = 24): CanvasBox {
  const normalized = {
    x: box.width < 0 ? box.x + box.width : box.x,
    y: box.height < 0 ? box.y + box.height : box.y,
    width: Math.abs(box.width),
    height: Math.abs(box.height)
  };

  return {
    x: normalized.x,
    y: normalized.y,
    width: Math.max(minSize, normalized.width),
    height: Math.max(minSize, normalized.height)
  };
}

export function normalizeUniformResize(
  box: CanvasBox,
  scaleX: number,
  scaleY: number,
  minSize = 24
): CanvasBox {
  const scale = Math.max(Math.abs(scaleX), Math.abs(scaleY));

  return normalizeResize(
    {
      x: box.x,
      y: box.y,
      width: box.width * scale,
      height: box.height * scale
    },
    minSize
  );
}

function getBounds(elements: CanvasBox[]): CanvasBox {
  const minX = Math.min(...elements.map((element) => element.x));
  const minY = Math.min(...elements.map((element) => element.y));
  const maxX = Math.max(...elements.map((element) => element.x + element.width));
  const maxY = Math.max(...elements.map((element) => element.y + element.height));

  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY
  };
}
