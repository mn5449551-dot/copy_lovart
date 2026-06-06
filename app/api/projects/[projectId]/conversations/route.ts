import { withApiRoute } from "@/lib/api/route-context";
import {
  handleCreateConversation,
  handleListConversations
} from "@/lib/api/route-handlers";

type ProjectRouteContext = {
  params: Promise<{ projectId: string }>;
};

export async function GET(request: Request, { params }: ProjectRouteContext) {
  const { projectId } = await params;

  return withApiRoute((context) => handleListConversations(context, projectId, request));
}

export async function POST(request: Request, { params }: ProjectRouteContext) {
  const { projectId } = await params;

  return withApiRoute((context) => handleCreateConversation(context, projectId, request));
}
