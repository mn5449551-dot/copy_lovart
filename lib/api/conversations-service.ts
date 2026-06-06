import { badRequest, notFound, trimOptionalString } from "./errors";
import type { LovartRepository } from "./types";

export async function listConversations(
  repository: LovartRepository,
  ownerId: string,
  projectId: string,
  options: { q?: unknown }
) {
  const project = await repository.findProjectByOwner(ownerId, projectId);

  if (!project) {
    throw notFound();
  }

  return repository.listConversations(ownerId, project.id, {
    q: trimOptionalString(options.q)
  });
}

export async function createConversation(
  repository: LovartRepository,
  ownerId: string,
  projectId: string,
  input: { title?: unknown; thinkingMode?: unknown }
) {
  const project = await repository.findProjectByOwner(ownerId, projectId);

  if (!project) {
    throw notFound();
  }

  const title = trimOptionalString(input.title);

  if (title && title.length > 80) {
    throw badRequest("invalid_title", "Conversation title must be 80 characters or fewer");
  }

  return repository.createConversation({
    owner_id: ownerId,
    project_id: project.id,
    title,
    thinking_mode: Boolean(input.thinkingMode)
  });
}
