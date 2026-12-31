import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import type { Logger } from "pino";
import type { TokenVerifier } from "../../application/ports/index.js";
import { DomainError, tooLarge } from "../../domain/errors.js";
import type { AppEnv } from "./env.js";
import { errorHandler, notFoundHandler } from "./errors.js";
import { authenticate, requestLog } from "./middleware.js";
import { Presenter } from "./presenters.js";
import { deliveryRoutes } from "./routes/delivery.js";
import { folderRoutes } from "./routes/folders.js";
import { imageRoutes } from "./routes/images.js";
import { trashRoutes } from "./routes/trash.js";
import { uploadRoutes } from "./routes/uploads.js";
import type { UseCases } from "./use-cases.js";

const API = "/api/v1";

export interface AppOptions {
    useCases: UseCases;
    tokenVerifier: TokenVerifier;
    logger: Logger;
    publicBaseUrl: string;
    corsOrigins: string[];
    publicCacheSeconds: number;
    /** Rejects when the service cannot work. */
    checkHealth(): Promise<void>;
}

export function createApp(options: AppOptions): Hono<AppEnv> {
    const { useCases, logger } = options;
    const present = new Presenter(`${options.publicBaseUrl}${API}`);
    const requireUser = authenticate(options.tokenVerifier);
    const limitJson = bodyLimit({
        maxSize: 256 * 1024,
        onError: () => {
            throw tooLarge("The body is too large");
        },
    });

    const app = new Hono<AppEnv>();
    app.onError(errorHandler(logger));
    app.notFound(notFoundHandler);
    app.use(requestLog(logger));
    app.use(
        cors({
            origin: options.corsOrigins,
            allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
            allowHeaders: ["Authorization", "Content-Type", "X-Request-ID"],
            exposeHeaders: ["X-Request-ID"],
            maxAge: 3600,
        })
    );

    const api = new Hono<AppEnv>();
    api.get("/health", async (c) => {
        try {
            await options.checkHealth();
        } catch (error) {
            throw new DomainError("unavailable", "UNHEALTHY", "Not ready", {
                cause: error,
            });
        }
        return c.json({ status: "ok" });
    });
    api.route("/", deliveryRoutes(useCases, options.publicCacheSeconds));
    api.route("/uploads", uploadRoutes(useCases, present, requireUser));
    for (const [path, routes] of [
        ["/images", imageRoutes(useCases, present)],
        ["/folders", folderRoutes(useCases, present)],
        ["/trash", trashRoutes(useCases, present)],
    ] as const) {
        api.use(`${path}/*`, requireUser, limitJson);
        api.route(path, routes);
    }
    app.route(API, api);
    return app;
}
