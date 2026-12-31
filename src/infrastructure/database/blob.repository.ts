import type { Blob } from "../../domain/entities/blob.js";
import type { BlobRepository } from "../../domain/repositories/index.js";
import type { Queryable } from "./postgres.js";

export class PostgresBlobRepository implements BlobRepository {
    constructor(private readonly db: Queryable) {}

    async insertIfMissing(blob: Blob, now: Date): Promise<void> {
        await this.db.query(
            `INSERT INTO blobs
                (sha256, mime_type, byte_size, width, height, is_animated, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (sha256) DO NOTHING`,
            [
                blob.sha256,
                blob.mimeType,
                blob.byteSize,
                blob.width,
                blob.height,
                blob.isAnimated,
                now,
            ]
        );
    }

    async exists(sha256: string): Promise<boolean> {
        const { rowCount } = await this.db.query(
            "SELECT 1 FROM blobs WHERE sha256 = $1",
            [sha256]
        );
        return rowCount === 1;
    }

    async deleteIfUnused(sha256: string): Promise<boolean> {
        const { rowCount } = await this.db.query(
            `DELETE FROM blobs WHERE sha256 = $1
             AND NOT EXISTS (SELECT 1 FROM images WHERE blob_sha256 = $1)`,
            [sha256]
        );
        return rowCount === 1;
    }
}
