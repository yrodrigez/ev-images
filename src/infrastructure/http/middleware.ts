import { randomUUID } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import type { Logger } from "pino";
import type { TokenVerifier } from "../../application/ports/index.js";
import { unauthorized } from "../../domain/errors.js";
import type { AppEnv } from "./env.js";

export const requestLog =
    (logger: Logger): MiddlewareHandler<AppEnv> =>
    async (c, next) => {
        const received = c.req.header("X-Request-ID");
        const requestId =
            received && /^[\w-]{1,64}$/.test(received)
                ? received
                : randomUUID();
        c.set("requestId", requestId);
        c.header("X-Request-ID", requestId);
        const start = performance.now();
        await next();
        // Only the path: the query of a signed URL is a credential.
        logger.info({
            requestId,
            method: c.req.method,
            path: c.req.path,
            status: c.res.status,
            durationMs: Math.round(performance.now() - start),
        });
    };

export const authenticate =
    (verifier: TokenVerifier): MiddlewareHandler<AppEnv> =>
    async (c, next) => {
        const token = /^Bearer (\S+)$/i.exec(
            c.req.header("Authorization") ?? ""
        )?.[1];
        if (!token) throw unauthorized();
        c.set("actor", await verifier.verify(token));
        await next();
    };
