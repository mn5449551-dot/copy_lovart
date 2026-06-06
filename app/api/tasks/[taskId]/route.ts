import { withApiRoute } from "@/lib/api/route-context";
import { handleGetGenerationTask } from "@/lib/api/route-handlers";

type TaskRouteContext = {
  params: Promise<{ taskId: string }>;
};

export async function GET(_request: Request, { params }: TaskRouteContext) {
  const { taskId } = await params;

  return withApiRoute((context) => handleGetGenerationTask(context, taskId));
}
