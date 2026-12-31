import type { Image } from "../entities/image.js";
import { forbidden } from "../errors.js";
import type { AccessRule } from "../value-objects/access-rule.js";
import type { Actor } from "../value-objects/actor.js";

export const CREATE_PERMISSION = "image.create";
export const MANAGEMENT_PERMISSION = "image.management";

const isAdmin = (actor: Actor) =>
    actor.isAdmin || actor.roles.includes("admin");

export const canCreate = (actor: Actor): boolean =>
    !actor.isTemporal &&
    (isAdmin(actor) || actor.permissions.includes(CREATE_PERMISSION));

export const canManage = (actor: Actor): boolean =>
    isAdmin(actor) || actor.permissions.includes(MANAGEMENT_PERMISSION);

export const isOwner = (actor: Actor | null, image: Image): boolean =>
    actor?.userId === image.ownerId;

/** Managers are deliberately absent: private means only for its owner. */
export function canViewContent(actor: Actor | null, image: Image): boolean {
    const { visibility, userIds, roles } = image.access;
    if (visibility === "public") return true;
    if (!actor) return false;
    if (isOwner(actor, image)) return true;
    return (
        visibility === "restricted" &&
        (userIds.includes(actor.userId) ||
            actor.roles.some((role) => roles.includes(role)))
    );
}

/** Owners and managers may rename, move, trash and restore. */
export const canEdit = (actor: Actor, image: Image): boolean =>
    isOwner(actor, image) || canManage(actor);

export const canViewMetadata = (actor: Actor | null, image: Image): boolean =>
    canViewContent(actor, image) || (actor !== null && canEdit(actor, image));

/**
 * A manager can only close an image. Opening it would be a way around not being
 * able to see private content.
 */
export function assertCanChangeAccess(
    actor: Actor,
    image: Image,
    next: AccessRule
): void {
    if (isOwner(actor, image)) return;
    if (canManage(actor) && next.visibility === "private") return;
    throw forbidden("Only its owner can choose who sees this image");
}
