import type { Image } from "../../../domain/entities/image.js";
import { folderNotFound, forbidden } from "../../../domain/errors.js";
import { canSeeFolder } from "../../../domain/policies/folder-access.policy.js";
import { canManage } from "../../../domain/policies/image-access.policy.js";
import type { Cursor } from "../../../domain/repositories/index.js";
import type { Actor } from "../../../domain/value-objects/actor.js";
import type { UnitOfWork } from "../../ports/index.js";
import { toPage, type Page } from "../../services/page.js";

export interface ListImagesInput {
    actor: Actor;
    /** Undefined: every folder. Null: the top level. */
    folderId?: string | null | undefined;
    ownerId?: string | undefined;
    after?: Cursor | undefined;
    limit: number;
}

export class ListImages {
    constructor(private readonly unitOfWork: UnitOfWork) {}

    async execute(input: ListImagesInput): Promise<Page<Image>> {
        const { actor, folderId, after, limit } = input;
        const { images, folders } = this.unitOfWork.repositories;
        const query = { trashed: false, after, limit: limit + 1 };

        if (folderId) {
            const folder = await folders.findById(folderId);
            if (!folder || folder.deletedAt || !canSeeFolder(actor, folder)) {
                throw folderNotFound();
            }
            return toPage(await images.list({ ...query, folderId }), limit);
        }

        const ownerId = input.ownerId ?? actor.userId;
        if (ownerId !== actor.userId && !canManage(actor)) {
            throw forbidden("You can only list your own images");
        }
        return toPage(
            await images.list({
                ...query,
                ownerId,
                ...(folderId === null && { folderId }),
            }),
            limit
        );
    }
}
