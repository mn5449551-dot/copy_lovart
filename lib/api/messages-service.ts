import { badRequest, notFound, requireString, trimOptionalString } from "./errors";
import { createConversation } from "./conversations-service";
import { DEFAULT_BACKGROUND } from "./projects-service";
import { assertProjectActive } from "./guards";
import type { LovartRepository, MessageSkeletonInput } from "./types";

export async function listMessages(
  repository: LovartRepository,
  ownerId: string,
  conversationId: string
) {
  const conversation = await repository.findConversationByOwner(ownerId, conversationId);

  if (!conversation) {
    throw notFound();
  }

  await assertProjectActive(repository, ownerId, conversation.project_id);

  return repository.listMessages(ownerId, conversation.id);
}

export async function listConversationTasks(
  repository: LovartRepository,
  ownerId: string,
  conversationId: string
) {
  const conversation = await repository.findConversationByOwner(ownerId, conversationId);

  if (!conversation) {
    throw notFound();
  }

  await assertProjectActive(repository, ownerId, conversation.project_id);

  return repository.listGenerationTasksByConversation(ownerId, conversation.id);
}

const ATTACHMENTS_BUCKET = "attachments";
const ATTACHMENT_URL_EXPIRES_IN = 600;

export type ConversationAttachment = {
  id: string;
  messageId: string;
  mimeType: string;
  signedUrl: string;
};

// Signed thumbnails for every attachment in a conversation, grouped client-side
// by message_id so historical user messages can render their reference images.
export async function listConversationAttachments(
  repository: LovartRepository,
  ownerId: string,
  conversationId: string
): Promise<ConversationAttachment[]> {
  const conversation = await repository.findConversationByOwner(ownerId, conversationId);

  if (!conversation) {
    throw notFound();
  }

  await assertProjectActive(repository, ownerId, conversation.project_id);

  const messages = await repository.listMessages(ownerId, conversation.id);
  const messageOrder = new Map(messages.map((message, index) => [message.id, index]));

  // One query for the whole conversation instead of one per message (N+1)...
  const attachments = await repository.listAttachmentsByMessageIds(
    ownerId,
    messages.map((message) => message.id)
  );

  // ...preserving the original "messages in order, attachments by created_at" grouping.
  const ordered = [...attachments].sort((a, b) => {
    const byMessage =
      (messageOrder.get(a.message_id) ?? 0) - (messageOrder.get(b.message_id) ?? 0);
    return byMessage !== 0 ? byMessage : a.created_at.localeCompare(b.created_at);
  });

  // ...and signing all thumbnails concurrently instead of one round-trip at a time.
  return Promise.all(
    ordered.map(async (attachment) => ({
      id: attachment.id,
      messageId: attachment.message_id,
      mimeType: attachment.mime_type,
      signedUrl: await repository.createSignedDownloadUrl(
        ATTACHMENTS_BUCKET,
        attachment.storage_path,
        ATTACHMENT_URL_EXPIRES_IN
      )
    }))
  );
}

export async function createMessageSkeleton(
  repository: LovartRepository,
  ownerId: string,
  conversationId: string,
  input: MessageSkeletonInput
) {
  const conversation = await repository.findConversationByOwner(ownerId, conversationId);

  if (!conversation) {
    throw notFound();
  }

  const normalized = normalizeMessageInput(input);

  const userMessage = await repository.createMessage({
    owner_id: ownerId,
    conversation_id: conversation.id,
    role: "user",
    content: normalized.content,
    model: null,
    thinking_content: null,
    thinking_seconds: null
  });

  return {
    userMessage,
    assistantMessage: null,
    task: null
  };
}

export async function createProjectFromMessageSkeleton(
  repository: LovartRepository,
  ownerId: string,
  input: MessageSkeletonInput
) {
  const normalized = normalizeMessageInput(input);
  const project = await repository.createProject({
    owner_id: ownerId,
    title: "Untitled",
    canvas_background: DEFAULT_BACKGROUND,
    selected_model: normalized.model
  });
  const conversation = await createConversation(repository, ownerId, project.id, {
    thinkingMode: input.thinkingMode
  });
  const messageResult = await createMessageSkeleton(
    repository,
    ownerId,
    conversation.id,
    input
  );

  return {
    project,
    conversation,
    ...messageResult
  };
}

function normalizeMessageInput(input: MessageSkeletonInput) {
  const content = trimOptionalString(input.text) ?? "";
  const attachmentPaths = input.attachmentPaths ?? [];
  const referenceElementIds = input.referenceElementIds ?? [];
  const model = requireString(input.model, "invalid_model", "Model is required");

  if (!content && attachmentPaths.length === 0 && referenceElementIds.length === 0) {
    throw badRequest("empty_message", "Message requires text, attachments, or references");
  }

  return {
    content,
    attachmentPaths,
    referenceElementIds,
    model,
    thinkingMode: Boolean(input.thinkingMode)
  };
}
