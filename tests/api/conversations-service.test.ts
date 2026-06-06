import { describe, expect, it } from "vitest";
import { InMemoryLovartRepository } from "@/lib/api/test-repository";
import { createConversation, listConversations } from "@/lib/api/conversations-service";
import { createBlankProject } from "@/lib/api/projects-service";

describe("conversations service", () => {
  it("creates project-scoped conversations and filters search by owner", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    await createConversation(repository, "owner-a", project.id, {
      title: "Summer campaign",
      thinkingMode: true
    });
    await createBlankProject(repository, "owner-b");

    await expect(
      createConversation(repository, "owner-b", project.id, { title: "Wrong owner" })
    ).rejects.toMatchObject({ code: "not_found", status: 404 });

    const all = await listConversations(repository, "owner-a", project.id, {});
    const searched = await listConversations(repository, "owner-a", project.id, {
      q: "summer"
    });

    expect(all).toHaveLength(1);
    expect(all[0].thinking_mode).toBe(true);
    expect(searched).toHaveLength(1);
  });
});
