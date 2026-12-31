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
let manager: TestUser;
let stranger: TestUser;
beforeAll(async () => {
    service = await startService();
    [ana, manager, stranger] = await Promise.all([
        service.creator(),
        service.manager(),
        service.creator(),
    ]);
});
afterAll(() => service.stop());

const patch = (as: TestUser, { id }: ImageBody, json: unknown) =>
    service.request("PATCH", `/images/${id}`, { as, json });
const content = async (as: TestUser, { id }: ImageBody) => {
    const response = await service.request("GET", `/images/${id}/content`, {
        as,
    });
    await response.arrayBuffer();
    return response.status;
};
const anonymous = async ({ id }: ImageBody) => {
    const response = await service.request("GET", `/public/images/${id}`);
    await response.arrayBuffer();
    return response.status;
};

describe("who sees an image", () => {
    it("restricted: listed users and roles", async () => {
        const friend = await service.user();
        const officer = await service.user({ custom_roles: ["officer"] });
        const image = await service.upload(ana, await picture(), {
            visibility: "restricted",
            allowedUserIds: [friend.userId],
            allowedRoles: ["officer"],
        });
        expect(await content(ana, image)).toBe(200);
        expect(await content(friend, image)).toBe(200);
        expect(await content(officer, image)).toBe(200);
        expect(await content(stranger, image)).toBe(404);
        expect(await anonymous(image)).toBe(404);

        // Viewers do not learn who else can see it.
        const response = await service.request("GET", `/images/${image.id}`, {
            as: friend,
        });
        const body = await response.json();
        expect(body).toMatchObject({ id: image.id });
        expect(body).not.toHaveProperty("allowedUserIds");
        expect(body).not.toHaveProperty("ownerId");
    });

    it("private: only its owner, while managers see its metadata", async () => {
        const image = await service.upload(ana, await picture());
        expect(await content(ana, image)).toBe(200);
        expect(await content(manager, image)).toBe(403);
        const metadata = await service.request("GET", `/images/${image.id}`, {
            as: manager,
        });
        expect(metadata.status).toBe(200);
    });
});

describe("moving", () => {
    it("into public publishes and out of it closes", async () => {
        const image = await service.upload(ana, await picture());
        await patch(ana, image, { folderId: "public" });
        expect(await anonymous(image)).toBe(200);
        const moved = await patch(ana, image, { folderId: null });
        expect(await moved.json()).toMatchObject({
            visibility: "private",
            folderId: null,
        });
        expect(await anonymous(image)).toBe(404);
    });

    it("can set the visibility at the same time", async () => {
        const image = await service.upload(ana, await picture(), {
            folderId: "public",
        });
        const response = await patch(ana, image, {
            folderId: null,
            visibility: "restricted",
            allowedRoles: ["officer"],
        });
        expect(await response.json()).toMatchObject({
            visibility: "restricted",
        });
    });

    it("into the folder of someone else is impossible", async () => {
        const theirs = await service.folder(stranger, { name: "theirs" });
        const image = await service.upload(ana, await picture());
        const response = await patch(ana, image, { folderId: theirs.id });
        expect(response.status).toBe(404);
    });
});

describe("managers and the images of others", () => {
    it("rename and close them", async () => {
        const image = await service.upload(ana, await picture(), {
            visibility: "public",
        });
        const response = await patch(manager, image, {
            name: "renamed.png",
            visibility: "private",
        });
        expect(await response.json()).toMatchObject({
            name: "renamed.png",
            visibility: "private",
        });
    });

    it("cannot open them in any way", async () => {
        const image = await service.upload(ana, await picture());
        for (const change of [
            { visibility: "public" },
            { visibility: "restricted", allowedUserIds: [manager.userId] },
            { folderId: "public" },
        ]) {
            const response = await patch(manager, image, change);
            expect(response.status, JSON.stringify(change)).toBe(403);
        }
        const url = await service.request(
            "POST",
            `/images/${image.id}/view-urls`,
            { as: manager }
        );
        expect(url.status).toBe(403);
        expect(await anonymous(image)).toBe(404);
    });
});

it("strangers can neither change nor delete an image", async () => {
    const hidden = await service.upload(ana, await picture());
    expect((await patch(stranger, hidden, { name: "x" })).status).toBe(404);
    const visible = await service.upload(ana, await picture(), {
        visibility: "public",
    });
    expect((await patch(stranger, visible, { name: "x" })).status).toBe(403);
    const deleted = await service.request("DELETE", `/images/${visible.id}`, {
        as: stranger,
    });
    expect(deleted.status).toBe(403);
});

describe("listing", () => {
    it("goes through every image in pages, newest first", async () => {
        const as = await service.creator();
        const uploaded: string[] = [];
        // Several share the same instant, which must not lose or repeat any.
        for (let i = 0; i < 5; i++) {
            if (i % 2 === 0) service.clock.current += 1000;
            uploaded.push((await service.upload(as, await picture())).id);
        }
        const seen: string[] = [];
        let cursor: string | null = "";
        while (cursor !== null) {
            const response = await service.request(
                "GET",
                `/images?limit=2${cursor && `&cursor=${cursor}`}`,
                { as }
            );
            const page = (await response.json()) as {
                images: ImageBody[];
                nextCursor: string | null;
            };
            seen.push(...page.images.map(({ id }) => id));
            cursor = page.nextCursor;
        }
        expect(seen).toHaveLength(5);
        expect([...seen].sort()).toEqual([...uploaded].sort());
        expect(seen.at(-1) === uploaded[0] || seen.at(-1) === uploaded[1]).toBe(
            true
        );
    });

    it("filters by folder, and by owner for managers", async () => {
        const as = await service.creator();
        const folder = await service.folder(as, { name: "f" });
        const inside = await service.upload(as, await picture(), {
            folderId: folder.id,
        });
        const outside = await service.upload(as, await picture());
        const list = async (query: string, reader = as) => {
            const response = await service.request("GET", `/images?${query}`, {
                as: reader,
            });
            if (response.status !== 200) return response.status;
            const { images } = (await response.json()) as {
                images: ImageBody[];
            };
            return images.map(({ id }) => id);
        };
        expect(await list(`folderId=${folder.id}`)).toEqual([inside.id]);
        expect(await list("folderId=root")).toEqual([outside.id]);
        expect(await list(`folderId=${folder.id}`, stranger)).toBe(404);
        expect(await list(`ownerId=${as.userId}`, stranger)).toBe(403);
        expect(await list(`ownerId=${as.userId}`, manager)).toHaveLength(2);
    });
});
