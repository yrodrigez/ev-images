import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env.js";
import type { Presenter } from "../presenters.js";
import {
    accessFields,
    folderId,
    parse,
    parseJson,
    toAccessPatch,
} from "../schemas.js";
import type { UseCases } from "../use-cases.js";

const defaultAccess = z.strictObject(accessFields).default({});
const listQuery = z.object({
    parentId: folderId.optional(),
    ownerId: z.string().min(1).optional(),
});
const createSchema = z.strictObject({
    name: z.string(),
    parentId: folderId.nullish(),
    defaultAccess,
});
const updateSchema = z.strictObject({
    name: z.string().optional(),
    parentId: folderId.nullable().optional(),
    defaultAccess,
});
const deleteQuery = z.object({
    recursive: z.stringbool().default(false),
});

export function folderRoutes(useCases: UseCases, present: Presenter) {
    const routes = new Hono<AppEnv>();

    routes.get("/", async (c) => {
        const { parentId, ownerId } = parse(listQuery, c.req.query());
        const folders = await useCases.listFolders.execute({
            actor: c.get("actor"),
            parentId: parentId ?? null,
            ownerId,
        });
        return c.json({
            folders: folders.map((folder) => present.folder(folder)),
        });
    });

    routes.post("/", async (c) => {
        const input = await parseJson(c, createSchema);
        const folder = await useCases.createFolder.execute({
            actor: c.get("actor"),
            name: input.name,
            parentId: input.parentId ?? null,
            defaultAccess: toAccessPatch(input.defaultAccess),
        });
        return c.json(present.folder(folder), 201);
    });

    routes.patch("/:id", async (c) => {
        const input = await parseJson(c, updateSchema);
        const folder = await useCases.updateFolder.execute({
            actor: c.get("actor"),
            folderId: parse(folderId, c.req.param("id")),
            name: input.name,
            parentId: input.parentId,
            defaultAccess: toAccessPatch(input.defaultAccess),
        });
        return c.json(present.folder(folder));
    });

    routes.delete("/:id", async (c) => {
        const { recursive } = parse(deleteQuery, c.req.query());
        await useCases.deleteFolder.execute(
            c.get("actor"),
            parse(folderId, c.req.param("id")),
            { recursive }
        );
        return c.body(null, 204);
    });

    return routes;
}
