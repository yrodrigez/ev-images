import { Folder, type FolderScope } from "../../domain/entities/folder.js";
import type { FolderRepository } from "../../domain/repositories/index.js";
import type { Visibility } from "../../domain/value-objects/access-rule.js";
import type { Queryable } from "./postgres.js";

interface FolderRow {
    id: string;
    scope: FolderScope;
    owner_id: string | null;
    parent_id: string | null;
    name: string;
    default_visibility: Visibility;
    default_user_ids: string[];
    default_roles: string[];
    created_at: Date;
    updated_at: Date;
    deleted_at: Date | null;
}

const toFolder = (row: FolderRow): Folder =>
    new Folder({
        id: row.id,
        scope: row.scope,
        ownerId: row.owner_id,
        parentId: row.parent_id,
        name: row.name,
        defaultAccess: {
            visibility: row.default_visibility,
            userIds: row.default_user_ids,
            roles: row.default_roles,
        },
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        deletedAt: row.deleted_at,
    });

export class PostgresFolderRepository implements FolderRepository {
    constructor(private readonly db: Queryable) {}

    private async select(clause: string, values: unknown[]): Promise<Folder[]> {
        const { rows } = await this.db.query<FolderRow>(
            `SELECT * FROM folders ${clause}`,
            values
        );
        return rows.map(toFolder);
    }

    async lockTree(ownerId: string | null): Promise<void> {
        await this.db.query(
            "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
            [ownerId === null ? "tree:public" : `tree:personal:${ownerId}`]
        );
    }

    async findById(id: string): Promise<Folder | null> {
        const [folder] = await this.select("WHERE id = $1", [id]);
        return folder ?? null;
    }

    listChildren(parentId: string): Promise<Folder[]> {
        return this.select(
            "WHERE parent_id = $1 AND deleted_at IS NULL ORDER BY name",
            [parentId]
        );
    }

    listTopLevel(ownerId: string): Promise<Folder[]> {
        return this.select(
            `WHERE owner_id = $1 AND parent_id IS NULL AND deleted_at IS NULL
             ORDER BY name`,
            [ownerId]
        );
    }

    async findSibling(
        ownerId: string | null,
        parentId: string | null,
        name: string
    ): Promise<Folder | null> {
        const [folder] = await this.select(
            `WHERE owner_id IS NOT DISTINCT FROM $1
             AND parent_id IS NOT DISTINCT FROM $2::uuid
             AND name = $3 AND deleted_at IS NULL`,
            [ownerId, parentId, name]
        );
        return folder ?? null;
    }

    async findSubtreeIds(id: string): Promise<string[]> {
        const { rows } = await this.db.query<{ id: string }>(
            `WITH RECURSIVE subtree AS (
                SELECT id FROM folders WHERE id = $1 AND deleted_at IS NULL
                UNION
                SELECT f.id FROM folders f JOIN subtree s ON f.parent_id = s.id
                WHERE f.deleted_at IS NULL
             ) SELECT id FROM subtree`,
            [id]
        );
        return rows.map((row) => row.id);
    }

    async findPath(id: string): Promise<Folder[]> {
        const { rows } = await this.db.query<FolderRow>(
            `WITH RECURSIVE path AS (
                SELECT f.*, 0 AS distance FROM folders f WHERE id = $1
                UNION ALL
                SELECT f.*, p.distance + 1
                FROM folders f JOIN path p ON f.id = p.parent_id
             ) SELECT * FROM path ORDER BY distance DESC`,
            [id]
        );
        return rows.map(toFolder);
    }

    async insert(folder: Folder): Promise<void> {
        await this.db.query(
            `INSERT INTO folders
                (id, scope, owner_id, parent_id, name, default_visibility,
                 default_user_ids, default_roles, created_at, updated_at, deleted_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
            [
                folder.id,
                folder.scope,
                folder.ownerId,
                folder.parentId,
                folder.name,
                folder.defaultAccess.visibility,
                folder.defaultAccess.userIds,
                folder.defaultAccess.roles,
                folder.createdAt,
                folder.updatedAt,
                folder.deletedAt,
            ]
        );
    }

    async update(folder: Folder): Promise<void> {
        await this.db.query(
            `UPDATE folders SET parent_id = $2, name = $3,
                default_visibility = $4, default_user_ids = $5,
                default_roles = $6, updated_at = $7, deleted_at = $8
             WHERE id = $1`,
            [
                folder.id,
                folder.parentId,
                folder.name,
                folder.defaultAccess.visibility,
                folder.defaultAccess.userIds,
                folder.defaultAccess.roles,
                folder.updatedAt,
                folder.deletedAt,
            ]
        );
    }

    async markDeleted(ids: readonly string[], now: Date): Promise<void> {
        await this.db.query(
            `UPDATE folders SET deleted_at = $2, updated_at = $2
             WHERE id = ANY($1::uuid[])`,
            [ids, now]
        );
    }

    async purgeDeletedBefore(date: Date): Promise<void> {
        // Each pass removes the leaves, which may turn their parents into leaves.
        let removed: number | null;
        do {
            ({ rowCount: removed } = await this.db.query(
                `DELETE FROM folders f WHERE f.deleted_at < $1
                 AND NOT EXISTS (SELECT 1 FROM images WHERE folder_id = f.id)
                 AND NOT EXISTS (SELECT 1 FROM folders WHERE parent_id = f.id)`,
                [date]
            ));
        } while (removed);
    }
}
