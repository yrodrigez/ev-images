import { randomUUID } from "node:crypto";
import { Folder } from "../../../domain/entities/folder.js";
import { folderNotFound, forbidden } from "../../../domain/errors.js";
import {
    canOrganiseFolder,
    canSeeFolder,
} from "../../../domain/policies/folder-access.policy.js";
import { canCreate } from "../../../domain/policies/image-access.policy.js";
import {
    patchAccessRule,
    PRIVATE_ACCESS,
    type AccessPatch,
} from "../../../domain/value-objects/access-rule.js";
import type { Actor } from "../../../domain/value-objects/actor.js";
import type { Clock, UnitOfWork } from "../../ports/index.js";
import { lockFolder } from "../../services/destination.js";
import {
    assertDefaultAccessAllowed,
    assertNameAvailable,
    parseFolderName,
} from "../../services/folder-rules.js";

export interface CreateFolderInput {
    actor: Actor;
    name: string;
    parentId: string | null;
    defaultAccess: AccessPatch;
}

export class CreateFolder {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly clock: Clock
    ) {}

    execute(input: CreateFolderInput): Promise<Folder> {
        const { actor, parentId } = input;
        return this.unitOfWork.transaction(async (repositories) => {
            const { folders } = repositories;
            const parent = parentId
                ? await lockFolder(repositories, parentId)
                : null;
            if (parent && !canOrganiseFolder(actor, parent)) {
                throw canSeeFolder(actor, parent)
                    ? forbidden("You cannot create folders here")
                    : folderNotFound();
            }
            if (!parent?.isPublic && !canCreate(actor)) {
                throw forbidden("You are not allowed to create folders");
            }
            if (!parent) await folders.lockTree(actor.userId);

            const defaultAccess = patchAccessRule(
                parent?.defaultAccess ?? PRIVATE_ACCESS,
                input.defaultAccess
            );
            assertDefaultAccessAllowed(parent, defaultAccess);

            const now = this.clock.now();
            const folder = new Folder({
                id: randomUUID(),
                scope: parent?.scope ?? "personal",
                ownerId: parent ? parent.ownerId : actor.userId,
                parentId,
                name: parseFolderName(input.name, parentId),
                defaultAccess,
                createdAt: now,
                updatedAt: now,
                deletedAt: null,
            });
            await assertNameAvailable(folders, folder);
            await folders.insert(folder);
            return folder;
        });
    }
}
