import { describe, expect, it } from "vitest";
import { supersededFailedMessageIds } from "@/lib/frontend/task-supersession";
import type { GenerationTaskRow } from "@/lib/api/types";

function task(partial: Partial<GenerationTaskRow> = {}): GenerationTaskRow {
  return {
    id: "task-a",
    owner_id: "owner-a",
    project_id: "project-a",
    conversation_id: "conversation-a",
    message_id: "message-a",
    status: "failed",
    model: "gpt-image-2-vip",
    thinking_mode: false,
    prompt: "生成小猪",
    input_refs: { assetName: "可爱小猪", modelParams: { size: "2048x2048" } },
    provider: "laozhang",
    provider_request_id: null,
    estimated_seconds: 120,
    error_code: "provider_error",
    error_message: "failed",
    result_asset_id: null,
    started_at: null,
    finished_at: "2026-06-05T10:00:00.000Z",
    created_at: "2026-06-05T09:59:00.000Z",
    updated_at: "2026-06-05T10:00:00.000Z",
    ...partial
  };
}

describe("task supersession", () => {
  it("hides a failed retry card once a later retry for the same snapshot exists", () => {
    const original = task({
      id: "task-original",
      message_id: "message-original",
      status: "failed",
      created_at: "2026-06-05T10:00:00.000Z"
    });
    const retry = task({
      id: "task-retry",
      message_id: "message-retry",
      status: "succeeded",
      result_asset_id: "asset-retry",
      created_at: "2026-06-05T10:05:00.000Z"
    });

    expect(supersededFailedMessageIds([retry, original])).toEqual(
      new Set(["message-original"])
    );
  });

  it("keeps the latest failed retry visible so the user can retry again", () => {
    const original = task({
      id: "task-original",
      message_id: "message-original",
      status: "failed",
      created_at: "2026-06-05T10:00:00.000Z"
    });
    const retry = task({
      id: "task-retry",
      message_id: "message-retry",
      status: "failed",
      created_at: "2026-06-05T10:05:00.000Z"
    });

    expect(supersededFailedMessageIds([original, retry])).toEqual(
      new Set(["message-original"])
    );
  });

  it("does not hide unrelated failed generations", () => {
    const original = task({
      id: "task-original",
      message_id: "message-original",
      status: "failed",
      created_at: "2026-06-05T10:00:00.000Z"
    });
    const unrelated = task({
      id: "task-unrelated",
      message_id: "message-unrelated",
      prompt: "生成小猫",
      status: "succeeded",
      created_at: "2026-06-05T10:05:00.000Z"
    });

    expect(supersededFailedMessageIds([original, unrelated])).toEqual(new Set());
  });
});
