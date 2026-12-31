import { forbidden } from "../../domain/errors.js";
import type { SignaturePurpose, UrlSigner } from "../ports/index.js";

export const invalidSignedUrl = () =>
    forbidden("This URL is not valid", "SIGNED_URL_INVALID");

/** Throws unless the URL was issued by this service and is still alive. */
export function assertSignedUrl(
    signer: UrlSigner,
    now: Date,
    url: {
        purpose: SignaturePurpose;
        parts: readonly (string | number)[];
        expires: number;
        signature: string;
    }
): void {
    if (!signer.verify(url.purpose, url.parts, url.signature)) {
        throw invalidSignedUrl();
    }
    if (url.expires * 1000 <= now.getTime()) {
        throw forbidden("This URL has expired", "SIGNED_URL_EXPIRED");
    }
}
