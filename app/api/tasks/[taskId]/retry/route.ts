import { withApiRoute } from "@/lib/api/route-context";
import { handleRetryGenerationTask } from "@/lib/api/route-handlers";

// Background generation runs via after(); keep the function alive for slow image
// requests (tech-design: maxDuration ≳ 180s).
export const maxDuration = 300;

type TaskRouteContext = {
  params: Promise<{ taskId: string }>;
};

export async function POST(_request: Request, { params }: TaskRouteContext) {
  const { taskId } = await params;

  return withApiRoute((context) => handleRetryGenerationTask(context, taskId));
}
