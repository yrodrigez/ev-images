import { Readable } from "node:stream";
import type { Context } from "hono";
import type { Delivery } from "../../application/services/image-delivery.js";
import type { ImageMimeType } from "../../domain/entities/blob.js";

/** Formats the client names explicitly; "image/*" proves nothing about AVIF. */
export function acceptedFormats(c: Context): ImageMimeType[] {
    const accept = c.req.header("Accept") ?? "";
    return (["image/avif", "image/webp"] as const).filter((type) =>
        accept.includes(type)
    );
}

export async function sendImage(
    c: Context,
    delivery: Delivery,
    cacheControl: string
): Promise<Response> {
    const headers: Record<string, string> = {
        ETag: delivery.etag,
        Vary: "Accept",
        "Cache-Control": cacheControl,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        // Images are meant to be embedded by other origins.
        "Cross-Origin-Resource-Policy": "cross-origin",
    };
    for (const [name, value] of Object.entries(headers)) {
        c.header(name, value, { append: name === "Vary" });
    }
    if (matches(c.req.header("If-None-Match"), delivery.etag)) {
        return c.body(null, 304);
    }

    const file = await delivery.load();
    c.header("Content-Type", delivery.mimeType);
    c.header("Content-Length", String(file.byteSize));
    if (c.req.method === "HEAD") return c.body(null);
    return c.body(Readable.toWeb(file.open()) as ReadableStream);
}

const matches = (header: string | undefined, etag: string): boolean =>
    header
        ?.split(",")
        .some((value) => value.trim().replace(/^W\//, "") === etag) ?? false;
