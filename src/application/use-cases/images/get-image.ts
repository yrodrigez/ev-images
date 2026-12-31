import type { Image } from "../../../domain/entities/image.js";
import type { Actor } from "../../../domain/value-objects/actor.js";
import type { UnitOfWork } from "../../ports/index.js";
import { findVisible } from "../../services/find-image.js";

export class GetImage {
    constructor(private readonly unitOfWork: UnitOfWork) {}

    execute(actor: Actor, id: string): Promise<Image> {
        return findVisible(this.unitOfWork.repositories.images, actor, id);
    }
}
