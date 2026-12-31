import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
    errorCode,
    picture,
    startService,
    type Service,
    type TestUser,
} from "./support/service.js";

let service: Service;
let ana: TestUser;
beforeAll(async () => {
    service = await startService({ MAX_UPLOAD_BYTES: "50000" });
    ana = await service.creator();
});
afterAll(() => service.stop());

const requestUpload = async (byteSize: number, as = ana) => {
    const response = await service.request("POST", "/uploads", {
        as,
        json: { name: "logo.png", byteSize },
    });
    return ((await response.json()) as { uploadUrl: string }).uploadUrl;
};

describe("signed upload URL", () => {
    it("receives an image without a token and creates it privately", async () => {
        const content = await picture(120, 80);
        const url = await requestUpload(content.length);
        const response = await service.request("PUT", url, { body: content });

        expect(response.status).toBe(201);
        expect(await response.json()).toMatchObject({
            name: "logo.png",
            visibility: "private",
            mimeType: "image/png",
            width: 120,
            height: 80,
            ownerId: ana.userId,
            folderId: null,
        });
    });

    it("works only once", async () => {
        const content = await picture();
        const url = await requestUpload(content.length);
        await service.request("PUT", url, { body: content });
        const again = await service.request("PUT", url, { body: content });
        expect(again.status).toBe(409);
        expect(await errorCode(again)).toBe("UPLOAD_ALREADY_USED");
    });

    it("can be tried again after a failure", async () => {
        const content = await picture();
        const url = await requestUpload(content.length);
        const broken = await service.request("PUT", url, {
            body: Buffer.alloc(content.length),
        });
        expect(broken.status).toBe(415);
        const retry = await service.request("PUT", url, { body: content });
        expect(retry.status).toBe(201);
    });

    it("expires", async () => {
        const content = await picture();
        const url = await requestUpload(content.length);
        const before = service.clock.current;
        service.clock.current += 601_000;
        const response = await service.request("PUT", url, { body: content });
        service.clock.current = before;
        expect(response.status).toBe(403);
        expect(await errorCode(response)).toBe("SIGNED_URL_EXPIRED");
    });

    it("cannot be altered", async () => {
        const content = await picture();
        const url = new URL(await requestUpload(content.length));
        url.searchParams.set(
            "exp",
            String(Number(url.searchParams.get("exp")) + 9999)
        );
        const response = await service.request("PUT", url.href, {
            body: content,
        });
        expect(response.status).toBe(403);
        expect(await errorCode(response)).toBe("SIGNED_URL_INVALID");
    });

    it("rejects content of a different size than declared", async () => {
        const content = await picture();
        const larger = await service.request(
            "PUT",
            await requestUpload(content.length - 1),
            { body: content }
        );
        expect(larger.status).toBe(413);
        const smaller = await service.request(
            "PUT",
            await requestUpload(content.length + 1),
            { body: content }
        );
        expect(smaller.status).toBe(400);
    });
});

describe("what can be uploaded", () => {
    const send = async (content: Buffer) =>
        service.request("PUT", await requestUpload(content.length), {
            body: content,
        });

    it("rejects files that are not images, whatever their name", async () => {
        expect((await send(Buffer.from("not an image"))).status).toBe(415);
        const svg =
            '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>';
        expect((await send(Buffer.from(svg))).status).toBe(415);
    });

    it("rejects truncated images", async () => {
        const noise = await sharp(Buffer.alloc(90 * 90 * 3, "random data"), {
            raw: { width: 90, height: 90, channels: 3 },
        })
            .jpeg()
            .toBuffer();
        expect((await send(noise)).status).toBe(201);
        const cut = noise.subarray(0, noise.length / 2);
        expect((await send(Buffer.from(cut))).status).toBe(415);
    });

    it.each(["jpeg", "webp", "avif", "gif"] as const)(
        "accepts %s",
        async (format) => {
            const content = await sharp(await picture())
                .toFormat(format)
                .toBuffer();
            const response = await send(content);
            expect(await response.json()).toMatchObject({
                mimeType: `image/${format}`,
            });
        }
    );

    it("rejects sizes over the limit before sending anything", async () => {
        const response = await service.request("POST", "/uploads", {
            as: ana,
            json: { name: "big.png", byteSize: 50_001 },
        });
        expect(response.status).toBe(413);
    });

    it("leaves no temporary files behind", async () => {
        expect(await service.files("tmp")).toEqual([]);
    });
});

describe("who can upload", () => {
    it.each([
        ["without image.create", {}],
        [
            "with a temporary account",
            { permissions: ["image.create"], isTemporal: true },
        ],
    ])("nobody %s", async (_name, claims) => {
        const response = await service.request("POST", "/uploads", {
            as: await service.user(claims),
            json: { name: "a.png", byteSize: 10 },
        });
        expect(response.status).toBe(403);
    });

    it("nobody into the folder of someone else", async () => {
        const { id } = await service.folder(ana, { name: "ana only" });
        const response = await service.request("POST", "/uploads", {
            as: await service.creator({ isAdmin: true }),
            json: { name: "a.png", byteSize: 10, folderId: id },
        });
        expect(response.status).toBe(404);
    });
});
