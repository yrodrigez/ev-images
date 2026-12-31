import {
    PUBLIC_FOLDER_ID,
    type Folder,
} from "../../../domain/entities/folder.js";
import { folderNotFound, forbidden } from "../../../domain/errors.js";
import { canSeeFolder } from "../../../domain/policies/folder-access.policy.js";
import { canManage } from "../../../domain/policies/image-access.policy.js";
import type { Actor } from "../../../domain/value-objects/actor.js";
import type { UnitOfWork } from "../../ports/index.js";

export interface ListFoldersInput {
    actor: Actor;
    parentId: string | null;
    ownerId?: string | undefined;
}

export class ListFolders {
    constructor(private readonly unitOfWork: UnitOfWork) {}

    /** The top level holds the public folder and the user's own ones. */
    async execute(input: ListFoldersInput): Promise<Folder[]> {
        const { actor, parentId } = input;
        const { folders } = this.unitOfWork.repositories;
        if (parentId) {
            const parent = await folders.findById(parentId);
            if (!parent || parent.deletedAt || !canSeeFolder(actor, parent)) {
                throw folderNotFound();
            }
            return folders.listChildren(parentId);
        }
        const ownerId = input.ownerId ?? actor.userId;
        if (ownerId !== actor.userId && !canManage(actor)) {
            throw forbidden("You can only list your own folders");
        }
        const [publicFolder, personal] = await Promise.all([
            folders.findById(PUBLIC_FOLDER_ID),
            folders.listTopLevel(ownerId),
        ]);
        return publicFolder ? [publicFolder, ...personal] : personal;
    }
}
