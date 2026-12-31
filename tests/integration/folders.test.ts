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
let manager: TestUser;
beforeAll(async () => {
    service = await startService();
    [ana, manager] = await Promise.all([service.creator(), service.manager()]);
});
afterAll(() => service.stop());

const patch = (as: TestUser, id: string, json: unknown) =>
    service.request("PATCH", `/folders/${id}`, { as, json });
const names = async (as: TestUser, query = "") => {
    const response = await service.request("GET", `/folders${query}`, { as });
    const { folders } = (await response.json()) as {
        folders: { name: string }[];
    };
    return folders.map(({ name }) => name);
};

describe("personal folders", () => {
    it("form a tree that only its owner sees, next to public", async () => {
        const as = await service.creator();
        const raids = await service.folder(as, { name: "raids" });
        await service.folder(as, { name: "naxx", parentId: raids.id });
        expect(await names(as)).toEqual(["public", "raids"]);
        expect(await names(as, `?parentId=${raids.id}`)).toEqual(["naxx"]);

        const stranger = await service.request(
            "GET",
            `/folders?parentId=${raids.id}`,
            { as: ana }
        );
        expect(stranger.status).toBe(404);
        expect(await names(manager, `?parentId=${raids.id}`)).toEqual(["naxx"]);
        expect((await patch(manager, raids.id, { name: "x" })).status).toBe(
            403
        );
    });

    it("cannot repeat a name among siblings, nor be called public", async () => {
        const parent = await service.folder(ana, { name: "unique" });
        await service.folder(ana, { name: "same", parentId: parent.id });
        const other = await service.folder(ana, { name: "same" });
        const repeated = await service.request("POST", "/folders", {
            as: ana,
            json: { name: "same", parentId: parent.id },
        });
        expect(await errorCode(repeated)).toBe("FOLDER_NAME_TAKEN");
        const moved = await patch(ana, other.id, { parentId: parent.id });
        expect(moved.status).toBe(409);
        const reserved = await patch(ana, other.id, { name: "Public" });
        expect(reserved.status).toBe(400);
    });

    it("cannot be moved into themselves or into the public folder", async () => {
        const a = await service.folder(ana, { name: "a" });
        const b = await service.folder(ana, { name: "b", parentId: a.id });
        for (const parentId of [a.id, b.id]) {
            const response = await patch(ana, a.id, { parentId });
            expect(await errorCode(response)).toBe("FOLDER_CYCLE");
        }
        const publish = await patch(ana, a.id, { parentId: "public" });
        expect(await errorCode(publish)).toBe("FOLDER_SCOPE");
        expect((await patch(ana, b.id, { parentId: null })).status).toBe(200);
    });

    it("pass their default visibility on to new subfolders and images", async () => {
        const officers = await service.folder(ana, {
            name: "officers",
            defaultAccess: {
                visibility: "restricted",
                allowedRoles: ["officer"],
            },
        });
        const sub = await service.folder(ana, {
            name: "sub",
            parentId: officers.id,
        });
        const image = await service.upload(ana, await picture(), {
            folderId: sub.id,
        });
        expect(image).toMatchObject({
            visibility: "restricted",
            allowedRoles: ["officer"],
        });

        // Later changes do not touch what is already there.
        await patch(ana, sub.id, { defaultAccess: { visibility: "public" } });
        const current = await service.request("GET", `/images/${image.id}`, {
            as: ana,
        });
        expect(await current.json()).toMatchObject({
            visibility: "restricted",
        });
    });

    it("need confirmation to be deleted with content", async () => {
        const folder = await service.folder(ana, { name: "full" });
        const image = await service.upload(ana, await picture(), {
            folderId: folder.id,
        });
        const target = `/folders/${folder.id}`;
        const refused = await service.request("DELETE", target, { as: ana });
        expect(await errorCode(refused)).toBe("FOLDER_NOT_EMPTY");
        const deleted = await service.request(
            "DELETE",
            `${target}?recursive=true`,
            { as: ana }
        );
        expect(deleted.status).toBe(204);
        const gone = await service.request("GET", `/images/${image.id}`, {
            as: ana,
        });
        expect(gone.status).toBe(404);
        // The name is free again.
        await service.folder(ana, { name: "full" });
    });
});

describe("the public folder", () => {
    it("makes public whatever is uploaded to it", async () => {
        const image = await service.upload(ana, await picture(), {
            folderId: "public",
        });
        expect(image.visibility).toBe("public");
        const response = await service.request("GET", image.publicUrl!);
        expect(response.status).toBe(200);
        await response.arrayBuffer();
    });

    it("refuses any other visibility", async () => {
        const upload = await service.request("POST", "/uploads", {
            as: ana,
            json: {
                name: "a.png",
                byteSize: 1,
                folderId: "public",
                visibility: "private",
            },
        });
        expect(await errorCode(upload)).toBe("PUBLIC_FOLDER_VISIBILITY");
        const image = await service.upload(ana, await picture(), {
            folderId: "public",
        });
        const change = await service.request("PATCH", `/images/${image.id}`, {
            as: ana,
            json: { visibility: "private" },
        });
        expect(await errorCode(change)).toBe("PUBLIC_FOLDER_VISIBILITY");
    });

    it("is organised by managers only", async () => {
        const create = (as: TestUser, name: string) =>
            service.request("POST", "/folders", {
                as,
                json: { name, parentId: "public" },
            });
        expect((await create(ana, "logos")).status).toBe(403);
        const created = await create(manager, "logos");
        expect(created.status).toBe(201);
        const logos = (await created.json()) as { id: string };

        const image = await service.upload(ana, await picture(), {
            folderId: logos.id,
        });
        expect(image.visibility).toBe("public");
        expect(await names(ana, "?parentId=public")).toEqual(["logos"]);
    });

    it("cannot be renamed, moved or deleted by anyone", async () => {
        expect((await patch(manager, "public", { name: "x" })).status).toBe(
            403
        );
        const deleted = await service.request(
            "DELETE",
            "/folders/public?recursive=true",
            { as: manager }
        );
        expect(deleted.status).toBe(403);
    });
});
