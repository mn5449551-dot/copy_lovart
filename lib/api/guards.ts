import { notFound } from "./errors";
import type { LovartRepository } from "./types";

// A soft-deleted project's conversations/tasks/assets must not be readable or
// writable through their own ids. `findProjectByOwner` excludes deleted projects
// by default, so a missing row means "deleted or not owned" → 404.
export async function assertProjectActive(
  repository: LovartRepository,
  ownerId: string,
  projectId: string
) {
  const project = await repository.findProjectByOwner(ownerId, projectId);

  if (!project) {
    throw notFound();
  }

  return project;
}
