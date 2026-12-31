import { imageNotFound } from "../../../domain/errors.js";
import type { Actor } from "../../../domain/value-objects/actor.js";
import type { UnitOfWork } from "../../ports/index.js";
import { assertEditable } from "../../services/find-image.js";
import type { ImagePurger } from "../../services/image-purger.js";

export class DeleteForever {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly purger: ImagePurger
    ) {}

    async execute(actor: Actor, id: string): Promise<void> {
        const image = await this.unitOfWork.repositories.images.findById(id);
        assertEditable(image, actor, { trashed: true });
        if (!(await this.purger.purge(image))) throw imageNotFound();
    }
}
