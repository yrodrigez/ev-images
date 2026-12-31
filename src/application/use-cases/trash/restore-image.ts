import {
    PUBLIC_FOLDER_ID,
    type Folder,
} from "../../../domain/entities/folder.js";
import type { Image } from "../../../domain/entities/image.js";
import { imageNotFound } from "../../../domain/errors.js";
import { canManage } from "../../../domain/policies/image-access.policy.js";
import type { FolderRepository } from "../../../domain/repositories/index.js";
import type { Actor } from "../../../domain/value-objects/actor.js";
import type { Clock, UnitOfWork } from "../../ports/index.js";
import { assertEditable } from "../../services/find-image.js";

export class RestoreImage {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly clock: Clock
    ) {}

    execute(actor: Actor, id: string): Promise<Image> {
        return this.unitOfWork.transaction(async ({ images, folders }) => {
            const now = this.clock.now();
            const found = await images.findById(id);
            if (!found) throw imageNotFound();
            const folder =
                found.folderId && (await folders.findById(found.folderId));
            if (folder) await folders.lockTree(folder.ownerId);

            const image = await images.findByIdForUpdate(id);
            assertEditable(image, actor, { trashed: true });
            const destination = image.folderId
                ? await this.recoverFolder(folders, actor, image.folderId, now)
                : null;
            const restored = image.restoreTo(destination, now);
            await images.update(restored);
            return restored;
        });
    }

    /** Brings back the folder and its parents, reusing any that were recreated. */
    private async recoverFolder(
        folders: FolderRepository,
        actor: Actor,
        folderId: string,
        now: Date
    ): Promise<Folder | null> {
        let parent: Folder | null = null;
        for (const folder of await folders.findPath(folderId)) {
            if (!folder.deletedAt) {
                parent = folder;
                continue;
            }
            // Only managers decide which public subfolders exist.
            if (folder.isPublic && !canManage(actor)) {
                return folders.findById(PUBLIC_FOLDER_ID);
            }
            const parentId: string | null = parent?.id ?? null;
            const recreated = await folders.findSibling(
                folder.ownerId,
                parentId,
                folder.name
            );
            if (recreated) {
                parent = recreated;
                continue;
            }
            parent = folder.with({ parentId, deletedAt: null }, now);
            await folders.update(parent);
        }
        return parent;
    }
}
