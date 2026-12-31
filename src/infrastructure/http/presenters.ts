import type { Folder } from "../../domain/entities/folder.js";
import type { Image } from "../../domain/entities/image.js";
import { canEdit } from "../../domain/policies/image-access.policy.js";
import type { AccessRule } from "../../domain/value-objects/access-rule.js";
import type { Actor } from "../../domain/value-objects/actor.js";

const access = ({ visibility, userIds, roles }: AccessRule) => ({
    visibility,
    allowedUserIds: userIds,
    allowedRoles: roles,
});

export class Presenter {
    constructor(private readonly apiUrl: string) {}

    /** The details of who can see it are only for its owner and managers. */
    image(image: Image, actor?: Actor) {
        const { id, name, blob } = image;
        const isPublic =
            image.access.visibility === "public" && !image.deletedAt;
        return {
            id,
            name,
            visibility: image.access.visibility,
            mimeType: blob.mimeType,
            byteSize: blob.byteSize,
            width: blob.width,
            height: blob.height,
            isAnimated: blob.isAnimated,
            publicUrl: isPublic ? `${this.apiUrl}/public/images/${id}` : null,
            createdAt: image.createdAt,
            updatedAt: image.updatedAt,
            ...((!actor || canEdit(actor, image)) && {
                ...access(image.access),
                ownerId: image.ownerId,
                folderId: image.folderId,
                sha256: blob.sha256,
                deletedAt: image.deletedAt,
            }),
        };
    }

    folder(folder: Folder) {
        return {
            id: folder.id,
            name: folder.name,
            scope: folder.scope,
            parentId: folder.parentId,
            ownerId: folder.ownerId,
            defaultAccess: access(folder.defaultAccess),
            createdAt: folder.createdAt,
            updatedAt: folder.updatedAt,
        };
    }

    uploadUrl(upload: { id: string; expiresAt: Date; signature: string }) {
        return this.signed(`/uploads/${upload.id}`, upload);
    }

    viewUrl(view: {
        imageId: string;
        version: number;
        expiresAt: Date;
        signature: string;
    }) {
        return this.signed(`/signed/images/${view.imageId}`, view, {
            v: String(view.version),
        });
    }

    private signed(
        path: string,
        { expiresAt, signature }: { expiresAt: Date; signature: string },
        extra: Record<string, string> = {}
    ): string {
        const query = new URLSearchParams({
            exp: String(expiresAt.getTime() / 1000),
            ...extra,
            sig: signature,
        });
        return `${this.apiUrl}${path}?${query}`;
    }
}
