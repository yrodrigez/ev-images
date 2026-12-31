import type { AccessRule } from "../../../src/domain/value-objects/access-rule.js";
import { PRIVATE_ACCESS } from "../../../src/domain/value-objects/access-rule.js";
import type { Actor } from "../../../src/domain/value-objects/actor.js";
import { Folder } from "../../../src/domain/entities/folder.js";
import { Image } from "../../../src/domain/entities/image.js";

const now = new Date("2026-01-01T00:00:00Z");

export const actor = (overrides: Partial<Actor> = {}): Actor => ({
    userId: "someone",
    roles: [],
    permissions: [],
    isAdmin: false,
    isTemporal: false,
    ...overrides,
});

export const image = (access: AccessRule = PRIVATE_ACCESS): Image =>
    new Image({
        id: "11111111-1111-4111-8111-111111111111",
        ownerId: "owner",
        folderId: null,
        name: "logo.png",
        access,
        linkVersion: 1,
        blob: {
            sha256: "a".repeat(64),
            mimeType: "image/png",
            byteSize: 10,
            width: 1,
            height: 1,
            isAnimated: false,
        },
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
    });

export const personalFolder = (
    defaultAccess: AccessRule = PRIVATE_ACCESS,
    ownerId = "owner"
): Folder =>
    new Folder({
        id: "22222222-2222-4222-8222-222222222222",
        scope: "personal",
        ownerId,
        parentId: null,
        name: "drafts",
        defaultAccess,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
    });

export const publicFolder = (): Folder =>
    new Folder({
        id: "00000000-0000-4000-8000-000000000001",
        scope: "public",
        ownerId: null,
        parentId: null,
        name: "public",
        defaultAccess: { visibility: "public", userIds: [], roles: [] },
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
    });
