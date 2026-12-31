import { assertAllowedIn, type Image } from "../../../domain/entities/image.js";
import { folderNotFound, forbidden } from "../../../domain/errors.js";
import {
    assertCanChangeAccess,
    isOwner,
} from "../../../domain/policies/image-access.policy.js";
import {
    isEmptyPatch,
    patchAccessRule,
    sameAccess,
    type AccessPatch,
} from "../../../domain/value-objects/access-rule.js";
import type { Actor } from "../../../domain/value-objects/actor.js";
import { parseName } from "../../../domain/value-objects/name.js";
import type { Clock, UnitOfWork } from "../../ports/index.js";
import { accepts, lockFolder } from "../../services/destination.js";
import { assertEditable } from "../../services/find-image.js";

export interface UpdateImageInput {
    actor: Actor;
    imageId: string;
    name?: string | undefined;
    /** Null moves the image to the top level of its owner's folders. */
    folderId?: string | null | undefined;
    access: AccessPatch;
}

export class UpdateImage {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly clock: Clock
    ) {}

    execute(input: UpdateImageInput): Promise<Image> {
        const { actor, imageId, folderId } = input;
        return this.unitOfWork.transaction(async (repositories) => {
            const now = this.clock.now();
            const destination = folderId
                ? await lockFolder(repositories, folderId)
                : null;
            const found = await repositories.images.findByIdForUpdate(imageId);
            assertEditable(found, actor, { trashed: false });

            let image: Image = found;
            let folder = image.folderId
                ? await repositories.folders.findById(image.folderId)
                : null;

            if (input.name !== undefined) {
                image = image.rename(parseName(input.name), now);
            }
            if (folderId !== undefined && folderId !== image.folderId) {
                if (destination && !accepts(destination, image.ownerId)) {
                    throw folderNotFound();
                }
                if (
                    destination?.isPublic &&
                    !folder?.isPublic &&
                    !isOwner(actor, image)
                ) {
                    throw forbidden("Only its owner can publish this image");
                }
                image = image.moveTo(folder, destination, now);
                folder = destination;
            }
            if (!isEmptyPatch(input.access)) {
                const access = patchAccessRule(image.access, input.access);
                assertAllowedIn(folder, access);
                if (!sameAccess(access, image.access)) {
                    assertCanChangeAccess(actor, image, access);
                }
                image = image.withAccess(access, now);
            }

            await repositories.images.update(image);
            return image;
        });
    }
}
