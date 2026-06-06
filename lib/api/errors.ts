export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export function badRequest(code: string, message: string) {
  return new ApiError(code, message, 400);
}

export function notFound(message = "Resource not found") {
  return new ApiError("not_found", message, 404);
}

export function gone(code: string, message: string) {
  return new ApiError(code, message, 410);
}

export function unauthorized(message = "Authentication required") {
  return new ApiError("unauthorized", message, 401);
}

export function conflict(code: string, message: string) {
  return new ApiError(code, message, 409);
}

export function jsonError(error: unknown) {
  if (error instanceof ApiError) {
    return Response.json(
      {
        error: {
          code: error.code,
          message: error.message
        }
      },
      { status: error.status }
    );
  }

  return Response.json(
    {
      error: {
        code: "internal_error",
        message: "Unexpected server error"
      }
    },
    { status: 500 }
  );
}

export function trimOptionalString(value: unknown) {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function requireString(value: unknown, code: string, message: string) {
  const trimmed = trimOptionalString(value);

  if (!trimmed) {
    throw badRequest(code, message);
  }

  return trimmed;
}
