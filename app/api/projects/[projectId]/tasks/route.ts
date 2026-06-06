import { withApiRoute } from "@/lib/api/route-context";
import { handleGetProjectActiveTask } from "@/lib/api/route-handlers";

type ProjectRouteContext = {
  params: Promise<{ projectId: string }>;
};

export async function GET(_request: Request, { params }: ProjectRouteContext) {
  const { projectId } = await params;

  return withApiRoute((context) => handleGetProjectActiveTask(context, projectId));
}

