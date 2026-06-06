import { withApiRoute } from "@/lib/api/route-context";
import { handleWatchGenerationTask } from "@/lib/api/route-handlers";

// Generation can run for several minutes; keep the SSE watcher alive while the
// background task moves from pending/running to a terminal state.
export const maxDuration = 300;

type TaskEventsRouteContext = {
  params: Promise<{ taskId: string }>;
};

export async function GET(request: Request, { params }: TaskEventsRouteContext) {
  const { taskId } = await params;

  return withApiRoute((context) =>
    handleWatchGenerationTask(context, taskId, request)
  );
}
