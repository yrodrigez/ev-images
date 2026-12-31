import { Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import type { AppEnv } from "../env.js";
import type { Presenter } from "../presenters.js";
import {
    accessFields,
    folderId,
    parse,
    parseId,
    parseJson,
    toAccessPatch,
} from "../schemas.js";
import type { UseCases } from "../use-cases.js";

const createSchema = z.strictObject({
    name: z.string(),
    byteSize: z.number().int().positive(),
    folderId: folderId.nullish(),
    ...accessFields,
});
const signedQuery = z.object({
    exp: z.coerce.number().int(),
    sig: z.string(),
});

export function uploadRoutes(
    useCases: UseCases,
    present: Presenter,
    authenticate: MiddlewareHandler<AppEnv>
) {
    const routes = new Hono<AppEnv>();

    routes.post("/", authenticate, async (c) => {
        const input = await parseJson(c, createSchema);
        const upload = await useCases.createUpload.execute({
            actor: c.get("actor"),
            name: input.name,
            byteSize: input.byteSize,
            folderId: input.folderId ?? null,
            access: toAccessPatch(input),
        });
        return c.json(
            {
                id: upload.id,
                method: "PUT",
                uploadUrl: present.uploadUrl(upload),
                expiresAt: upload.expiresAt,
            },
            201
        );
    });

    // No token here: the signature in the URL is the permission.
    routes.put("/:id", async (c) => {
        const { exp, sig } = parse(signedQuery, c.req.query());
        const image = await useCases.receiveUpload.execute({
            uploadId: parseId(c),
            expires: exp,
            signature: sig,
            content: c.req.raw.body
                ? Readable.fromWeb(c.req.raw.body as NodeReadableStream)
                : Readable.from([]),
        });
        return c.json(present.image(image), 201);
    });

    return routes;
}
