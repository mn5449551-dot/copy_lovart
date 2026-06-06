import { withApiRoute } from "@/lib/api/route-context";
import { handleCreateProjectFromMessage } from "@/lib/api/route-handlers";

// Background generation runs via after(); keep the function alive long enough to
// finish a slow image request (tech-design: maxDuration ≳ 180s).
export const maxDuration = 300;

export async function POST(request: Request) {
  return withApiRoute((context) => handleCreateProjectFromMessage(context, request));
}
