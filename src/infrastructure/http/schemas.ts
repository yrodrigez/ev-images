import type { Context } from "hono";
import { z } from "zod";
import { PUBLIC_FOLDER_ID } from "../../domain/entities/folder.js";
import { invalid } from "../../domain/errors.js";
import type { Cursor } from "../../domain/repositories/index.js";
import {
    VISIBILITIES,
    type AccessPatch,
} from "../../domain/value-objects/access-rule.js";

export function parse<T extends z.ZodType>(
    schema: T,
    value: unknown
): z.output<T> {
    const result = schema.safeParse(value);
    if (result.success) return result.data;
    throw invalid(
        result.error.issues
            .map(({ path, message }) =>
                path.length ? `${path.join(".")}: ${message}` : message
            )
            .join("; ")
    );
}

export async function parseJson<T extends z.ZodType>(
    c: Context,
    schema: T
): Promise<z.output<T>> {
    const value: unknown = await c.req.json().catch((error: unknown) => {
        if (error instanceof SyntaxError) {
            throw invalid("The body must be valid JSON");
        }
        throw error;
    });
    return parse(schema, value);
}

const id = z.uuid();
export const parseId = (c: Context): string => parse(id, c.req.param("id"));

/** "public" is accepted anywhere the id of the public folder is. */
export const folderId = z.union(
    [z.literal("public").transform(() => PUBLIC_FOLDER_ID), id],
    { error: 'Expected a folder id or "public"' }
);

const names = z.array(z.string().min(1).max(255)).max(500);
export const accessFields = {
    visibility: z.enum(VISIBILITIES).optional(),
    allowedUserIds: names.optional(),
    allowedRoles: names.optional(),
};
export const toAccessPatch = (fields: {
    visibility?: AccessPatch["visibility"];
    allowedUserIds?: string[] | undefined;
    allowedRoles?: string[] | undefined;
}): AccessPatch => ({
    visibility: fields.visibility,
    userIds: fields.allowedUserIds,
    roles: fields.allowedRoles,
});

const cursor = z.string().transform((value, context): Cursor => {
    const [time, imageId] = Buffer.from(value, "base64url")
        .toString()
        .split("_");
    const createdAt = new Date(Number(time));
    const parsedId = id.safeParse(imageId);
    if (!parsedId.success || Number.isNaN(createdAt.getTime())) {
        context.addIssue("Invalid cursor");
        return z.NEVER;
    }
    return { createdAt, id: parsedId.data };
});
export const encodeCursor = ({ createdAt, id }: Cursor): string =>
    Buffer.from(`${createdAt.getTime()}_${id}`).toString("base64url");

export const pageFields = {
    ownerId: z.string().min(1).optional(),
    cursor: cursor.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
};

export const variantFields = {
    w: z.coerce.number().int().optional(),
    q: z.coerce.number().int().optional(),
};
