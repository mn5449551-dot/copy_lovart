import { withApiRoute } from "@/lib/api/route-context";
import { handleCancelGenerationTask } from "@/lib/api/route-handlers";

type TaskRouteContext = {
  params: Promise<{ taskId: string }>;
};

export async function POST(_request: Request, { params }: TaskRouteContext) {
  const { taskId } = await params;

  return withApiRoute((context) => handleCancelGenerationTask(context, taskId));
}
