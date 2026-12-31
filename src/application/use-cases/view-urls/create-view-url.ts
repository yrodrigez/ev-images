import type { Actor } from "../../../domain/value-objects/actor.js";
import type { Clock, UnitOfWork, UrlSigner } from "../../ports/index.js";
import { findViewable } from "../../services/find-image.js";

export interface SignedView {
    imageId: string;
    version: number;
    expiresAt: Date;
    signature: string;
}

export class CreateViewUrl {
    constructor(
        private readonly unitOfWork: UnitOfWork,
        private readonly signer: UrlSigner,
        private readonly clock: Clock
    ) {}

    async execute(
        actor: Actor,
        imageId: string,
        ttlSeconds: number
    ): Promise<SignedView> {
        const image = await findViewable(
            this.unitOfWork.repositories.images,
            actor,
            imageId
        );
        const expires =
            Math.floor(this.clock.now().getTime() / 1000) + ttlSeconds;
        return {
            imageId,
            version: image.linkVersion,
            expiresAt: new Date(expires * 1000),
            signature: this.signer.sign("view", [
                imageId,
                image.linkVersion,
                expires,
            ]),
        };
    }
}
