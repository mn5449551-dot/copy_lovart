import { withApiRoute } from "@/lib/api/route-context";
import { handleGetAssetDownload } from "@/lib/api/route-handlers";

type AssetRouteContext = {
  params: Promise<{ assetId: string }>;
};

export async function GET(_request: Request, { params }: AssetRouteContext) {
  const { assetId } = await params;

  return withApiRoute((context) => handleGetAssetDownload(context, assetId));
}
