import { withApiRoute } from "@/lib/api/route-context";
import { handleListConversationAttachments } from "@/lib/api/route-handlers";

type ConversationRouteContext = {
  params: Promise<{ conversationId: string }>;
};

export async function GET(_request: Request, { params }: ConversationRouteContext) {
  const { conversationId } = await params;

  return withApiRoute((context) =>
    handleListConversationAttachments(context, conversationId)
  );
}
