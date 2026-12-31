import { forbidden } from "../../../domain/errors.js";
import { isOwner } from "../../../domain/policies/image-access.policy.js";
import type { Actor } from "../../../domain/value-objects/actor.js";
import type { Clock, UnitOfWork } from "../../ports/index.js";
import { assertEditable } from "../../services/find-image.js";

export class RevokeViewUrls {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly clock: Clock
    ) {}

    execute(actor: Actor, imageId: string): Promise<void> {
        return this.unitOfWork.transaction(async ({ images }) => {
            const image = await images.findByIdForUpdate(imageId);
            assertEditable(image, actor, { trashed: false });
            if (!isOwner(actor, image)) {
                throw forbidden("Only its owner can revoke these URLs");
            }
            await images.update(image.revokeLinks(this.clock.now()));
        });
    }
}
