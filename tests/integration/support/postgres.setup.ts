import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { runner } from "node-pg-migrate";
import type { TestProject } from "vitest/node";

declare module "vitest" {
    export interface ProvidedContext {
        postgresUrl: string;
    }
}

/** Starts one Postgres and migrates a database that every test file copies. */
export default async function setup(project: TestProject) {
    const container = await new PostgreSqlContainer("postgres:17-alpine")
        .withDatabase("template_images")
        .start();
    await runner({
        databaseUrl: container.getConnectionUri(),
        dir: "migrations",
        direction: "up",
        migrationsTable: "pgmigrations",
        log: () => undefined,
    });
    project.provide("postgresUrl", container.getConnectionUri());
    return () => container.stop();
}
