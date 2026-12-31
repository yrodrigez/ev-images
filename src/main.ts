import { serve } from "@hono/node-server";
import { pino } from "pino";
import { createContainer } from "./container.js";
import { loadConfig } from "./infrastructure/config/config.js";
import { runPeriodically } from "./infrastructure/jobs/run-periodically.js";

const HOUR = 60 * 60 * 1000;

const config = loadConfig(process.env);
const logger = pino({ level: config.LOG_LEVEL });
const { app, purgeExpired, close } = await createContainer(config, logger);

const cleaning = runPeriodically(
    "purge-expired",
    HOUR,
    () => purgeExpired.execute(),
    logger
);
const server = serve({ fetch: app.fetch, port: config.PORT }, ({ port }) =>
    logger.info(`Listening on port ${port}`)
);

let stopping = false;
async function stop(signal: string) {
    if (stopping) return;
    stopping = true;
    logger.info(`${signal} received, shutting down`);
    // Do not wait forever for slow clients.
    setTimeout(() => process.exit(1), 10_000).unref();
    await new Promise((resolve) => server.close(resolve));
    await cleaning.stop();
    await close();
}
process.on("SIGTERM", () => void stop("SIGTERM"));
process.on("SIGINT", () => void stop("SIGINT"));
