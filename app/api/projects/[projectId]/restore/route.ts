import { withApiRoute } from "@/lib/api/route-context";
import { handleRestoreProject } from "@/lib/api/route-handlers";

type ProjectRouteContext = {
  params: Promise<{ projectId: string }>;
};

export async function POST(_request: Request, { params }: ProjectRouteContext) {
  const { projectId } = await params;

  return withApiRoute((context) => handleRestoreProject(context, projectId));
}
