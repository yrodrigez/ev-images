import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
    errorCode,
    picture,
    startService,
    type ImageBody,
    type Service,
    type TestUser,
} from "./support/service.js";

let service: Service;
let ana: TestUser;
let image: ImageBody;
beforeAll(async () => {
    service = await startService();
    ana = await service.creator();
    image = await service.upload(ana, await picture(1000, 500), {
        visibility: "public",
    });
});
afterAll(() => service.stop());

const get = (query = "", accept = "*/*", id = image.id) =>
    service.request("GET", `/public/images/${id}${query}`, {
        headers: { Accept: accept },
    });
const metadata = async (response: Response) =>
    sharp(Buffer.from(await response.arrayBuffer())).metadata();

describe("public images for next/image", () => {
    it.each([
        ["image/avif,image/webp,*/*", "image/avif", "heif"],
        ["image/webp,*/*", "image/webp", "webp"],
        ["*/*", "image/png", "png"],
    ])("for Accept: %s they are %s", async (accept, type, format) => {
        const response = await get("?w=256&q=75", accept);
        expect(response.status).toBe(200);
        expect(response.headers.get("Content-Type")).toBe(type);
        expect(response.headers.get("Vary")).toContain("Accept");
        expect(await metadata(response)).toMatchObject({
            format,
            width: 256,
            height: 128,
        });
    });

    it("are never enlarged", async () => {
        expect(await metadata(await get("?w=3840"))).toMatchObject({
            width: 1000,
        });
        expect(await metadata(await get())).toMatchObject({ width: 1000 });
    });

    it.each(["?w=257", "?w=abc", "?w=256&q=74"])(
        "reject sizes that are not listed: %s",
        async (query) => {
            expect((await get(query)).status).toBe(400);
        }
    );

    it("render a variant once for simultaneous requests", async () => {
        const fresh = await service.upload(ana, await picture(900, 500), {
            visibility: "public",
        });
        const before = (await service.files("variants")).length;
        const responses = await Promise.all(
            Array.from({ length: 10 }, () => get("?w=640", "*/*", fresh.id))
        );
        const bodies = await Promise.all(
            responses.map((response) => response.arrayBuffer())
        );
        expect(new Set(bodies.map((body) => body.byteLength)).size).toBe(1);
        expect(await service.files("variants")).toHaveLength(before + 1);
    });

    it("can be cached and revalidated", async () => {
        const first = await get("?w=64");
        await first.arrayBuffer();
        expect(first.headers.get("Cache-Control")).toBe("public, max-age=3600");
        const again = await service.request(
            "GET",
            `/public/images/${image.id}?w=64`,
            { headers: { "If-None-Match": first.headers.get("ETag")! } }
        );
        expect(again.status).toBe(304);
    });

    it("answer HEAD without a body", async () => {
        const response = await service.request(
            "HEAD",
            `/public/images/${image.id}?w=64`
        );
        expect(response.status).toBe(200);
        expect(Number(response.headers.get("Content-Length"))).toBeGreaterThan(
            0
        );
        expect(await response.text()).toBe("");
    });
});

describe("metadata of the photo", () => {
    it("is only in the original, and orientation is applied", async () => {
        const photo = await sharp(await picture(200, 100))
            .withExif({ IFD0: { Copyright: "secret place" } })
            .withMetadata({ orientation: 6 })
            .jpeg()
            .toBuffer();
        const uploaded = await service.upload(ana, photo, {
            visibility: "public",
        });
        expect(uploaded).toMatchObject({ width: 100, height: 200 });

        const delivered = await metadata(await get("", "*/*", uploaded.id));
        expect(delivered.exif).toBeUndefined();
        expect(delivered).toMatchObject({
            format: "jpeg",
            width: 100,
            height: 200,
        });

        const original = await service.request(
            "GET",
            `/images/${uploaded.id}/content`,
            { as: ana }
        );
        expect(Buffer.from(await original.arrayBuffer())).toEqual(photo);
        expect(original.headers.get("Cache-Control")).toBe("private, no-store");
    });
});

it("serves animations untouched", async () => {
    const frames = Buffer.alloc(20 * 40 * 3);
    frames.fill(255, 20 * 20 * 3);
    const gif = await sharp(frames, {
        raw: { width: 20, height: 40, channels: 3, pageHeight: 20 },
    })
        .gif({ loop: 0, delay: [100, 100] })
        .toBuffer();
    const uploaded = await service.upload(ana, gif, { visibility: "public" });
    expect(uploaded).toMatchObject({ width: 20, height: 20, isAnimated: true });
    const response = await get("?w=32", "image/avif", uploaded.id);
    expect(response.headers.get("Content-Type")).toBe("image/gif");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(gif);
});

describe("signed view URL", () => {
    const sign = async (as: TestUser, id: string, json?: unknown) => {
        const response = await service.request(
            "POST",
            `/images/${id}/view-urls`,
            { as, json }
        );
        expect(response.status).toBe(201);
        return ((await response.json()) as { url: string }).url;
    };
    const open = async (url: string) => {
        const response = await service.request("GET", url);
        return response.ok
            ? (await response.arrayBuffer(), response.status)
            : errorCode(response);
    };
    const officers = async () =>
        service.upload(ana, await picture(), {
            visibility: "restricted",
            allowedRoles: ["officer"],
        });

    it("shows a private image without a token until it expires", async () => {
        const { id } = await service.upload(ana, await picture());
        const url = await sign(ana, id);
        expect(await open(url)).toBe(200);
        expect(await open(`${url}&w=64`)).toBe(200);
        const now = service.clock.current;
        service.clock.current += 5 * 60_000 + 1000;
        expect(await open(url)).toBe("SIGNED_URL_EXPIRED");
        service.clock.current = now;
    });

    it("can be created by any viewer, for up to seven days", async () => {
        const { id } = await officers();
        const officer = await service.user({ custom_roles: ["officer"] });
        const week = 7 * 24 * 3600;
        const url = await sign(officer, id, { expiresInSeconds: week });
        expect(await open(url)).toBe(200);
        const longer = await service.request(
            "POST",
            `/images/${id}/view-urls`,
            { as: officer, json: { expiresInSeconds: week + 1 } }
        );
        expect(longer.status).toBe(400);
        const stranger = await service.request(
            "POST",
            `/images/${id}/view-urls`,
            { as: await service.user() }
        );
        expect(stranger.status).toBe(404);
    });

    it("does not work for another image or version", async () => {
        const [a, b] = [await officers(), await officers()];
        const url = await sign(ana, a.id);
        expect(await open(url.replace(a.id, b.id))).toBe("SIGNED_URL_INVALID");
        expect(await open(url.replace("v=1", "v=2"))).toBe(
            "SIGNED_URL_INVALID"
        );
    });

    it.each<[string, string, string, unknown]>([
        ["its owner revokes them", "DELETE", "/view-urls", undefined],
        ["the image goes to the trash", "DELETE", "", undefined],
        ["access changes", "PATCH", "", { allowedRoles: ["raider"] }],
    ])("stops working when %s", async (_name, method, suffix, json) => {
        const { id } = await officers();
        const url = await sign(ana, id);
        const response = await service.request(
            method,
            `/images/${id}${suffix}`,
            { as: ana, json }
        );
        expect(response.ok).toBe(true);
        expect(await open(url)).toBe("SIGNED_URL_INVALID");
    });
});
