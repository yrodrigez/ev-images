import { conflict } from "../errors.js";
import {
    PRIVATE_ACCESS,
    PUBLIC_ACCESS,
    sameAccess,
    type AccessRule,
} from "../value-objects/access-rule.js";
import type { Blob } from "./blob.js";
import type { Folder } from "./folder.js";

export interface ImageProps {
    readonly id: string;
    readonly ownerId: string;
    /** Null means the top level of the owner's personal folders. */
    readonly folderId: string | null;
    readonly name: string;
    readonly access: AccessRule;
    /** Part of every signed view URL: raising it revokes the existing ones. */
    readonly linkVersion: number;
    readonly blob: Blob;
    readonly createdAt: Date;
    readonly updatedAt: Date;
    readonly deletedAt: Date | null;
}

export function assertAllowedIn(
    folder: Folder | null,
    access: AccessRule
): void {
    if (folder?.isPublic && access.visibility !== "public") {
        throw conflict(
            "Everything in the public folder is public",
            "PUBLIC_FOLDER_VISIBILITY"
        );
    }
}

export function accessForUpload(
    folder: Folder | null,
    requested: AccessRule | undefined
): AccessRule {
    const access = requested ?? folder?.defaultAccess ?? PRIVATE_ACCESS;
    assertAllowedIn(folder, access);
    return access;
}

export class Image implements ImageProps {
    readonly id!: string;
    readonly ownerId!: string;
    readonly folderId!: string | null;
    readonly name!: string;
    readonly access!: AccessRule;
    readonly linkVersion!: number;
    readonly blob!: Blob;
    readonly createdAt!: Date;
    readonly updatedAt!: Date;
    readonly deletedAt!: Date | null;

    constructor(props: ImageProps) {
        Object.assign(this, props);
    }

    private with(changes: Partial<ImageProps>, now: Date): Image {
        return new Image({ ...this, ...changes, updatedAt: now });
    }

    rename(name: string, now: Date): Image {
        return this.with({ name }, now);
    }

    withAccess(access: AccessRule, now: Date): Image {
        if (sameAccess(this.access, access)) return this;
        return this.with({ access, linkVersion: this.linkVersion + 1 }, now);
    }

    moveTo(from: Folder | null, to: Folder | null, now: Date): Image {
        const moved = this.with({ folderId: to?.id ?? null }, now);
        if (to?.isPublic) return moved.withAccess(PUBLIC_ACCESS, now);
        if (from?.isPublic) {
            return moved.withAccess(to?.defaultAccess ?? PRIVATE_ACCESS, now);
        }
        return moved;
    }

    revokeLinks(now: Date): Image {
        return this.with({ linkVersion: this.linkVersion + 1 }, now);
    }

    trash(now: Date): Image {
        return this.revokeLinks(now).with({ deletedAt: now }, now);
    }

    restoreTo(folder: Folder | null, now: Date): Image {
        return this.with(
            { deletedAt: null, folderId: folder?.id ?? null },
            now
        );
    }
}
