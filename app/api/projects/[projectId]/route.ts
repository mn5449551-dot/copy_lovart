import { withApiRoute } from "@/lib/api/route-context";
import {
  handleDeleteProject,
  handleGetProject,
  handlePatchProject
} from "@/lib/api/route-handlers";

type ProjectRouteContext = {
  params: Promise<{ projectId: string }>;
};

export async function GET(_request: Request, { params }: ProjectRouteContext) {
  const { projectId } = await params;

  return withApiRoute((context) => handleGetProject(context, projectId));
}

export async function PATCH(request: Request, { params }: ProjectRouteContext) {
  const { projectId } = await params;

  return withApiRoute((context) => handlePatchProject(context, projectId, request));
}

export async function DELETE(_request: Request, { params }: ProjectRouteContext) {
  const { projectId } = await params;

  return withApiRoute((context) => handleDeleteProject(context, projectId));
}
