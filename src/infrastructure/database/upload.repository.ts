import type { Upload } from "../../domain/entities/upload.js";
import type { UploadRepository } from "../../domain/repositories/index.js";
import type { Visibility } from "../../domain/value-objects/access-rule.js";
import type { Queryable } from "./postgres.js";

interface UploadRow {
    id: string;
    owner_id: string;
    folder_id: string | null;
    name: string;
    byte_size: string;
    visibility: Visibility | null;
    allowed_user_ids: string[];
    allowed_roles: string[];
    expires_at: Date;
    created_at: Date;
}

export class PostgresUploadRepository implements UploadRepository {
    constructor(private readonly db: Queryable) {}

    async insert(upload: Upload): Promise<void> {
        await this.db.query(
            `INSERT INTO uploads
                (id, owner_id, folder_id, name, byte_size, visibility,
                 allowed_user_ids, allowed_roles, expires_at, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
                upload.id,
                upload.ownerId,
                upload.folderId,
                upload.name,
                upload.byteSize,
                upload.requestedAccess?.visibility ?? null,
                upload.requestedAccess?.userIds ?? [],
                upload.requestedAccess?.roles ?? [],
                upload.expiresAt,
                upload.createdAt,
            ]
        );
    }

    async claim(id: string, now: Date): Promise<Upload | null> {
        const { rows } = await this.db.query<UploadRow>(
            `UPDATE uploads SET status = 'processing'
             WHERE id = $1 AND status = 'pending' AND expires_at > $2
             RETURNING *`,
            [id, now]
        );
        const row = rows[0];
        if (!row) return null;
        return {
            id: row.id,
            ownerId: row.owner_id,
            folderId: row.folder_id,
            name: row.name,
            byteSize: Number(row.byte_size),
            requestedAccess: row.visibility && {
                visibility: row.visibility,
                userIds: row.allowed_user_ids,
                roles: row.allowed_roles,
            },
            expiresAt: row.expires_at,
            createdAt: row.created_at,
        };
    }

    async release(id: string): Promise<void> {
        await this.db.query(
            `UPDATE uploads SET status = 'pending'
             WHERE id = $1 AND status = 'processing'`,
            [id]
        );
    }

    async complete(id: string, imageId: string): Promise<void> {
        await this.db.query(
            "UPDATE uploads SET status = 'completed', image_id = $2 WHERE id = $1",
            [id, imageId]
        );
    }

    async deleteExpiredBefore(date: Date): Promise<void> {
        await this.db.query("DELETE FROM uploads WHERE expires_at < $1", [
            date,
        ]);
    }
}
