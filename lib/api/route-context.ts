import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role";
import { jsonError, unauthorized } from "./errors";
import type { ApiRequestContext } from "./route-handlers";
import { SupabaseLovartRepository } from "./supabase-repository";
import {
  createAiSdkPlannerRunner,
  createAiSdkTextAgentRunner
} from "@/lib/agents/ai-sdk-runner";
import { createEnvImageGenerator } from "@/lib/image-provider/env-generator";
import { after } from "next/server";
import { SupabaseGeneratedImageStorage } from "./generated-image-storage";
import { shouldScheduleGenerationBackground } from "./generation-config";
import { createGenerationTaskScheduler } from "./generation-scheduler";

export async function withApiRoute(
  handler: (context: ApiRequestContext) => Promise<Response>
) {
  try {
    const context = await createApiRequestContext();

    return await handler(context);
  } catch (error) {
    return jsonError(error);
  }
}

async function createApiRequestContext(): Promise<ApiRequestContext> {
  const supabase = await createServerSupabaseClient();

  if (!supabase) {
    throw unauthorized();
  }

  const { data, error } = await supabase.auth.getUser();

  if (error || !data.user) {
    throw unauthorized();
  }

  const repository = new SupabaseLovartRepository(supabase);
  const textRunner = createAiSdkTextAgentRunner() ?? undefined;
  const plannerRunner = createAiSdkPlannerRunner() ?? undefined;

  // Background generation writes generated assets / canvas elements / task terminal
  // states. Use a service-role client for those trusted writes when configured (so
  // RLS can forbid clients from forging generated assets); fall back to the user
  // client otherwise. All repository methods still scope by owner_id.
  const serviceClient = createServiceRoleSupabaseClient();
  const generationClient = serviceClient ?? supabase;

  const scheduleGenerationTask = shouldScheduleGenerationBackground()
    ? createGenerationTaskScheduler({
        repository: serviceClient
          ? new SupabaseLovartRepository(serviceClient)
          : repository,
        imageGenerator: createEnvImageGenerator(),
        storage: new SupabaseGeneratedImageStorage(generationClient),
        textRunner,
        after
      })
    : undefined;

  return {
    ownerId: data.user.id,
    repository,
    textRunner,
    plannerRunner,
    scheduleGenerationTask,
    runInBackground: (callback) =>
      after(async () => {
        try {
          await callback();
        } catch {
          // Background work (e.g. async title derivation) is best-effort.
        }
      })
  };
}
