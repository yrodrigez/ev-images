import type { Image } from "../../domain/entities/image.js";
import { forbidden, imageNotFound } from "../../domain/errors.js";
import {
    canEdit,
    canViewContent,
    canViewMetadata,
} from "../../domain/policies/image-access.policy.js";
import type { ImageRepository } from "../../domain/repositories/index.js";
import type { Actor } from "../../domain/value-objects/actor.js";

/*
 * Images that somebody may not know about are reported as missing. "Forbidden"
 * is only for those who already see that the image exists.
 */

export async function findVisible(
    images: ImageRepository,
    actor: Actor | null,
    id: string
): Promise<Image> {
    const image = await images.findById(id);
    if (!image || image.deletedAt || !canViewMetadata(actor, image)) {
        throw imageNotFound();
    }
    return image;
}

export async function findViewable(
    images: ImageRepository,
    actor: Actor | null,
    id: string
): Promise<Image> {
    const image = await findVisible(images, actor, id);
    if (!canViewContent(actor, image)) {
        throw forbidden("Only its owner can see this image");
    }
    return image;
}

export function assertEditable(
    image: Image | null,
    actor: Actor,
    { trashed }: { trashed: boolean }
): asserts image is Image {
    if (!image || (image.deletedAt !== null) !== trashed) throw imageNotFound();
    if (canEdit(actor, image)) return;
    if (!trashed && canViewMetadata(actor, image)) {
        throw forbidden("Only its owner can change this image");
    }
    throw imageNotFound();
}
