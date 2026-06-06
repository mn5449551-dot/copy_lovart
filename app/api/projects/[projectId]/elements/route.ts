import { withApiRoute } from "@/lib/api/route-context";
import { handleCreateCanvasElement } from "@/lib/api/route-handlers";

type ProjectRouteContext = {
  params: Promise<{ projectId: string }>;
};

export async function POST(request: Request, { params }: ProjectRouteContext) {
  const { projectId } = await params;

  return withApiRoute((context) => handleCreateCanvasElement(context, projectId, request));
}
