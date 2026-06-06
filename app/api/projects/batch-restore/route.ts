import { withApiRoute } from "@/lib/api/route-context";
import { handleBatchRestoreProjects } from "@/lib/api/route-handlers";

export async function POST(request: Request) {
  return withApiRoute((context) => handleBatchRestoreProjects(context, request));
}
