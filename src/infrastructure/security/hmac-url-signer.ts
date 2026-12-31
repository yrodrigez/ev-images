import { createHmac, timingSafeEqual } from "node:crypto";
import type {
    SignaturePurpose,
    UrlSigner,
} from "../../application/ports/index.js";

export class HmacUrlSigner implements UrlSigner {
    constructor(private readonly secret: string) {}

    sign(purpose: SignaturePurpose, parts: readonly (string | number)[]) {
        // The purpose is signed too: an upload signature is useless to view.
        return createHmac("sha256", this.secret)
            .update(JSON.stringify([purpose, ...parts]))
            .digest("base64url");
    }

    verify(
        purpose: SignaturePurpose,
        parts: readonly (string | number)[],
        signature: string
    ): boolean {
        const expected = Buffer.from(this.sign(purpose, parts));
        const received = Buffer.from(signature);
        return (
            expected.length === received.length &&
            timingSafeEqual(expected, received)
        );
    }
}
