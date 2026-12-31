import type { Folder } from "../../domain/entities/folder.js";
import {
    conflict,
    folderNotFound,
    forbidden,
    invalid,
} from "../../domain/errors.js";
import {
    canOrganiseFolder,
    canSeeFolder,
} from "../../domain/policies/folder-access.policy.js";
import type { FolderRepository } from "../../domain/repositories/index.js";
import type { AccessRule } from "../../domain/value-objects/access-rule.js";
import type { Actor } from "../../domain/value-objects/actor.js";
import { parseName } from "../../domain/value-objects/name.js";

export function parseFolderName(raw: string, parentId: string | null): string {
    const name = parseName(raw);
    if (parentId === null && name.toLowerCase() === "public") {
        throw invalid('"public" is reserved for the public folder');
    }
    return name;
}

export function assertDefaultAccessAllowed(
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

export async function assertNameAvailable(
    folders: FolderRepository,
    folder: Folder
): Promise<void> {
    const sibling = await folders.findSibling(
        folder.ownerId,
        folder.parentId,
        folder.name
    );
    if (sibling && sibling.id !== folder.id) {
        throw conflict(
            "There is already a folder with this name here",
            "FOLDER_NAME_TAKEN"
        );
    }
}

export function assertCanOrganise(actor: Actor, folder: Folder): void {
    if (!canOrganiseFolder(actor, folder)) {
        throw canSeeFolder(actor, folder)
            ? forbidden("You cannot change this folder")
            : folderNotFound();
    }
    if (folder.isPublicRoot) {
        throw forbidden("The public folder cannot be changed");
    }
}
