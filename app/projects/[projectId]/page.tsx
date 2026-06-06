import { CanvasPage } from "@/components/canvas-page";

type CanvasRouteProps = {
  params: Promise<{ projectId: string }>;
};

export default async function CanvasRoute({ params }: CanvasRouteProps) {
  const { projectId } = await params;

  return <CanvasPage projectId={projectId} />;
}
