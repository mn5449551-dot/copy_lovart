import { withApiRoute } from "@/lib/api/route-context";
import { handleListRecentProjects } from "@/lib/api/route-handlers";

export async function GET() {
  return withApiRoute((context) => handleListRecentProjects(context));
}
