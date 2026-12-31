import type { AccessRule } from "../value-objects/access-rule.js";

/** Created by the first migration. */
export const PUBLIC_FOLDER_ID = "00000000-0000-4000-8000-000000000001";

export type FolderScope = "public" | "personal";

export interface FolderProps {
    readonly id: string;
    readonly scope: FolderScope;
    /** Null in the public scope, which belongs to the service. */
    readonly ownerId: string | null;
    readonly parentId: string | null;
    readonly name: string;
    readonly defaultAccess: AccessRule;
    readonly createdAt: Date;
    readonly updatedAt: Date;
    readonly deletedAt: Date | null;
}

export class Folder implements FolderProps {
    readonly id!: string;
    readonly scope!: FolderScope;
    readonly ownerId!: string | null;
    readonly parentId!: string | null;
    readonly name!: string;
    readonly defaultAccess!: AccessRule;
    readonly createdAt!: Date;
    readonly updatedAt!: Date;
    readonly deletedAt!: Date | null;

    constructor(props: FolderProps) {
        Object.assign(this, props);
    }

    get isPublic(): boolean {
        return this.scope === "public";
    }

    get isPublicRoot(): boolean {
        return this.id === PUBLIC_FOLDER_ID;
    }

    with(changes: Partial<FolderProps>, now: Date): Folder {
        return new Folder({ ...this, ...changes, updatedAt: now });
    }
}
