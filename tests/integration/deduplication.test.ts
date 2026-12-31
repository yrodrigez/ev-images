import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
    picture,
    startService,
    type ImageBody,
    type Service,
    type TestUser,
} from "./support/service.js";

let service: Service;
let ana: TestUser;
let luis: TestUser;
beforeAll(async () => {
    service = await startService();
    [ana, luis] = await Promise.all([service.creator(), service.creator()]);
});
afterAll(() => service.stop());

const deleteForever = async (as: TestUser, { id }: ImageBody) => {
    await service.request("DELETE", `/images/${id}`, { as });
    return service.request("DELETE", `/trash/${id}`, { as });
};

describe("the same content uploaded twice", () => {
    it("is stored once and removed with its last image", async () => {
        const content = await picture();
        const sha256 = createHash("sha256").update(content).digest("hex");
        const first = await service.upload(ana, content, {
            visibility: "public",
        });
        const second = await service.upload(luis, content);
        expect(second.id).not.toBe(first.id);
        expect(await service.files("blobs")).toEqual([sha256]);

        // Making one public does not expose the other.
        const get = (id: string) =>
            service.request("GET", `/public/images/${id}`);
        expect((await get(first.id)).status).toBe(200);
        expect((await get(second.id)).status).toBe(404);
        expect(await service.files("variants")).toHaveLength(1);

        expect((await deleteForever(ana, first)).status).toBe(204);
        expect(await service.files("blobs")).toEqual([sha256]);
        const content2 = await service.request(
            "GET",
            `/images/${second.id}/content`,
            { as: luis }
        );
        expect(Buffer.from(await content2.arrayBuffer())).toEqual(content);

        expect((await deleteForever(luis, second)).status).toBe(204);
        expect(await service.files("blobs")).toEqual([]);
        expect(await service.files("variants")).toEqual([]);
    });

    it("survives simultaneous uploads and deletions", async () => {
        const content = await picture();
        let previous = await service.upload(ana, content);
        for (let round = 0; round < 8; round++) {
            const [, ...uploaded] = await Promise.all([
                deleteForever(ana, previous),
                service.upload(ana, content),
                service.upload(ana, content),
                service.upload(ana, content),
            ]);
            for (const image of uploaded) {
                const response = await service.request(
                    "GET",
                    `/images/${image.id}/content`,
                    { as: ana }
                );
                expect(response.status).toBe(200);
                await response.arrayBuffer();
            }
            await Promise.all(
                uploaded.slice(1).map((image) => deleteForever(ana, image))
            );
            previous = uploaded[0]!;
        }
        await deleteForever(ana, previous);
        expect(await service.files("blobs")).toEqual([]);
    });
});
