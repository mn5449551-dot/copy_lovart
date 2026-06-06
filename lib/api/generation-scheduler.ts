import {
  executeGenerationTask,
  type GeneratedImageStorage,
  type ImageGenerator
} from "./generation-background-service";
import type { LovartRepository } from "./types";
import type { TextAgentRunner } from "@/lib/agents/types";

export type GenerationTaskAfter = (callback: () => void | Promise<void>) => void;

export type CreateGenerationTaskSchedulerInput = {
  repository: LovartRepository;
  imageGenerator: ImageGenerator;
  storage: GeneratedImageStorage;
  textRunner?: TextAgentRunner;
  after: GenerationTaskAfter;
};

export function createGenerationTaskScheduler(
  input: CreateGenerationTaskSchedulerInput
) {
  return ({ ownerId, taskId }: { ownerId: string; taskId: string }) => {
    input.after(async () => {
      try {
        await executeGenerationTask(input.repository, ownerId, taskId, {
          imageGenerator: input.imageGenerator,
          storage: input.storage,
          textRunner: input.textRunner
        });
      } catch {
        // The task service records provider/storage failures. This catch prevents
        // unexpected background exceptions from escaping the response lifecycle.
      }
    });
  };
}
