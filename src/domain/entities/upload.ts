import type { AccessRule } from "../value-objects/access-rule.js";

/** Permission to send the content of one image, granted before receiving it. */
export interface Upload {
    readonly id: string;
    readonly ownerId: string;
    readonly folderId: string | null;
    readonly name: string;
    readonly byteSize: number;
    /** Null when the folder's default applies. */
    readonly requestedAccess: AccessRule | null;
    readonly expiresAt: Date;
    readonly createdAt: Date;
}
