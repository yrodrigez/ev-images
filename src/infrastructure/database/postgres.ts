import pg from "pg";
import type { BlobLock, UnitOfWork } from "../../application/ports/index.js";
import type { Repositories } from "../../domain/repositories/index.js";
import { PostgresBlobRepository } from "./blob.repository.js";
import { PostgresFolderRepository } from "./folder.repository.js";
import { PostgresImageRepository } from "./image.repository.js";
import { PostgresUploadRepository } from "./upload.repository.js";

export type Queryable = Pick<pg.ClientBase, "query">;

const createRepositories = (db: Queryable): Repositories => ({
    images: new PostgresImageRepository(db),
    blobs: new PostgresBlobRepository(db),
    folders: new PostgresFolderRepository(db),
    uploads: new PostgresUploadRepository(db),
});

export class Postgres implements UnitOfWork, BlobLock {
    readonly repositories: Repositories;
    private readonly pool: pg.Pool;
    /**
     * Whoever holds a lock also needs a connection for its transactions. With a
     * single pool, enough lock holders would wait for each other forever.
     */
    private readonly lockPool: pg.Pool;

    constructor(connectionString: string, onIdleError: (error: Error) => void) {
        this.pool = new pg.Pool({ connectionString, max: 10 });
        this.lockPool = new pg.Pool({ connectionString, max: 5 });
        this.pool.on("error", onIdleError);
        this.lockPool.on("error", onIdleError);
        this.repositories = createRepositories(this.pool);
    }

    async transaction<T>(
        work: (repositories: Repositories) => Promise<T>
    ): Promise<T> {
        const client = await this.pool.connect();
        let broken: Error | undefined;
        try {
            await client.query("BEGIN");
            const result = await work(createRepositories(client));
            await client.query("COMMIT");
            return result;
        } catch (error) {
            await client.query("ROLLBACK").catch((rollbackError: Error) => {
                broken = rollbackError;
            });
            throw error;
        } finally {
            client.release(broken);
        }
    }

    async withLock<T>(sha256: string, work: () => Promise<T>): Promise<T> {
        const key = `blob:${sha256}`;
        const client = await this.lockPool.connect();
        let broken: Error | undefined;
        try {
            await client.query(
                "SELECT pg_advisory_lock(hashtextextended($1, 0))",
                [key]
            );
            return await work();
        } finally {
            // Closing the connection also releases the lock.
            await client
                .query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [
                    key,
                ])
                .catch((unlockError: Error) => {
                    broken = unlockError;
                });
            client.release(broken);
        }
    }

    async ping(): Promise<void> {
        await this.pool.query("SELECT 1");
    }

    async close(): Promise<void> {
        await Promise.all([this.pool.end(), this.lockPool.end()]);
    }
}
