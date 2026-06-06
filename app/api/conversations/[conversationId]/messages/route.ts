import { withApiRoute } from "@/lib/api/route-context";
import {
  handleCreateMessage,
  handleListMessages
} from "@/lib/api/route-handlers";

// Background generation runs via after(); keep the function alive for slow image
// requests (tech-design: maxDuration ≳ 180s).
export const maxDuration = 300;

type ConversationRouteContext = {
  params: Promise<{ conversationId: string }>;
};

export async function GET(_request: Request, { params }: ConversationRouteContext) {
  const { conversationId } = await params;

  return withApiRoute((context) => handleListMessages(context, conversationId));
}

export async function POST(request: Request, { params }: ConversationRouteContext) {
  const { conversationId } = await params;

  return withApiRoute((context) => handleCreateMessage(context, conversationId, request));
}
