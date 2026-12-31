import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
    picture,
    startService,
    type ImageBody,
    type Service,
    type TestUser,
} from "./support/service.js";

const DAY = 24 * 60 * 60 * 1000;

let service: Service;
let ana: TestUser;
let manager: TestUser;
beforeAll(async () => {
    service = await startService();
    [ana, manager] = await Promise.all([service.creator(), service.manager()]);
});
afterAll(() => service.stop());

const trash = (as: TestUser, { id }: ImageBody) =>
    service.request("DELETE", `/images/${id}`, { as });
const restore = async (as: TestUser, { id }: ImageBody) => {
    const response = await service.request("POST", `/trash/${id}/restore`, {
        as,
    });
    return {
        status: response.status,
        image: (await response.json()) as ImageBody,
    };
};
const deleteFolder = (as: TestUser, id: string) =>
    service.request("DELETE", `/folders/${id}?recursive=true`, { as });
const folders = async (as: TestUser, parentId = "") => {
    const response = await service.request(
        "GET",
        `/folders${parentId && `?parentId=${parentId}`}`,
        { as }
    );
    return ((await response.json()) as { folders: { id: string }[] }).folders;
};

describe("the trash", () => {
    it("hides an image at once and lets its owner bring it back", async () => {
        const image = await service.upload(ana, await picture(), {
            folderId: "public",
        });
        expect((await trash(ana, image)).status).toBe(204);
        const hidden = await service.request(
            "GET",
            `/public/images/${image.id}`
        );
        expect(hidden.status).toBe(404);

        const list = await service.request("GET", "/trash", { as: ana });
        expect(
            ((await list.json()) as { images: ImageBody[] }).images
        ).toMatchObject([{ id: image.id, publicUrl: null }]);

        expect((await restore(ana, image)).status).toBe(200);
        const visible = await service.request(
            "GET",
            `/public/images/${image.id}`
        );
        expect(visible.status).toBe(200);
        await visible.arrayBuffer();
        expect((await restore(ana, image)).status).toBe(404);
    });

    it("belongs to its owner and to managers", async () => {
        const image = await service.upload(ana, await picture());
        await trash(manager, image);
        const stranger = await service.creator();
        expect((await restore(stranger, image)).status).toBe(404);
        const other = await service.request(
            "GET",
            `/trash?ownerId=${ana.userId}`,
            { as: stranger }
        );
        expect(other.status).toBe(403);
        expect((await restore(manager, image)).status).toBe(200);
    });

    it("cannot be skipped", async () => {
        const image = await service.upload(ana, await picture());
        const response = await service.request("DELETE", `/trash/${image.id}`, {
            as: ana,
        });
        expect(response.status).toBe(404);
    });
});

describe("restoring an image whose folder was deleted", () => {
    it("recovers the folder, its parents and the visibility", async () => {
        const top = await service.folder(ana, { name: "top" });
        const sub = await service.folder(ana, {
            name: "sub",
            parentId: top.id,
        });
        const image = await service.upload(ana, await picture(), {
            folderId: sub.id,
            visibility: "restricted",
            allowedRoles: ["officer"],
        });
        await deleteFolder(ana, top.id);

        const { image: restored } = await restore(ana, image);
        expect(restored).toMatchObject({
            folderId: sub.id,
            visibility: "restricted",
        });
        expect(await folders(ana, top.id)).toMatchObject([{ id: sub.id }]);
    });

    it("uses the folder that took its name", async () => {
        const old = await service.folder(ana, { name: "again" });
        const image = await service.upload(ana, await picture(), {
            folderId: old.id,
        });
        await deleteFolder(ana, old.id);
        const recreated = await service.folder(ana, { name: "again" });
        const { image: restored } = await restore(ana, image);
        expect(restored.folderId).toBe(recreated.id);
    });

    it("only managers recover public subfolders", async () => {
        const events = await service.folder(manager, {
            name: "events",
            parentId: "public",
        });
        const [first, second] = [
            await service.upload(ana, await picture(), { folderId: events.id }),
            await service.upload(ana, await picture(), { folderId: events.id }),
        ];
        await deleteFolder(manager, events.id);

        const byOwner = await restore(ana, first);
        expect(byOwner.image).toMatchObject({
            folderId: "00000000-0000-4000-8000-000000000001",
            visibility: "public",
        });
        expect(await folders(ana, "public")).toEqual([]);
        const byManager = await restore(manager, second);
        expect(byManager.image.folderId).toBe(events.id);
    });
});

it("is emptied after thirty days", async () => {
    const as = await service.creator();
    const folder = await service.folder(as, { name: "old" });
    const old = await service.upload(as, await picture(), {
        folderId: folder.id,
    });
    const kept = await service.upload(as, await picture());
    const recent = await service.upload(as, await picture());
    await deleteFolder(as, folder.id);
    service.clock.current += 20 * DAY;
    await trash(as, recent);
    const files = (await service.files("blobs")).length;

    service.clock.current += 11 * DAY;
    await service.purgeExpired.execute();

    expect((await restore(as, old)).status).toBe(404);
    expect((await restore(as, recent)).status).toBe(200);
    const alive = await service.request("GET", `/images/${kept.id}`, { as });
    expect(alive.status).toBe(200);
    expect((await service.files("blobs")).length).toBeLessThan(files);
});
