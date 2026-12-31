import type { Logger } from "pino";

/** Runs now and then at every interval, never overlapping itself. */
export function runPeriodically(
    name: string,
    intervalMs: number,
    task: () => Promise<unknown>,
    logger: Logger
): { stop(): Promise<void> } {
    let running: Promise<void> | null = null;
    const run = () => {
        running ??= task()
            .then((result) => logger.info({ job: name, result }))
            .catch((error: unknown) => logger.error({ job: name, err: error }))
            .finally(() => {
                running = null;
            });
    };
    run();
    const timer = setInterval(run, intervalMs);
    return {
        async stop() {
            clearInterval(timer);
            await running;
        },
    };
}
