import type { Folder } from "../entities/folder.js";
import type { Actor } from "../value-objects/actor.js";
import { canManage } from "./image-access.policy.js";

/** The public folder is browsable by any user; personal ones are not. */
export const canSeeFolder = (actor: Actor, folder: Folder): boolean =>
    folder.isPublic || folder.ownerId === actor.userId || canManage(actor);

/** Managers organise the public folder, but not other people's folders. */
export const canOrganiseFolder = (actor: Actor, folder: Folder): boolean =>
    folder.isPublic ? canManage(actor) : folder.ownerId === actor.userId;
