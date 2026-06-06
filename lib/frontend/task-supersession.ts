import type { GenerationTaskRow } from "@/lib/api/types";

const SUPERSEDING_RETRY_STATES = new Set(["pending", "running", "succeeded", "failed"]);

export function supersededFailedMessageIds(tasks: GenerationTaskRow[]) {
  const superseded = new Set<string>();
  const sorted = [...tasks].sort((a, b) => {
    const byTime = a.created_at.localeCompare(b.created_at);
    return byTime || a.id.localeCompare(b.id);
  });

  for (let index = 0; index < sorted.length; index += 1) {
    const task = sorted[index];

    if (task.status !== "failed") {
      continue;
    }

    const key = taskRetrySnapshotKey(task);
    const laterRetry = sorted
      .slice(index + 1)
      .some(
        (candidate) =>
          SUPERSEDING_RETRY_STATES.has(candidate.status) &&
          taskRetrySnapshotKey(candidate) === key
      );

    if (laterRetry) {
      superseded.add(task.message_id);
    }
  }

  return superseded;
}

function taskRetrySnapshotKey(task: GenerationTaskRow) {
  return stableStringify({
    conversation_id: task.conversation_id,
    input_refs: task.input_refs,
    model: task.model,
    project_id: task.project_id,
    prompt: task.prompt,
    provider: task.provider,
    thinking_mode: task.thinking_mode
  });
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }

  return `{${Object.entries(value)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
    .join(",")}}`;
}
