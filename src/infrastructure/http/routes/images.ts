import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env.js";
import type { Presenter } from "../presenters.js";
import {
    accessFields,
    encodeCursor,
    folderId,
    pageFields,
    parse,
    parseId,
    parseJson,
    toAccessPatch,
    variantFields,
} from "../schemas.js";
import { acceptedFormats, sendImage } from "../send-image.js";
import type { UseCases } from "../use-cases.js";

const MINUTE = 60;
const DAY = 24 * 60 * MINUTE;

const listQuery = z.object({
    ...pageFields,
    /** "root" is the top level. Omit it to list every folder. */
    folderId: z
        .union([z.literal("root").transform(() => null), folderId])
        .optional(),
});
const updateSchema = z.strictObject({
    name: z.string().optional(),
    folderId: folderId.nullable().optional(),
    ...accessFields,
});
const contentQuery = z.object(variantFields);
const viewUrlSchema = z.strictObject({
    expiresInSeconds: z
        .number()
        .int()
        .min(1)
        .max(7 * DAY)
        .default(5 * MINUTE),
});

export function imageRoutes(useCases: UseCases, present: Presenter) {
    const routes = new Hono<AppEnv>();

    routes.get("/", async (c) => {
        const actor = c.get("actor");
        const { cursor, ...query } = parse(listQuery, c.req.query());
        const page = await useCases.listImages.execute({
            actor,
            ...query,
            after: cursor,
        });
        return c.json({
            images: page.items.map((image) => present.image(image, actor)),
            nextCursor: page.next && encodeCursor(page.next),
        });
    });

    routes.get("/:id", async (c) => {
        const actor = c.get("actor");
        const image = await useCases.getImage.execute(actor, parseId(c));
        return c.json(present.image(image, actor));
    });

    routes.patch("/:id", async (c) => {
        const actor = c.get("actor");
        const input = await parseJson(c, updateSchema);
        const image = await useCases.updateImage.execute({
            actor,
            imageId: parseId(c),
            name: input.name,
            folderId: input.folderId,
            access: toAccessPatch(input),
        });
        return c.json(present.image(image, actor));
    });

    routes.delete("/:id", async (c) => {
        await useCases.trashImage.execute(c.get("actor"), parseId(c));
        return c.body(null, 204);
    });

    routes.get("/:id/content", async (c) => {
        const { w, q } = parse(contentQuery, c.req.query());
        const delivery = await useCases.getImageContent.execute(
            c.get("actor"),
            parseId(c),
            { width: w, quality: q, accepts: acceptedFormats(c) }
        );
        return sendImage(c, delivery, "private, no-store");
    });

    routes.post("/:id/view-urls", async (c) => {
        const text = await c.req.text();
        const input = text
            ? await parseJson(c, viewUrlSchema)
            : parse(viewUrlSchema, {});
        const view = await useCases.createViewUrl.execute(
            c.get("actor"),
            parseId(c),
            input.expiresInSeconds
        );
        return c.json(
            { url: present.viewUrl(view), expiresAt: view.expiresAt },
            201
        );
    });

    routes.delete("/:id/view-urls", async (c) => {
        await useCases.revokeViewUrls.execute(c.get("actor"), parseId(c));
        return c.body(null, 204);
    });

    return routes;
}
