import type { ImageMimeType } from "../../domain/entities/blob.js";
import { Image } from "../../domain/entities/image.js";
import type {
    ImageQuery,
    ImageRepository,
} from "../../domain/repositories/index.js";
import type { Visibility } from "../../domain/value-objects/access-rule.js";
import type { Queryable } from "./postgres.js";

interface ImageRow {
    id: string;
    owner_id: string;
    folder_id: string | null;
    name: string;
    visibility: Visibility;
    allowed_user_ids: string[];
    allowed_roles: string[];
    link_version: number;
    created_at: Date;
    updated_at: Date;
    deleted_at: Date | null;
    sha256: string;
    mime_type: ImageMimeType;
    byte_size: string;
    width: number;
    height: number;
    is_animated: boolean;
}

const SELECT = `
    SELECT i.*, b.sha256, b.mime_type, b.byte_size, b.width, b.height, b.is_animated
    FROM images i JOIN blobs b ON b.sha256 = i.blob_sha256`;

const toImage = (row: ImageRow): Image =>
    new Image({
        id: row.id,
        ownerId: row.owner_id,
        folderId: row.folder_id,
        name: row.name,
        access: {
            visibility: row.visibility,
            userIds: row.allowed_user_ids,
            roles: row.allowed_roles,
        },
        linkVersion: row.link_version,
        blob: {
            sha256: row.sha256,
            mimeType: row.mime_type,
            byteSize: Number(row.byte_size),
            width: row.width,
            height: row.height,
            isAnimated: row.is_animated,
        },
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        deletedAt: row.deleted_at,
    });

export class PostgresImageRepository implements ImageRepository {
    constructor(private readonly db: Queryable) {}

    async findById(id: string): Promise<Image | null> {
        const { rows } = await this.db.query<ImageRow>(
            `${SELECT} WHERE i.id = $1`,
            [id]
        );
        return rows[0] ? toImage(rows[0]) : null;
    }

    async findByIdForUpdate(id: string): Promise<Image | null> {
        const { rows } = await this.db.query<ImageRow>(
            `${SELECT} WHERE i.id = $1 FOR UPDATE OF i`,
            [id]
        );
        return rows[0] ? toImage(rows[0]) : null;
    }

    async list(query: ImageQuery): Promise<Image[]> {
        const values: unknown[] = [];
        const param = (value: unknown) => `$${values.push(value)}`;
        const conditions = [
            `i.deleted_at IS ${query.trashed ? "NOT NULL" : "NULL"}`,
        ];
        if (query.ownerId !== undefined) {
            conditions.push(`i.owner_id = ${param(query.ownerId)}`);
        }
        if (query.folderId === null) {
            conditions.push("i.folder_id IS NULL");
        } else if (query.folderId !== undefined) {
            conditions.push(`i.folder_id = ${param(query.folderId)}`);
        }
        if (query.after) {
            const { createdAt, id } = query.after;
            conditions.push(
                `(i.created_at, i.id) < (${param(createdAt)}::timestamptz, ${param(id)}::uuid)`
            );
        }
        const { rows } = await this.db.query<ImageRow>(
            `${SELECT} WHERE ${conditions.join(" AND ")}
             ORDER BY i.created_at DESC, i.id DESC LIMIT ${param(query.limit)}`,
            values
        );
        return rows.map(toImage);
    }

    async insert(image: Image): Promise<void> {
        await this.db.query(
            `INSERT INTO images
                (id, owner_id, folder_id, blob_sha256, name, visibility,
                 allowed_user_ids, allowed_roles, link_version,
                 created_at, updated_at, deleted_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
            [
                image.id,
                image.ownerId,
                image.folderId,
                image.blob.sha256,
                image.name,
                image.access.visibility,
                image.access.userIds,
                image.access.roles,
                image.linkVersion,
                image.createdAt,
                image.updatedAt,
                image.deletedAt,
            ]
        );
    }

    async update(image: Image): Promise<void> {
        await this.db.query(
            `UPDATE images SET folder_id = $2, name = $3, visibility = $4,
                allowed_user_ids = $5, allowed_roles = $6, link_version = $7,
                updated_at = $8, deleted_at = $9
             WHERE id = $1`,
            [
                image.id,
                image.folderId,
                image.name,
                image.access.visibility,
                image.access.userIds,
                image.access.roles,
                image.linkVersion,
                image.updatedAt,
                image.deletedAt,
            ]
        );
    }

    async existsInFolders(folderIds: readonly string[]): Promise<boolean> {
        const { rowCount } = await this.db.query(
            `SELECT 1 FROM images
             WHERE folder_id = ANY($1::uuid[]) AND deleted_at IS NULL LIMIT 1`,
            [folderIds]
        );
        return rowCount === 1;
    }

    async trashInFolders(
        folderIds: readonly string[],
        now: Date
    ): Promise<void> {
        await this.db.query(
            `UPDATE images SET deleted_at = $2, updated_at = $2,
                link_version = link_version + 1
             WHERE folder_id = ANY($1::uuid[]) AND deleted_at IS NULL`,
            [folderIds, now]
        );
    }

    async findTrashedBefore(date: Date, limit: number): Promise<Image[]> {
        const { rows } = await this.db.query<ImageRow>(
            `${SELECT} WHERE i.deleted_at < $1 ORDER BY i.deleted_at LIMIT $2`,
            [date, limit]
        );
        return rows.map(toImage);
    }

    async deleteTrashed(id: string): Promise<boolean> {
        const { rowCount } = await this.db.query(
            "DELETE FROM images WHERE id = $1 AND deleted_at IS NOT NULL",
            [id]
        );
        return rowCount === 1;
    }
}
