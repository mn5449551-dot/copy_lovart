export function shouldScheduleGenerationBackground(
  env: Record<string, string | undefined> = process.env
) {
  return env.LOVART_DISABLE_GENERATION_BACKGROUND !== "1";
}
