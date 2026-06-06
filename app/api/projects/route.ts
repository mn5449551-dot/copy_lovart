import { withApiRoute } from "@/lib/api/route-context";
import {
  handleCreateBlankProject,
  handleListProjects
} from "@/lib/api/route-handlers";

export async function GET(request: Request) {
  return withApiRoute((context) => handleListProjects(context, request));
}

export async function POST() {
  return withApiRoute((context) => handleCreateBlankProject(context));
}
