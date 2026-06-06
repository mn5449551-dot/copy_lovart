import { withApiRoute } from "@/lib/api/route-context";
import { handleSignAttachmentUpload } from "@/lib/api/route-handlers";

export async function POST(request: Request) {
  return withApiRoute((context) => handleSignAttachmentUpload(context, request));
}
