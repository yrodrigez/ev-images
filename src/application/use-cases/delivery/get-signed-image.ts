import type { Clock, UnitOfWork, UrlSigner } from "../../ports/index.js";
import type {
    Delivery,
    ImageDelivery,
    VariantRequest,
} from "../../services/image-delivery.js";
import {
    assertSignedUrl,
    invalidSignedUrl,
} from "../../services/signed-url.js";

export interface SignedImageInput {
    imageId: string;
    version: number;
    expires: number;
    signature: string;
    variant: VariantRequest;
}

export class GetSignedImage {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly signer: UrlSigner,
        private readonly delivery: ImageDelivery,
        private readonly clock: Clock
    ) {}

    async execute(input: SignedImageInput): Promise<Delivery> {
        const { imageId, version, expires, signature } = input;
        assertSignedUrl(this.signer, this.clock.now(), {
            purpose: "view",
            parts: [imageId, version, expires],
            expires,
            signature,
        });
        const image =
            await this.unitOfWork.repositories.images.findById(imageId);
        if (!image || image.deletedAt || image.linkVersion !== version) {
            throw invalidSignedUrl();
        }
        return this.delivery.variant(image, input.variant);
    }
}
