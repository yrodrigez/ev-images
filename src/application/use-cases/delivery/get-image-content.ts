import type { Actor } from "../../../domain/value-objects/actor.js";
import type { UnitOfWork } from "../../ports/index.js";
import { findViewable } from "../../services/find-image.js";
import type {
    Delivery,
    ImageDelivery,
    VariantRequest,
} from "../../services/image-delivery.js";

/** For identified users. Without a width, it returns the uploaded file as is. */
export class GetImageContent {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly delivery: ImageDelivery
    ) {}

    async execute(
        actor: Actor,
        id: string,
        request: VariantRequest
    ): Promise<Delivery> {
        const { images } = this.unitOfWork.repositories;
        const image = await findViewable(images, actor, id);
        return request.width === undefined
            ? this.delivery.original(image)
            : this.delivery.variant(image, request);
    }
}
