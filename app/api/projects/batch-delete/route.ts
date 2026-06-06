import { withApiRoute } from "@/lib/api/route-context";
import { handleBatchDeleteProjects } from "@/lib/api/route-handlers";

export async function POST(request: Request) {
  return withApiRoute((context) => handleBatchDeleteProjects(context, request));
}
