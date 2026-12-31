import type { Actor } from "../../../domain/value-objects/actor.js";
import type { Clock, UnitOfWork } from "../../ports/index.js";
import { assertEditable } from "../../services/find-image.js";

export class TrashImage {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly clock: Clock
    ) {}

    execute(actor: Actor, id: string): Promise<void> {
        return this.unitOfWork.transaction(async ({ images }) => {
            const image = await images.findByIdForUpdate(id);
            assertEditable(image, actor, { trashed: false });
            await images.update(image.trash(this.clock.now()));
        });
    }
}
