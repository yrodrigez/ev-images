import type { ImageMimeType } from "../../domain/entities/blob.js";

/** Reads the signature that starts every accepted format. */
export function sniffMimeType(header: Buffer): ImageMimeType | null {
    const text = (start: number, end: number) =>
        header.toString("latin1", start, end);
    if (text(0, 3) === "\xff\xd8\xff") return "image/jpeg";
    if (text(0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
    if (text(0, 6) === "GIF87a" || text(0, 6) === "GIF89a") return "image/gif";
    if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
    if (text(4, 8) === "ftyp" && /avif|avis/.test(text(8, 64))) {
        return "image/avif";
    }
    return null;
}
