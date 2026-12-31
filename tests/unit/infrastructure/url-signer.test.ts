import { expect, it } from "vitest";
import { HmacUrlSigner } from "../../../src/infrastructure/security/hmac-url-signer.js";

const signer = new HmacUrlSigner("secret-a");
const signature = signer.sign("upload", ["id", 1]);

it("accepts its own signature", () => {
    expect(signer.verify("upload", ["id", 1], signature)).toBe(true);
});
it.each([
    ["another purpose", signer.verify("view", ["id", 1], signature)],
    ["other values", signer.verify("upload", ["id", 2], signature)],
    ["values split differently", signer.verify("upload", ["id1"], signature)],
    ["an empty signature", signer.verify("upload", ["id", 1], "")],
    [
        "another secret",
        new HmacUrlSigner("secret-b").verify("upload", ["id", 1], signature),
    ],
])("rejects it for %s", (_name, accepted) => {
    expect(accepted).toBe(false);
});
