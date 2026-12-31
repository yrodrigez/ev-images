import type { Folder } from "../../domain/entities/folder.js";
import { folderNotFound } from "../../domain/errors.js";
import type { Repositories } from "../../domain/repositories/index.js";

/** Images go into the public folder or into a folder of their own owner. */
export const accepts = (folder: Folder, imageOwnerId: string): boolean =>
    folder.isPublic || folder.ownerId === imageOwnerId;

/**
 * Finds a folder and keeps its tree still until the transaction ends, so that
 * it cannot be deleted while something is being placed in it. Lock trees before
 * images: deleting a folder does it in that order.
 */
export async function lockFolder(
    { folders }: Repositories,
    id: string
): Promise<Folder> {
    const found = await folders.findById(id);
    if (!found) throw folderNotFound();
    await folders.lockTree(found.ownerId);
    const folder = await folders.findById(id);
    if (!folder || folder.deletedAt) throw folderNotFound();
    return folder;
}
