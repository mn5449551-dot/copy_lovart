import { describe, expect, it } from "vitest";
import { createConversation } from "@/lib/api/conversations-service";
import { listConversationTasks } from "@/lib/api/messages-service";
import { createBlankProject } from "@/lib/api/projects-service";
import { InMemoryLovartRepository } from "@/lib/api/test-repository";

async function seedTask(repository: InMemoryLovartRepository, conversationId: string, projectId: string) {
  const message = await repository.createMessage({
    owner_id: "owner-a",
    conversation_id: conversationId,
    role: "assistant",
    content: "",
    model: null,
    thinking_content: null,
    thinking_seconds: null
  });

  return repository.createGenerationTask({
    owner_id: "owner-a",
    project_id: projectId,
    conversation_id: conversationId,
    message_id: message.id,
    status: "pending",
    model: "gpt-image-2-vip",
    thinking_mode: false,
    prompt: "生成海报",
    input_refs: {},
    provider: "laozhang",
    estimated_seconds: 120
  });
}

describe("listConversationTasks", () => {
  it("returns the owner's generation tasks for a conversation", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    const task = await seedTask(repository, conversation.id, project.id);

    const tasks = await listConversationTasks(repository, "owner-a", conversation.id);

    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      id: task.id,
      conversation_id: conversation.id,
      message_id: task.message_id
    });
  });

  it("rejects an unknown conversation with not_found", async () => {
    const repository = new InMemoryLovartRepository();

    await expect(
      listConversationTasks(repository, "owner-a", "missing-conversation")
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
