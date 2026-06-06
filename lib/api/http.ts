import { ApiError, badRequest } from "./errors";
import type { ProjectListOptions } from "./types";
import type { MessageTurnEventType } from "./types";

export function jsonOk(body: unknown, status = 200) {
  return Response.json(body, { status });
}

export function parseProjectListParams(params: URLSearchParams): ProjectListOptions {
  const cursor = params.get("cursor");

  return {
    limit: clampLimit(params.get("limit")),
    cursor: cursor ? parseProjectCursor(cursor) : null
  };
}

export function parseIdsBody(body: unknown) {
  if (!isRecord(body) || !Array.isArray(body.ids)) {
    throw badRequest("invalid_ids", "At least one id is required");
  }

  const ids = [...new Set(body.ids.filter((id): id is string => typeof id === "string" && id.length > 0))];

  if (ids.length === 0) {
    throw badRequest("invalid_ids", "At least one id is required");
  }

  return ids;
}

export async function parseJsonBody(request: Request) {
  try {
    const body = await request.json();

    if (!isRecord(body)) {
      throw badRequest("invalid_json", "Request body must be a JSON object");
    }

    return body;
  } catch (error) {
    if (error instanceof Error && error.name === "ApiError") {
      throw error;
    }

    throw badRequest("invalid_json", "Request body must be valid JSON");
  }
}

export function streamEventsResponse(
  executor: (
    emit: (type: MessageTurnEventType, payload?: Record<string, unknown>) => Promise<void>
  ) => Promise<void>,
  init: ResponseInit = {}
) {
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = async (
        type: MessageTurnEventType,
        payload: Record<string, unknown> = {}
      ) => {
        controller.enqueue(
          encoder.encode(`event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`)
        );
      };

      try {
        await executor(emit);
        await emit("done", { ok: true });
      } catch (error) {
        await emit("error", normalizeStreamError(error));
        await emit("done", { ok: false });
      } finally {
        controller.close();
      }
    }
  });

  const headers = new Headers(init.headers);
  headers.set("content-type", "text/event-stream; charset=utf-8");
  headers.set("cache-control", "no-cache, no-transform");
  headers.set("connection", "keep-alive");

  return new Response(stream, {
    ...init,
    headers
  });
}

function clampLimit(value: string | null) {
  const parsed = value ? Number(value) : 20;

  if (!Number.isFinite(parsed)) {
    return 20;
  }

  return Math.min(50, Math.max(1, Math.trunc(parsed)));
}

function parseProjectCursor(value: string) {
  const [updatedAt, id, extra] = value.split("|");

  if (
    extra !== undefined ||
    !updatedAt ||
    !id ||
    Number.isNaN(Date.parse(updatedAt)) ||
    !/^[A-Za-z0-9_-]+$/.test(id)
  ) {
    throw badRequest("invalid_cursor", "Project list cursor is invalid");
  }

  return `${updatedAt}|${id}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeStreamError(error: unknown) {
  if (error instanceof ApiError) {
    return {
      code: error.code,
      message: error.message,
      status: error.status
    };
  }

  return {
    code: "internal_error",
    message: "Unexpected server error",
    status: 500
  };
}
