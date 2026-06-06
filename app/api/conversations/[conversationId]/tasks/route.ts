import { withApiRoute } from "@/lib/api/route-context";
import { handleListConversationTasks } from "@/lib/api/route-handlers";

type ConversationRouteContext = {
  params: Promise<{ conversationId: string }>;
};

export async function GET(_request: Request, { params }: ConversationRouteContext) {
  const { conversationId } = await params;

  return withApiRoute((context) => handleListConversationTasks(context, conversationId));
}
