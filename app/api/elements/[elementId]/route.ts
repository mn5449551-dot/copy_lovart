import { withApiRoute } from "@/lib/api/route-context";
import {
  handleDeleteCanvasElement,
  handlePatchCanvasElement
} from "@/lib/api/route-handlers";

type ElementRouteContext = {
  params: Promise<{ elementId: string }>;
};

export async function PATCH(request: Request, { params }: ElementRouteContext) {
  const { elementId } = await params;

  return withApiRoute((context) => handlePatchCanvasElement(context, elementId, request));
}

export async function DELETE(_request: Request, { params }: ElementRouteContext) {
  const { elementId } = await params;

  return withApiRoute((context) => handleDeleteCanvasElement(context, elementId));
}
