import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env.js";
import type { Presenter } from "../presenters.js";
import { encodeCursor, pageFields, parse, parseId } from "../schemas.js";
import type { UseCases } from "../use-cases.js";

const listQuery = z.object(pageFields);

export function trashRoutes(useCases: UseCases, present: Presenter) {
    const routes = new Hono<AppEnv>();

    routes.get("/", async (c) => {
        const actor = c.get("actor");
        const { cursor, ...query } = parse(listQuery, c.req.query());
        const page = await useCases.listTrash.execute({
            actor,
            ...query,
            after: cursor,
        });
        return c.json({
            images: page.items.map((image) => present.image(image, actor)),
            nextCursor: page.next && encodeCursor(page.next),
        });
    });

    routes.post("/:id/restore", async (c) => {
        const actor = c.get("actor");
        const image = await useCases.restoreImage.execute(actor, parseId(c));
        return c.json(present.image(image, actor));
    });

    routes.delete("/:id", async (c) => {
        await useCases.deleteForever.execute(c.get("actor"), parseId(c));
        return c.body(null, 204);
    });

    return routes;
}
