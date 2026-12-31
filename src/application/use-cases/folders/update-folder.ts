import type { Folder } from "../../../domain/entities/folder.js";
import { conflict, folderNotFound } from "../../../domain/errors.js";
import { canSeeFolder } from "../../../domain/policies/folder-access.policy.js";
import type { FolderRepository } from "../../../domain/repositories/index.js";
import {
    patchAccessRule,
    type AccessPatch,
} from "../../../domain/value-objects/access-rule.js";
import type { Actor } from "../../../domain/value-objects/actor.js";
import type { Clock, UnitOfWork } from "../../ports/index.js";
import { lockFolder } from "../../services/destination.js";
import {
    assertCanOrganise,
    assertDefaultAccessAllowed,
    assertNameAvailable,
    parseFolderName,
} from "../../services/folder-rules.js";

export interface UpdateFolderInput {
    actor: Actor;
    folderId: string;
    name?: string | undefined;
    parentId?: string | null | undefined;
    defaultAccess: AccessPatch;
}

export class UpdateFolder {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly clock: Clock
    ) {}

    execute(input: UpdateFolderInput): Promise<Folder> {
        const { actor, folderId } = input;
        return this.unitOfWork.transaction(async (repositories) => {
            const { folders } = repositories;
            const folder = await lockFolder(repositories, folderId);
            assertCanOrganise(actor, folder);

            const parentId =
                input.parentId === undefined ? folder.parentId : input.parentId;
            if (parentId !== folder.parentId) {
                await assertCanMove(folders, actor, folder, parentId);
            }
            const defaultAccess = patchAccessRule(
                folder.defaultAccess,
                input.defaultAccess
            );
            assertDefaultAccessAllowed(folder, defaultAccess);

            const updated = folder.with(
                {
                    parentId,
                    name: parseFolderName(input.name ?? folder.name, parentId),
                    defaultAccess,
                },
                this.clock.now()
            );
            await assertNameAvailable(folders, updated);
            await folders.update(updated);
            return updated;
        });
    }
}

/** Within one tree only, so the lock already held covers the destination. */
async function assertCanMove(
    folders: FolderRepository,
    actor: Actor,
    folder: Folder,
    parentId: string | null
): Promise<void> {
    const parent = parentId ? await folders.findById(parentId) : null;
    if (parentId && (!parent || parent.deletedAt)) throw folderNotFound();
    if (parent && !canSeeFolder(actor, parent)) throw folderNotFound();
    if (
        (parent?.scope ?? "personal") !== folder.scope ||
        (parent && parent.ownerId !== folder.ownerId)
    ) {
        throw conflict(
            "Folders cannot move between the public and personal areas",
            "FOLDER_SCOPE"
        );
    }
    if (
        parentId &&
        (await folders.findSubtreeIds(folder.id)).includes(parentId)
    ) {
        throw conflict("A folder cannot be moved into itself", "FOLDER_CYCLE");
    }
}
