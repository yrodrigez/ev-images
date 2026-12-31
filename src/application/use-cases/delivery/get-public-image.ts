import { imageNotFound } from "../../../domain/errors.js";
import type { UnitOfWork } from "../../ports/index.js";
import type {
    Delivery,
    ImageDelivery,
    VariantRequest,
} from "../../services/image-delivery.js";

export class GetPublicImage {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly delivery: ImageDelivery
    ) {}

    async execute(id: string, request: VariantRequest): Promise<Delivery> {
        const image = await this.unitOfWork.repositories.images.findById(id);
        if (!image || image.deletedAt || image.access.visibility !== "public") {
            throw imageNotFound();
        }
        return this.delivery.variant(image, request);
    }
}
