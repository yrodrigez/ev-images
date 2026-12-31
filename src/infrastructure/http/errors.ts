import type { ErrorHandler, NotFoundHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { Logger } from "pino";
import { DomainError, type ErrorKind } from "../../domain/errors.js";
import type { AppEnv } from "./env.js";

const STATUS: Record<ErrorKind, ContentfulStatusCode> = {
    invalid: 400,
    unauthorized: 401,
    forbidden: 403,
    "not-found": 404,
    conflict: 409,
    "too-large": 413,
    "unsupported-type": 415,
    unavailable: 503,
};

const body = (message: string, code: string, requestId: string) => ({
    error: true,
    message,
    code,
    request_id: requestId,
});

export const notFoundHandler: NotFoundHandler<AppEnv> = (c) =>
    c.json(body("Route not found", "ROUTE_NOT_FOUND", c.get("requestId")), 404);

export const errorHandler =
    (logger: Logger): ErrorHandler<AppEnv> =>
    (error, c) => {
        const requestId = c.get("requestId");
        c.header("Cache-Control", "no-store");
        if (error instanceof DomainError) {
            const status = STATUS[error.kind];
            if (status >= 500) logger.error({ requestId, err: error });
            if (status === 401) c.header("WWW-Authenticate", "Bearer");
            return c.json(body(error.message, error.code, requestId), status);
        }
        if (error instanceof HTTPException) {
            return c.json(
                body(error.message, "HTTP_ERROR", requestId),
                error.status as ContentfulStatusCode
            );
        }
        logger.error({ requestId, err: error }, "Unexpected error");
        return c.json(
            body("Something went wrong", "INTERNAL_ERROR", requestId),
            500
        );
    };
