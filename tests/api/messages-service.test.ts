import { describe, expect, it } from "vitest";
import { InMemoryLovartRepository } from "@/lib/api/test-repository";
import { createConversation } from "@/lib/api/conversations-service";
import {
  createMessageSkeleton,
  createProjectFromMessageSkeleton,
  listConversationAttachments,
  listMessages
} from "@/lib/api/messages-service";
import { createBlankProject } from "@/lib/api/projects-service";

describe("messages service", () => {
  it("stores valid user message skeletons without model calls", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});

    const result = await createMessageSkeleton(repository, "owner-a", conversation.id, {
      text: "  make a poster  ",
      attachmentPaths: [],
      referenceElementIds: [],
      model: "gpt-image-2-vip",
      thinkingMode: false
    });

    expect(result.userMessage.content).toBe("make a poster");
    expect(result.assistantMessage).toBeNull();
    expect(result.task).toBeNull();

    await expect(listMessages(repository, "owner-a", conversation.id)).resolves.toHaveLength(1);
  });

  it("allows attachment-only messages and rejects empty submissions", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});

    await expect(
      createMessageSkeleton(repository, "owner-a", conversation.id, {
        text: "",
        attachmentPaths: ["owner/project/attachments/a.png"],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      })
    ).resolves.toMatchObject({ task: null });

    await expect(
      createMessageSkeleton(repository, "owner-a", conversation.id, {
        text: "   ",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      })
    ).rejects.toMatchObject({ code: "empty_message", status: 400 });
  });

  it("rejects access to conversations owned by another user", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});

    await expect(
      createMessageSkeleton(repository, "owner-b", conversation.id, {
        text: "hello",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      })
    ).rejects.toMatchObject({ code: "not_found", status: 404 });
  });

  it("creates a project, first conversation, and first message for home submissions", async () => {
    const repository = new InMemoryLovartRepository();

    const result = await createProjectFromMessageSkeleton(repository, "owner-a", {
      text: "  make an ecommerce hero image  ",
      attachmentPaths: [],
      referenceElementIds: [],
      model: "gemini-2.5-flash-image-preview-vip",
      thinkingMode: true
    });

    expect(result.project.title).toBe("Untitled");
    expect(result.project.selected_model).toBe("gemini-2.5-flash-image-preview-vip");
    expect(result.conversation.thinking_mode).toBe(true);
    expect(result.userMessage.content).toBe("make an ecommerce hero image");
    expect(result.assistantMessage).toBeNull();
    expect(result.task).toBeNull();
  });

  it("lists signed attachment thumbnails grouped per message", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    const message = await repository.createMessage({
      owner_id: "owner-a",
      conversation_id: conversation.id,
      role: "user",
      content: "改这张图",
      model: null,
      thinking_content: null,
      thinking_seconds: null
    });
    await repository.createAttachments([
      {
        owner_id: "owner-a",
        message_id: message.id,
        storage_path: "owner-a/attachments/a.png",
        mime_type: "image/png",
        file_size: 1,
        width: null,
        height: null
      }
    ]);

    const result = await listConversationAttachments(repository, "owner-a", conversation.id);

    expect(result).toEqual([
      {
        id: expect.any(String),
        messageId: message.id,
        mimeType: "image/png",
        signedUrl: "memory://attachments/owner-a/attachments/a.png"
      }
    ]);

    await expect(
      listConversationAttachments(repository, "owner-b", conversation.id)
    ).rejects.toMatchObject({ code: "not_found", status: 404 });
  });

  it("batches attachments across messages while preserving per-message order", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});

    const makeMessage = (content: string) =>
      repository.createMessage({
        owner_id: "owner-a",
        conversation_id: conversation.id,
        role: "user",
        content,
        model: null,
        thinking_content: null,
        thinking_seconds: null
      });

    const first = await makeMessage("第一条");
    const second = await makeMessage("第二条");

    await repository.createAttachments([
      {
        owner_id: "owner-a",
        message_id: first.id,
        storage_path: "owner-a/attachments/first-a.png",
        mime_type: "image/png",
        file_size: 1,
        width: null,
        height: null
      },
      {
        owner_id: "owner-a",
        message_id: second.id,
        storage_path: "owner-a/attachments/second-a.png",
        mime_type: "image/png",
        file_size: 1,
        width: null,
        height: null
      },
      {
        owner_id: "owner-a",
        message_id: first.id,
        storage_path: "owner-a/attachments/first-b.png",
        mime_type: "image/png",
        file_size: 1,
        width: null,
        height: null
      }
    ]);

    const result = await listConversationAttachments(repository, "owner-a", conversation.id);

    // Grouped by message order (first message's two attachments, then the
    // second message's), even though the middle attachment belongs to message 2.
    expect(result.map((item) => item.messageId)).toEqual([first.id, first.id, second.id]);
    expect(result.map((item) => item.signedUrl)).toEqual([
      "memory://attachments/owner-a/attachments/first-a.png",
      "memory://attachments/owner-a/attachments/first-b.png",
      "memory://attachments/owner-a/attachments/second-a.png"
    ]);
  });

  it("rejects empty home submissions before creating project records", async () => {
    const repository = new InMemoryLovartRepository();

    await expect(
      createProjectFromMessageSkeleton(repository, "owner-a", {
        text: " ",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      })
    ).rejects.toMatchObject({ code: "empty_message", status: 400 });

    await expect(
      repository.listProjects("owner-a", { limit: 20, cursor: null })
    ).resolves.toMatchObject({ items: [] });
  });
});
